// Standalone Antigravity Local IDE Client
const api = window.antigravityApi;

// DOM Elements
const workspaceDisplay = document.getElementById('current-workspace-display');
const fileTreeContainer = document.getElementById('file-tree-container');
const refreshTreeBtn = document.getElementById('refresh-tree-btn');
const activeTabTitle = document.getElementById('active-tab-title');
const codeEditor = document.getElementById('code-editor');
const saveFileBtn = document.getElementById('save-file-btn');
const terminalDrawer = document.getElementById('terminal-drawer');
const terminalLog = document.getElementById('terminal-log-content');
const clearTermBtn = document.getElementById('clear-term-btn');

// Agent Elements
const agentFeed = document.getElementById('agent-messages-container');
const agentPrompt = document.getElementById('agent-prompt');
const agentSendBtn = document.getElementById('agent-send-btn');
const agentStopBtn = document.getElementById('agent-stop-btn');
const clearAgentBtn = document.getElementById('clear-agent-btn');
const agentStatusBar = document.getElementById('agent-status-bar');

let currentActiveFile = null;
let currentWorkspace = '';
let agentHistory = [];
let isAgentRunning = false;
let activeStreamRequestId = null;
let pendingApprovals = new Map();

// Configuration
const config = {
  host: 'http://127.0.0.1:11434',
  model: '',
  contextWindow: 32768,
  autoApproveReadOnly: true,
  autoApproveWrite: false,
  autoApproveTerminal: false
};

function updateHeaderTag() {
  const tag = document.getElementById('model-tag');
  if (!tag) return;
  let hostLabel = config.host;
  try {
    hostLabel = new URL(config.host).host;
  } catch {}
  tag.textContent = `${config.model || 'No model selected'} @ ${hostLabel}`;
}

// Initialize
async function init() {
  currentWorkspace = await api.getWorkspace();
  workspaceDisplay.textContent = currentWorkspace;

  const savedCfg = await api.getOllamaConfig();
  if (savedCfg) {
    if (savedCfg.ollamaBaseUrl) config.host = savedCfg.ollamaBaseUrl;
    if (savedCfg.selectedModel) config.model = savedCfg.selectedModel;
  }
  updateHeaderTag();

  await loadFileTree();

  setupEventListeners();
  logTerminal(`Antigravity Standalone IDE ready.\nOllama Host: ${config.host}\nModel: ${config.model || '(none selected)'}`);
}

async function loadFileTree(subDir = '') {
  fileTreeContainer.innerHTML = '';
  const res = await api.listFiles(subDir);
  if (res.error) {
    fileTreeContainer.innerHTML = `<div style="color: var(--danger); padding: 8px;">${res.error}</div>`;
    return;
  }

  res.items.forEach((item) => {
    const el = document.createElement('div');
    el.className = 'tree-item';
    el.innerHTML = `<span>${item.isDirectory ? '📁' : '📄'}</span><span>${item.name}</span>`;

    if (!item.isDirectory) {
      el.addEventListener('click', () => openFile(item.relativePath));
    }
    fileTreeContainer.appendChild(el);
  });
}

async function openFile(relPath) {
  const res = await api.readFile(relPath);
  if (res.error) {
    logTerminal(`Error opening ${relPath}: ${res.error}`);
    return;
  }

  currentActiveFile = relPath;
  activeTabTitle.textContent = relPath.split('/').pop();
  codeEditor.value = res.content;

  // Highlight active item
  document.querySelectorAll('.tree-item').forEach((item) => {
    if (item.textContent.includes(activeTabTitle.textContent)) {
      item.classList.add('active');
    } else {
      item.classList.remove('active');
    }
  });
}

async function saveCurrentFile() {
  if (!currentActiveFile) return;
  const content = codeEditor.value;
  const res = await api.writeFile(currentActiveFile, content, true);
  if (res.error) {
    logTerminal(`Error saving ${currentActiveFile}: ${res.error}`);
  } else {
    logTerminal(`Saved: ${currentActiveFile}`);
  }
}

function logTerminal(text) {
  terminalLog.textContent += `\n${text}`;
  terminalLog.scrollTop = terminalLog.scrollHeight;
}

// ---------------- Agentic Loop ---------------- //

function buildSystemPrompt() {
  return `You are Antigravity, an expert autonomous AI pair programmer running inside a standalone IDE.
Workspace Directory: "${currentWorkspace}"

You have full authority to inspect the codebase, edit files, and execute terminal commands to achieve the user's goal.

### AVAILABLE TOOLS:
- read_file(filePath, startLine?, endLine?)
- write_file(filePath, content, overwrite?)
- replace_file_content(filePath, targetContent, replacementContent)
- run_command(command, timeoutMs?)
- list_directory(dirPath?)

### HOW TO CALL A TOOL:
Whenever you need to read a file, edit code, run terminal commands, or list files, you MUST invoke a tool using this EXACT Markdown codeblock:

\`\`\`tool_call
{
  "tool": "tool_name",
  "parameters": {
    "param1": "value1"
  }
}
\`\`\`

### RULES:
1. Always explore first: Read files before modifying anything.
2. For modifying existing code, use "replace_file_content".
3. After each tool execution, you will receive the result and decide the next action.
4. Once completed, provide a clear, concise summary without calling more tools.`;
}

async function submitAgentPrompt() {
  const text = agentPrompt.value.trim();
  if (!text || isAgentRunning) return;

  agentPrompt.value = '';
  appendUserMessage(text);
  setRunningState(true);

  if (agentHistory.length === 0) {
    agentHistory.push({ role: 'system', content: buildSystemPrompt() });
  }

  // Add open file context
  let fullPrompt = text;
  if (currentActiveFile) {
    fullPrompt += `\n\n[Currently Active Editor File: ${currentActiveFile}]\n\`\`\`\n${codeEditor.value.slice(0, 3000)}\n\`\`\``;
  }

  agentHistory.push({ role: 'user', content: fullPrompt });
  await runAgentCycle();
}

async function runAgentCycle() {
  let iterations = 0;
  const maxIterations = 15;

  while (iterations < maxIterations && isAgentRunning) {
    iterations++;
    agentStatusBar.textContent = `Step ${iterations}: Thinking with DeepSeek-R1...`;

    let currentThought = '';
    let currentContent = '';
    const msgDiv = createAssistantContainer();
    let thinkBox = null;
    let thinkBody = null;
    let contentDiv = null;

    try {
      await new Promise((resolve, reject) => {
        activeStreamRequestId = api.streamOllama(
          {
            host: config.host,
            model: config.model,
            contextWindow: config.contextWindow,
            messages: agentHistory
          },
          {
            onThought: (delta) => {
              currentThought += delta;
              if (!thinkBox) {
                thinkBox = document.createElement('details');
                thinkBox.className = 'think-box';
                thinkBox.open = true;
                thinkBox.innerHTML = `<summary>🧠 Thinking Process</summary><div class="think-body"></div>`;
                thinkBody = thinkBox.querySelector('.think-body');
                msgDiv.querySelector('.msg-body').appendChild(thinkBox);
              }
              thinkBody.textContent += delta;
              scrollAgentFeed();
            },
            onContent: (delta) => {
              currentContent += delta;
              if (thinkBox && thinkBox.open) thinkBox.open = false;

              if (!contentDiv) {
                contentDiv = document.createElement('div');
                msgDiv.querySelector('.msg-body').appendChild(contentDiv);
              }
              contentDiv.textContent += delta;
              scrollAgentFeed();
            },
            onError: (err) => reject(new Error(err)),
            onDone: () => resolve()
          }
        );
      });
    } catch (err) {
      agentStatusBar.textContent = `Error: ${err.message}`;
      logTerminal(`Agent Error: ${err.message}`);
      setRunningState(false);
      return;
    }

    agentHistory.push({ role: 'assistant', content: currentContent });

    // Parse tool call
    const toolCall = parseToolCall(currentContent);
    if (!toolCall) {
      agentStatusBar.textContent = 'Task completed.';
      setRunningState(false);
      return;
    }

    // Handle tool call
    agentStatusBar.textContent = `Executing ${toolCall.tool}...`;
    const toolCallId = `tc_${Date.now()}`;
    const approved = await requestToolApproval(toolCallId, toolCall.tool, toolCall.parameters, msgDiv);

    if (!approved) {
      const rejectMsg = `User rejected execution of tool ${toolCall.tool}.`;
      agentHistory.push({ role: 'user', content: rejectMsg });
      continue;
    }

    const result = await executeTool(toolCall.tool, toolCall.parameters);
    renderToolResult(toolCallId, result);

    agentHistory.push({ role: 'user', content: `[TOOL RESULT for ${toolCall.tool}]:\n${result}` });

    // If file was modified, reload editor and file tree
    if (['write_file', 'replace_file_content'].includes(toolCall.tool)) {
      await loadFileTree();
      if (currentActiveFile && toolCall.parameters.filePath === currentActiveFile) {
        await openFile(currentActiveFile);
      }
    }
  }

  setRunningState(false);
}

function parseToolCall(content) {
  const match = content.match(/```tool_call\s*([\s\S]*?)\s*```/i);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]);
    if (parsed.tool) return parsed;
  } catch {}
  return null;
}

async function requestToolApproval(toolCallId, tool, params, container) {
  const isReadOnly = ['read_file', 'list_directory'].includes(tool);
  if (isReadOnly && config.autoApproveReadOnly) return true;
  if (tool === 'run_command' && config.autoApproveTerminal) return true;
  if (['write_file', 'replace_file_content'].includes(tool) && config.autoApproveWrite) return true;

  return new Promise((resolve) => {
    pendingApprovals.set(toolCallId, resolve);

    const card = document.createElement('div');
    card.className = 'tool-card';
    card.id = toolCallId;
    card.innerHTML = `
      <div class="tool-header">
        <span class="tool-name">⚡ Tool: ${tool}</span>
        <span class="tool-badge running" id="badge-${toolCallId}">Awaiting Approval</span>
      </div>
      <div class="tool-content">${JSON.stringify(params, null, 2)}</div>
      <div class="tool-actions" id="actions-${toolCallId}">
        <button class="btn-approve" onclick="resolveApproval('${toolCallId}', true)">Approve</button>
        <button class="btn-reject" onclick="resolveApproval('${toolCallId}', false)">Reject</button>
      </div>
    `;
    container.querySelector('.msg-body').appendChild(card);
    scrollAgentFeed();
  });
}

window.resolveApproval = function(toolCallId, approved) {
  const resolver = pendingApprovals.get(toolCallId);
  if (resolver) {
    resolver(approved);
    pendingApprovals.delete(toolCallId);
  }
  const actions = document.getElementById(`actions-${toolCallId}`);
  if (actions) actions.style.display = 'none';

  const badge = document.getElementById(`badge-${toolCallId}`);
  if (badge) {
    badge.className = approved ? 'tool-badge running' : 'tool-badge rejected';
    badge.textContent = approved ? 'Executing...' : 'Rejected';
  }
};

async function executeTool(tool, params) {
  try {
    switch (tool) {
      case 'read_file': {
        const res = await api.readFile(params.filePath, params.startLine, params.endLine);
        return res.content || res.error;
      }
      case 'write_file': {
        const res = await api.writeFile(params.filePath, params.content, params.overwrite ?? true);
        return res.message || res.error;
      }
      case 'replace_file_content': {
        const res = await api.replaceContent(params.filePath, params.targetContent, params.replacementContent);
        return res.message || res.error;
      }
      case 'run_command': {
        const res = await api.runCommand(params.command, params.timeoutMs);
        logTerminal(`[Bash]: ${params.command}\n${res.output}`);
        return res.output;
      }
      case 'list_directory': {
        const res = await api.listFiles(params.dirPath);
        if (res.error) return res.error;
        return res.items.map((i) => `${i.isDirectory ? '[DIR]' : '[FILE]'} ${i.name}`).join('\n');
      }
      default:
        return `Unknown tool: ${tool}`;
    }
  } catch (err) {
    return `Tool execution failed: ${err.message}`;
  }
}

function renderToolResult(toolCallId, result) {
  const card = document.getElementById(toolCallId);
  if (!card) return;

  const badge = document.getElementById(`badge-${toolCallId}`);
  if (badge) {
    badge.className = 'tool-badge success';
    badge.textContent = 'Completed';
  }

  const outDiv = document.createElement('div');
  outDiv.className = 'tool-content';
  outDiv.style.borderTop = '1px solid var(--border-color)';
  outDiv.textContent = `[Output]:\n${result}`;
  card.appendChild(outDiv);
  scrollAgentFeed();
}

// UI Helpers
function appendUserMessage(text) {
  const el = document.createElement('div');
  el.className = 'agent-msg user';
  el.innerHTML = `<div class="msg-header">You</div><div class="msg-body">${escapeHtml(text)}</div>`;
  agentFeed.appendChild(el);
  scrollAgentFeed();
}

function createAssistantContainer() {
  const el = document.createElement('div');
  el.className = 'agent-msg assistant';
  el.innerHTML = `<div class="msg-header">Antigravity</div><div class="msg-body"></div>`;
  agentFeed.appendChild(el);
  scrollAgentFeed();
  return el;
}

function setRunningState(running) {
  isAgentRunning = running;
  if (!running && activeStreamRequestId) {
    api.cancelOllamaStream(activeStreamRequestId);
    activeStreamRequestId = null;
  }
  agentSendBtn.style.display = running ? 'none' : 'block';
  agentStopBtn.style.display = running ? 'block' : 'none';
  if (!running) agentStatusBar.textContent = '';
}

function scrollAgentFeed() {
  agentFeed.scrollTop = agentFeed.scrollHeight;
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function setupEventListeners() {
  refreshTreeBtn.addEventListener('click', () => loadFileTree());
  saveFileBtn.addEventListener('click', saveCurrentFile);
  clearTermBtn.addEventListener('click', () => { terminalLog.textContent = ''; });

  agentSendBtn.addEventListener('click', submitAgentPrompt);
  agentStopBtn.addEventListener('click', () => setRunningState(false));
  clearAgentBtn.addEventListener('click', () => {
    agentHistory = [];
    agentFeed.innerHTML = '';
    setRunningState(false);
  });

  agentPrompt.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitAgentPrompt();
    }
  });

  // Settings Modal & Activity Bar Tab
  const settingsModal = document.getElementById('ollama-settings-modal');
  const urlInput = document.getElementById('ollama-url-input');
  const modelSelect = document.getElementById('ollama-model-select');
  const statusEl = document.getElementById('ollama-connection-status');
  const warnEl = document.getElementById('ollama-nonloopback-warning');
  const modelWarnEl = document.getElementById('ollama-model-warning');

  const openSettingsModal = async () => {
    urlInput.value = config.host;
    if (config.model && !Array.from(modelSelect.options).some((o) => o.value === config.model)) {
      const opt = document.createElement('option');
      opt.value = config.model;
      opt.textContent = config.model;
      modelSelect.appendChild(opt);
    }
    modelSelect.value = config.model || '';
    settingsModal.style.display = 'flex';
  };

  document.querySelectorAll('.nav-tab[data-tab="settings"]').forEach((btn) => {
    btn.addEventListener('click', openSettingsModal);
  });
  const headerPill = document.getElementById('header-connection-pill');
  if (headerPill) headerPill.addEventListener('click', openSettingsModal);
  document.getElementById('close-ollama-settings-btn').addEventListener('click', () => {
    settingsModal.style.display = 'none';
  });

  let testRequestSeq = 0;

  const runTestAndPopulate = async (targetUrl) => {
    const seq = ++testRequestSeq;
    statusEl.textContent = 'Status: Testing connection...';
    modelWarnEl.style.display = 'none';
    modelSelect.innerHTML = '<option value="">-- Refreshing models... --</option>';
    const res = await api.testOllamaConnection(targetUrl);
    if (seq !== testRequestSeq) return res;
    warnEl.style.display = res.warning ? 'block' : 'none';
    statusEl.textContent = `Status: ${res.status} — ${res.message}`;
    if (!res.ok) {
      modelSelect.innerHTML = '<option value="">-- Server unavailable --</option>';
      return res;
    }
    if (res.ok) {
      const prevModel = modelSelect.value || config.model;
      modelSelect.innerHTML = '';
      if (res.models.length === 0) {
        const emptyOpt = document.createElement('option');
        emptyOpt.value = '';
        emptyOpt.textContent = '-- No models installed --';
        modelSelect.appendChild(emptyOpt);
        modelSelect.value = '';
        if (prevModel) {
          modelWarnEl.textContent = `Warning: Previously selected model "${prevModel}" is unavailable because no models are installed on this server.`;
          modelWarnEl.style.display = 'block';
        }
      } else {
        const placeholderOpt = document.createElement('option');
        placeholderOpt.value = '';
        placeholderOpt.textContent = '-- Select a model --';
        modelSelect.appendChild(placeholderOpt);
        for (const m of res.models) {
          const opt = document.createElement('option');
          opt.value = m.name;
          opt.textContent = m.name;
          modelSelect.appendChild(opt);
        }
        const stillExists = Boolean(prevModel && res.models.some((m) => m.name === prevModel));
        if (stillExists) {
          modelSelect.value = prevModel;
        } else {
          modelSelect.value = '';
          if (prevModel) {
            modelWarnEl.textContent = `Warning: Previously selected model "${prevModel}" is unavailable on this server. Please select another model.`;
            modelWarnEl.style.display = 'block';
          }
        }
      }
    }
    return res;
  };

  document.getElementById('ollama-test-btn').addEventListener('click', () => runTestAndPopulate(urlInput.value));
  document.getElementById('ollama-refresh-models-btn').addEventListener('click', () => runTestAndPopulate(urlInput.value));

  document.getElementById('ollama-reset-btn').addEventListener('click', async () => {
    const res = await api.resetOllamaConfig();
    if (res.ok) {
      config.host = res.config.ollamaBaseUrl;
      config.model = res.config.selectedModel || '';
      urlInput.value = config.host;
      modelSelect.value = config.model;
      warnEl.style.display = 'none';
      modelWarnEl.style.display = 'none';
      statusEl.textContent = `Status: Reset to default (${config.host})`;
      updateHeaderTag();
    }
  });

  document.getElementById('ollama-save-btn').addEventListener('click', async () => {
    const selected = modelSelect.value || '';
    const res = await api.saveOllamaConfig({
      ollamaBaseUrl: urlInput.value,
      selectedModel: selected,
    });
    if (!res.ok) {
      statusEl.textContent = `Status: Invalid URL — ${res.error}`;
      return;
    }
    config.host = res.config.ollamaBaseUrl;
    config.model = res.config.selectedModel || '';
    urlInput.value = config.host;
    warnEl.style.display = res.warning ? 'block' : 'none';
    statusEl.textContent = `Status: Saved (${config.host})`;
    updateHeaderTag();
    logTerminal(`Ollama configuration updated: ${config.host} (Model: ${config.model || 'none'})`);
  });

  // Ctrl+S shortcut to save file
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
      e.preventDefault();
      saveCurrentFile();
    }
  });
}

// Start
window.addEventListener('DOMContentLoaded', init);
