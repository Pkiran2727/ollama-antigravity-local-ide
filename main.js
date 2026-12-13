const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const { pathToFileURL } = require('url');
const { resolveWorkspacePath } = require('./security/workspacePath');
const { executeApprovedCommand } = require('./security/shellApproval');
const {
  validateAndNormalizeOllamaUrl,
  normalizeRequestHostname,
  loadOllamaConfig,
  saveOllamaConfig,
  resetOllamaConfig,
  testOllamaConnection,
} = require('./config/ollamaConfig');
const { OllamaStreamRegistry } = require('./config/streamManager');

const streamRegistry = new OllamaStreamRegistry(60000);
let activeTestAbortController = null;

let mainWindow;

const TRUSTED_RENDERER_URL = pathToFileURL(path.join(__dirname, 'renderer', 'index.html')).href;

function assertTrustedIpcSender(event) {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) {
    throw new Error('Unauthorized IPC sender.');
  }
  const frameUrl = event.senderFrame && event.senderFrame.url ? event.senderFrame.url : '';
  const cleanFrameUrl = frameUrl.split('#')[0].split('?')[0];
  if (cleanFrameUrl !== TRUSTED_RENDERER_URL) {
    throw new Error('Unauthorized IPC frame origin.');
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 1000,
    minHeight: 700,
    title: 'Antigravity IDE (Local Ollama)',
    backgroundColor: '#111113',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  const wcId = mainWindow.webContents.id;
  mainWindow.on('closed', () => {
    streamRegistry.cancelAllForSender(wcId);
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// IPC File System Handlers
let workspaceDir = process.cwd();

ipcMain.handle('get-workspace', () => workspaceDir);

ipcMain.handle('set-workspace', (event, newPath) => {
  if (fs.existsSync(newPath)) {
    workspaceDir = newPath;
    return { success: true, workspace: workspaceDir };
  }
  return { success: false, error: 'Directory does not exist' };
});

ipcMain.handle('list-files', async (event, subDir = '') => {
  try {
    const targetDir = resolveWorkspacePath(workspaceDir, subDir || '.');
    if (!fs.existsSync(targetDir)) return { error: 'Path not found' };

    const entries = await fs.promises.readdir(targetDir, { withFileTypes: true });
    const items = entries
      .filter((e) => !e.name.startsWith('.') && e.name !== 'node_modules')
      .map((e) => ({
        name: e.name,
        isDirectory: e.isDirectory(),
        relativePath: path.relative(workspaceDir, path.join(targetDir, e.name))
      }));

    return { items };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('read-file', async (event, relPath, startLine, endLine) => {
  try {
    const fullPath = resolveWorkspacePath(workspaceDir, relPath);
    if (!fs.existsSync(fullPath)) return { error: `File not found: ${relPath}` };

    const content = await fs.promises.readFile(fullPath, 'utf-8');
    if (!startLine && !endLine) {
      return { content };
    }

    const lines = content.split('\n');
    const start = startLine ? Math.max(1, startLine) : 1;
    const end = endLine ? Math.min(lines.length, endLine) : lines.length;
    const slice = lines.slice(start - 1, end).join('\n');
    return { content: slice, totalLines: lines.length };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('write-file', async (event, relPath, content, overwrite = true) => {
  try {
    const fullPath = resolveWorkspacePath(workspaceDir, relPath);
    if (fs.existsSync(fullPath) && !overwrite) {
      return { error: `File already exists at ${relPath}` };
    }
    const dir = path.dirname(fullPath);
    if (!fs.existsSync(dir)) {
      await fs.promises.mkdir(dir, { recursive: true });
    }
    await fs.promises.writeFile(fullPath, content, 'utf-8');
    return { success: true, message: `Saved ${relPath}` };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('replace-content', async (event, relPath, targetContent, replacementContent) => {
  try {
    const fullPath = resolveWorkspacePath(workspaceDir, relPath);
    if (!fs.existsSync(fullPath)) return { error: `File not found: ${relPath}` };

    let original = await fs.promises.readFile(fullPath, 'utf-8');

    // Attempt 1: Exact match
    if (original.includes(targetContent)) {
      const occurrences = original.split(targetContent).length - 1;
      if (occurrences > 1) {
        return { error: `Target code appears ${occurrences} times in file. Provide more context.` };
      }
      original = original.replace(targetContent, replacementContent);
      await fs.promises.writeFile(fullPath, original, 'utf-8');
      return { success: true, message: `Updated ${relPath}` };
    }

    // Attempt 2: Line-ending normalization
    const normOriginal = original.replace(/\r\n/g, '\n');
    const normTarget = targetContent.replace(/\r\n/g, '\n');
    const normReplacement = replacementContent.replace(/\r\n/g, '\n');

    if (normOriginal.includes(normTarget)) {
      const replaced = normOriginal.replace(normTarget, normReplacement);
      await fs.promises.writeFile(fullPath, replaced, 'utf-8');
      return { success: true, message: `Updated ${relPath} (normalized endings)` };
    }

    // Attempt 3: Indentation-tolerant matching
    const targetLines = normTarget.trim().split('\n').map((l) => l.trim());
    const origLines = normOriginal.split('\n');

    let foundIdx = -1;
    for (let i = 0; i <= origLines.length - targetLines.length; i++) {
      let match = true;
      for (let j = 0; j < targetLines.length; j++) {
        if (origLines[i + j].trim() !== targetLines[j]) {
          match = false;
          break;
        }
      }
      if (match) {
        foundIdx = i;
        break;
      }
    }

    if (foundIdx !== -1) {
      origLines.splice(foundIdx, targetLines.length, normReplacement);
      await fs.promises.writeFile(fullPath, origLines.join('\n'), 'utf-8');
      return { success: true, message: `Updated ${relPath} (fuzzy matched)` };
    }

    return { error: `Could not find target code in ${relPath}` };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('run-command', async (event, command, timeoutMs = 30000) => {
  const approvalHandler =
    mainWindow && dialog && typeof dialog.showMessageBox === 'function'
      ? async ({ command: cmd, cwd }) => {
          const result = await dialog.showMessageBox(mainWindow, {
            type: 'warning',
            buttons: ['Cancel', 'Approve and Run'],
            defaultId: 0,
            cancelId: 0,
            title: 'Confirm Shell Command Execution',
            message: 'An agent or tool requested to run a shell command.',
            detail: `Command: ${cmd}\nWorking Directory: ${cwd}`,
          });
          return result.response === 1;
        }
      : undefined;

  const res = await executeApprovedCommand({
    command,
    workspaceRoot: workspaceDir,
    timeoutMs,
    approvalHandler,
  });
  return { output: res.output, denied: res.denied };
});

ipcMain.handle('ollama-get-config', (event) => {
  assertTrustedIpcSender(event);
  return loadOllamaConfig();
});

ipcMain.handle('ollama-save-config', (event, payload) => {
  assertTrustedIpcSender(event);
  try {
    const { ollamaBaseUrl, selectedModel } = payload || {};
    const check = validateAndNormalizeOllamaUrl(ollamaBaseUrl);
    if (!check.valid) {
      return { ok: false, error: check.error };
    }
    const saved = saveOllamaConfig({
      ollamaBaseUrl: check.normalizedUrl,
      ...(typeof selectedModel === 'string' ? { selectedModel } : {}),
    });
    return {
      ok: true,
      config: saved,
      isLoopback: check.isLoopback,
      warning: check.warning,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ollama-reset-config', (event) => {
  assertTrustedIpcSender(event);
  const config = resetOllamaConfig();
  return { ok: true, config };
});

ipcMain.handle('ollama-test-connection', async (event, rawUrl) => {
  assertTrustedIpcSender(event);
  if (activeTestAbortController) {
    activeTestAbortController.abort();
  }
  activeTestAbortController = new AbortController();
  const currentController = activeTestAbortController;
  try {
    return await testOllamaConnection(rawUrl, {
      timeoutMs: 5000,
      signal: currentController.signal,
    });
  } finally {
    if (activeTestAbortController === currentController) {
      activeTestAbortController = null;
    }
  }
});

ipcMain.on('ollama-cancel-stream', (event, requestId) => {
  try {
    assertTrustedIpcSender(event);
  } catch {
    return;
  }
  if (typeof requestId !== 'string' || !requestId) return;
  const res = streamRegistry.cancel(requestId, event.sender.id);
  if (res.cancelled && !event.sender.isDestroyed()) {
    event.sender.send(`ollama-done-${requestId}`);
  }
});

// Stream Ollama to Renderer
ipcMain.on('ollama-stream-request', (event, { host, model, messages, contextWindow, requestId }) => {
  try {
    assertTrustedIpcSender(event);
  } catch (err) {
    event.sender.send(`ollama-error-${requestId}`, err.message);
    return;
  }
  const configured = loadOllamaConfig();
  const targetHost = host || configured.ollamaBaseUrl;
  const check = validateAndNormalizeOllamaUrl(targetHost);
  if (!check.valid) {
    event.sender.send(`ollama-error-${requestId}`, check.error);
    return;
  }
  const activeModel = model || configured.selectedModel;
  if (!activeModel) {
    event.sender.send(`ollama-error-${requestId}`, 'No Ollama model selected. Open Settings → Ollama Server Connection to select a model.');
    return;
  }
  const cleanHost = check.normalizedUrl;
  const url = new URL(`${cleanHost}/api/chat`);
  const isHttps = url.protocol === 'https:';
  const transport = isHttps ? https : http;

  const payload = JSON.stringify({
    model: activeModel,
    messages: messages,
    stream: true,
    options: {
      num_ctx: contextWindow || 32768,
      temperature: 0.2
    }
  });

  const req = transport.request(
    {
      hostname: normalizeRequestHostname(url.hostname),
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname + url.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    },
    (res) => {
      if (res.statusCode && res.statusCode >= 400) {
        let errBody = '';
        res.on('data', (c) => {
          streamRegistry.touch(requestId);
          errBody += c;
        });
        res.on('end', () => {
          streamRegistry.cleanup(requestId);
          if (!event.sender.isDestroyed()) {
            event.sender.send(`ollama-error-${requestId}`, `HTTP ${res.statusCode}: ${errBody}`);
          }
        });
        return;
      }

      let buffer = '';
      let isThinking = false;

      res.on('data', (chunk) => {
        streamRegistry.touch(requestId);
        buffer += chunk.toString('utf-8');
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const parsed = JSON.parse(trimmed);
            const token = parsed.message?.content || '';
            if (!token) continue;

            let remaining = token;
            while (remaining.length > 0) {
              if (!isThinking) {
                const thinkStart = remaining.indexOf('<think>');
                if (thinkStart !== -1) {
                  const before = remaining.substring(0, thinkStart);
                  if (before) event.sender.send(`ollama-content-${requestId}`, before);
                  isThinking = true;
                  remaining = remaining.substring(thinkStart + 7);
                } else {
                  event.sender.send(`ollama-content-${requestId}`, remaining);
                  remaining = '';
                }
              } else {
                const thinkEnd = remaining.indexOf('</think>');
                if (thinkEnd !== -1) {
                  const thought = remaining.substring(0, thinkEnd);
                  if (thought) event.sender.send(`ollama-thought-${requestId}`, thought);
                  isThinking = false;
                  remaining = remaining.substring(thinkEnd + 8);
                } else {
                  event.sender.send(`ollama-thought-${requestId}`, remaining);
                  remaining = '';
                }
              }
            }
          } catch {}
        }
      });

      res.on('end', () => {
        streamRegistry.cleanup(requestId);
        if (!event.sender.isDestroyed()) {
          event.sender.send(`ollama-done-${requestId}`);
        }
      });
    }
  );

  streamRegistry.register(requestId, event.sender.id, req, () => {
    if (!event.sender.isDestroyed()) {
      event.sender.send(`ollama-error-${requestId}`, 'Ollama stream timed out due to inactivity.');
    }
  });

  req.on('error', (err) => {
    const stillActive = streamRegistry.streams.has(requestId);
    streamRegistry.cleanup(requestId);
    if (stillActive && !event.sender.isDestroyed()) {
      event.sender.send(`ollama-error-${requestId}`, err.message);
    }
  });

  req.write(payload);
  req.end();
});
