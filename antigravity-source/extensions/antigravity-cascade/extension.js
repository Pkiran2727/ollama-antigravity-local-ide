const vscode = require('vscode');
const http = require('http');
const https = require('https');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');

const { CodebaseIndexer } = require('./codebaseIndexer');
const { DiffManager } = require('./diffManager');
const { repairToolCallJson } = require('./jsonRepair');
const { McpClient } = require('./mcpClient');
const pluginManager = require('./pluginManager');
const ollamaConfig = require('./ollamaConfig');

let activeCascadeTestController = null;
let activeCascadeStreamReq = null;
let activeCascadeStreamTimer = null;
let activeCascadeAbortController = null;

function cancelActiveCascadeGeneration() {
  if (activeCascadeStreamTimer) {
    clearTimeout(activeCascadeStreamTimer);
    activeCascadeStreamTimer = null;
  }
  if (activeCascadeStreamReq) {
    try {
      activeCascadeStreamReq.destroy();
    } catch {}
    activeCascadeStreamReq = null;
  }
  if (activeCascadeAbortController) {
    try {
      activeCascadeAbortController.abort();
    } catch {}
    activeCascadeAbortController = null;
  }
}
const { RulesLoader } = require('./rulesLoader');
const { SkillsLoader } = require('./skillsLoader');

const codebaseIndexer = new CodebaseIndexer();
const mcpClient = new McpClient();
const rulesLoader = new RulesLoader();
const skillsLoader = new SkillsLoader();

let currentModel = 'deepseek-r1:14b';
let ollamaHost = 'http://127.0.0.1:11434';
let chatHistory = [];
let extensionContext = null;
let activeConversationId = null;

function getSavedConversations() {
  if (!extensionContext) return [];
  const list = extensionContext.globalState.get('antigravity.conversations', []);
  return Array.isArray(list) ? list : [];
}

function formatConversationsPayload(list) {
  return [...list]
    .sort((a, b) => {
      if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
      return b.updatedAt - a.updatedAt;
    })
    .map((c) => ({
      id: c.id,
      title: c.title,
      workspaceName: c.workspaceName || 'Workspace',
      pinned: !!c.pinned,
      updatedAt: c.updatedAt,
      messageCount: (c.messages || []).length,
      searchableText: (c.messages || []).map((m) => m.content).join('\n'),
    }));
}

async function saveConversationTurn(role, content) {
  if (!extensionContext || !content) return;
  const list = getSavedConversations();
  const now = Date.now();
  const wsFolder = vscode.workspace.workspaceFolders?.[0];
  const workspaceName = wsFolder ? wsFolder.name : 'Local';
  const workspacePath = wsFolder ? wsFolder.uri.fsPath : '';

  if (!activeConversationId) {
    activeConversationId = `conv_${now}_${Math.random().toString(36).slice(2, 7)}`;
  }
  let conv = list.find((c) => c.id === activeConversationId);
  if (!conv) {
    const cleanTitle = content.replace(/\s+/g, ' ').trim().slice(0, 60) || 'New Conversation';
    conv = {
      id: activeConversationId,
      title: cleanTitle,
      workspaceName,
      workspacePath,
      pinned: false,
      updatedAt: now,
      messages: [],
    };
    list.unshift(conv);
  }
  conv.updatedAt = now;
  if (!conv.workspaceName) conv.workspaceName = workspaceName;
  conv.messages.push({ role, content, timestamp: now });
  if (conv.messages.length > 80) {
    conv.messages = conv.messages.slice(-80);
  }
  const sorted = list.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 100);
  await extensionContext.globalState.update('antigravity.conversations', sorted);
}
let reasoningLevel = 'medium'; // 'low' | 'medium' | 'high'
let contextWindow = 32768;
let temperature = 0.2;
let visionHost = 'http://localhost:5050';
let isAutocompleteEnabled = true;
let activeMode = 'chat'; // 'chat' | 'agent' | 'canvas'
let permissionPreset = 'ask'; // 'ask' | 'workspace' | 'turbo'
let allowOutsideWorkspace = false;

let activeWebviewView = null;
let statusBarItem = null;

function activate(context) {
  extensionContext = context;
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath || process.cwd();

  // Register Visual Diff Review Provider
  DiffManager.register(context);

  // Load Project Rules (GEMINI.md, AGENTS.md, rules/*.md)
  rulesLoader.loadRules(workspaceRoot);

  // Load Skills (SKILL.md runbooks)
  skillsLoader.loadSkills(workspaceRoot);

  // Initialize Dynamic Stdio MCP Client
  mcpClient.init(workspaceRoot).then((toolCount) => {
    console.log(`[Antigravity MCP] Ready with ${toolCount} dynamic tool(s)`);
    broadcastMcpStatus();
  });

  // Trigger workspace codebase symbol indexing
  codebaseIndexer.indexWorkspace().then((count) => {
    console.log(`[Antigravity] Indexed ${count} workspace files`);
    if (activeWebviewView) {
      activeWebviewView.webview.postMessage({
        type: 'codebaseIndexed',
        count: count,
        files: codebaseIndexer.filesIndex.slice(0, 30)
      });
    }
  });

  // Load settings from shared user-level config, globalState, or VS Code config
  const config = vscode.workspace.getConfiguration('antigravity');
  const sharedOllama = ollamaConfig.loadOllamaConfig();
  ollamaHost = sharedOllama.ollamaBaseUrl || context.globalState.get('antigravity.ollamaHost') || config.get('ollamaHost') || ollamaConfig.DEFAULT_OLLAMA_BASE_URL;
  currentModel = sharedOllama.selectedModel || context.globalState.get('antigravity.currentModel') || config.get('defaultModel') || '';
  reasoningLevel = context.globalState.get('antigravity.reasoningLevel') || config.get('reasoningLevel') || 'medium';
  contextWindow = context.globalState.get('antigravity.contextWindow') || config.get('contextWindow') || 32768;
  temperature = context.globalState.get('antigravity.temperature') || config.get('temperature') || 0.2;
  visionHost = context.globalState.get('antigravity.visionHost') || config.get('visionHost') || 'http://localhost:5050';
  isAutocompleteEnabled = context.globalState.get('antigravity.enableAutocomplete', true);
  permissionPreset = context.globalState.get('antigravity.permissionPreset', 'ask');
  allowOutsideWorkspace = context.globalState.get('antigravity.allowOutsideWorkspace', false);

  // 1. Create Status Bar Item
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
  statusBarItem.command = 'antigravity.selectModel';
  statusBarItem.tooltip = 'Click to switch Ollama AI Model';
  updateStatusBar();
  statusBarItem.show();
  context.subscriptions.push(statusBarItem);

  // 2. Register Antigravity Tab Autocomplete (Ghost text / FIM provider)
  registerInlineCompletionProvider(context);

  // 3. Register Inline Edit Command (Ctrl+I / Cmd+I)
  registerInlineEditCommand(context);

  // 4. Register Webview View Provider (Cascade AI Assistant)
  const provider = {
    resolveWebviewView(webviewView, resolveContext, token) {
      activeWebviewView = webviewView;
      webviewView.webview.options = {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')]
      };

      webviewView.webview.html = getHtmlForWebview(webviewView.webview, context.extensionUri);

      webviewView.webview.onDidReceiveMessage(async (msg) => {
        switch (msg.command) {
          case 'getInitState':
            sendInitState();
            sendActiveContext();
            broadcastMcpStatus();
            if (activeWebviewView) {
              activeWebviewView.webview.postMessage({
                type: 'codebaseIndexed',
                count: codebaseIndexer.totalIndexed,
                files: codebaseIndexer.filesIndex.slice(0, 30)
              });
            }
            break;

          case 'selectModel':
            await vscode.commands.executeCommand('antigravity.selectModel');
            break;

          case 'setMode':
            if (msg.mode && ['chat', 'agent', 'canvas'].includes(msg.mode)) {
              activeMode = msg.mode;
              sendInitState();
            }
            break;

          case 'setReasoningLevel':
            if (msg.level && ['low', 'medium', 'high'].includes(msg.level)) {
              reasoningLevel = msg.level;
              await context.globalState.update('antigravity.reasoningLevel', reasoningLevel);
              updateStatusBar();
              sendInitState();
            }
            break;

          case 'saveSettings':
            if (msg.settings) {
              if (msg.settings.reasoningLevel) reasoningLevel = msg.settings.reasoningLevel;
              if (msg.settings.contextWindow) contextWindow = parseInt(msg.settings.contextWindow, 10);
              if (msg.settings.temperature !== undefined) temperature = parseFloat(msg.settings.temperature);
              if (msg.settings.ollamaHost) ollamaHost = msg.settings.ollamaHost.trim();
              if (msg.settings.visionHost) visionHost = msg.settings.visionHost.trim();
              if (msg.settings.enableAutocomplete !== undefined) {
                isAutocompleteEnabled = !!msg.settings.enableAutocomplete;
                await context.globalState.update('antigravity.enableAutocomplete', isAutocompleteEnabled);
              }

              await context.globalState.update('antigravity.reasoningLevel', reasoningLevel);
              await context.globalState.update('antigravity.contextWindow', contextWindow);
              await context.globalState.update('antigravity.temperature', temperature);
              await context.globalState.update('antigravity.ollamaHost', ollamaHost);
              await context.globalState.update('antigravity.visionHost', visionHost);

              updateStatusBar();
              sendInitState();
              vscode.window.showInformationMessage('Antigravity Settings updated successfully!');
            }
            break;

          case 'installPlugin': {
            const plugin = pluginManager.PLUGIN_CATALOG.find((p) => p.id === msg.id);
            if (!plugin) break;
            const wsRoot = vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath || process.cwd();
            const installed = context.globalState.get('antigravity.installedPlugins', ['filesystem', 'chromium-vision', 'ollama-local']);
            const pluginAuth = context.globalState.get('antigravity.pluginAuth', {});

            let cred = '';
            if (plugin.authType === 'token' || plugin.authType === 'cli_or_token') {
              const input = await vscode.window.showInputBox({
                prompt: plugin.authPrompt || `Enter credentials for ${plugin.name}`,
                password: true,
                ignoreFocusOut: true,
              });
              if (input === undefined && plugin.authType === 'token') {
                vscode.window.showWarningMessage(`${plugin.name} install cancelled: credentials required.`);
                break;
              }
              cred = input || '';
              if (cred) pluginAuth[plugin.id] = 'connected';
            } else if (plugin.authType === 'oauth_browser') {
              const choice = await vscode.window.showInformationMessage(
                `${plugin.name} requires authentication. Open login in browser or paste a token?`,
                'Open Browser Login',
                'Enter Token',
                'Skip for Now'
              );
              if (choice === 'Open Browser Login' && plugin.authUrl) {
                vscode.env.openExternal(vscode.Uri.parse(plugin.authUrl));
                pluginAuth[plugin.id] = 'connected';
              } else if (choice === 'Enter Token') {
                const tok = await vscode.window.showInputBox({
                  prompt: plugin.authPrompt || `Enter token for ${plugin.name}`,
                  password: true,
                  ignoreFocusOut: true,
                });
                if (tok) {
                  cred = tok;
                  pluginAuth[plugin.id] = 'connected';
                }
              } else {
                pluginAuth[plugin.id] = 'needs_auth';
              }
            } else {
              pluginAuth[plugin.id] = 'connected';
            }

            if (!plugin.builtin) {
              const cfgPath = pluginManager.getTargetMcpConfigPath(mcpClient, wsRoot);
              pluginManager.upsertPluginInMcpConfig(plugin, cfgPath, cred);
              if (pluginAuth[plugin.id] !== 'needs_auth') {
                mcpClient.shutdown();
                await mcpClient.init(wsRoot);
                broadcastMcpStatus();
              }
            }

            const nextInstalled = installed.includes(plugin.id) ? installed : [...installed, plugin.id];
            await context.globalState.update('antigravity.installedPlugins', nextInstalled);
            await context.globalState.update('antigravity.pluginAuth', pluginAuth);
            sendInitState();
            const statusNote = pluginAuth[plugin.id] === 'needs_auth'
              ? `${plugin.name} installed (Sign in required to connect).`
              : `${plugin.name} installed & connected!`;
            vscode.window.showInformationMessage(statusNote);
            break;
          }

          case 'signInPlugin': {
            const plugin = pluginManager.PLUGIN_CATALOG.find((p) => p.id === msg.id);
            if (!plugin) break;
            const wsRoot = vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath || process.cwd();
            const pluginAuth = context.globalState.get('antigravity.pluginAuth', {});

            const choice = plugin.authUrl
              ? await vscode.window.showInformationMessage(
                  `Sign in to ${plugin.name}`,
                  'Open Browser Login',
                  'Enter Token / Credentials'
                )
              : 'Enter Token / Credentials';

            if (choice === 'Open Browser Login' && plugin.authUrl) {
              vscode.env.openExternal(vscode.Uri.parse(plugin.authUrl));
              pluginAuth[plugin.id] = 'connected';
            } else if (choice === 'Enter Token / Credentials') {
              const tok = await vscode.window.showInputBox({
                prompt: plugin.authPrompt || `Enter credentials for ${plugin.name}`,
                password: true,
                ignoreFocusOut: true,
              });
              if (tok) {
                const cfgPath = pluginManager.getTargetMcpConfigPath(mcpClient, wsRoot);
                pluginManager.upsertPluginInMcpConfig(plugin, cfgPath, tok);
                mcpClient.shutdown();
                await mcpClient.init(wsRoot);
                broadcastMcpStatus();
                pluginAuth[plugin.id] = 'connected';
              }
            }

            await context.globalState.update('antigravity.pluginAuth', pluginAuth);
            sendInitState();
            break;
          }

          case 'uninstallPlugin': {
            const plugin = pluginManager.PLUGIN_CATALOG.find((p) => p.id === msg.id);
            if (!plugin || plugin.builtin) break;
            const wsRoot = vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath || process.cwd();
            const installed = context.globalState.get('antigravity.installedPlugins', ['filesystem', 'chromium-vision', 'ollama-local']);
            const pluginAuth = context.globalState.get('antigravity.pluginAuth', {});

            const cfgPath = pluginManager.getTargetMcpConfigPath(mcpClient, wsRoot);
            pluginManager.removePluginFromMcpConfig(plugin.id, cfgPath);
            mcpClient.shutdown();
            await mcpClient.init(wsRoot);
            broadcastMcpStatus();

            delete pluginAuth[plugin.id];
            await context.globalState.update('antigravity.installedPlugins', installed.filter((p) => p !== plugin.id));
            await context.globalState.update('antigravity.pluginAuth', pluginAuth);
            sendInitState();
            vscode.window.showInformationMessage(`${plugin.name} uninstalled.`);
            break;
          }

          case 'openSettings':
            openAntigravitySettingsTab(context);
            break;

          case 'visionInspect':
            await executeVisionInspection(msg.url, msg.prompt);
            break;

          case 'newChat':
            await vscode.commands.executeCommand('antigravity.newChat');
            break;

          case 'cancelGeneration':
            cancelActiveCascadeGeneration();
            if (activeWebviewView) {
              activeWebviewView.webview.postMessage({ type: 'done' });
            }
            break;

          case 'listConversations':
            if (activeWebviewView) {
              activeWebviewView.webview.postMessage({
                type: 'conversationsList',
                conversations: formatConversationsPayload(getSavedConversations()),
                activeId: activeConversationId,
              });
            }
            break;

          case 'loadConversation': {
            const conv = getSavedConversations().find((c) => c.id === msg.id);
            if (conv && activeWebviewView) {
              activeConversationId = conv.id;
              chatHistory = conv.messages.map((m) => ({ role: m.role, content: m.content }));
              activeWebviewView.webview.postMessage({
                type: 'conversationLoaded',
                conversation: conv,
              });
            }
            break;
          }

          case 'renameConversation': {
            const list = getSavedConversations();
            const target = list.find((c) => c.id === msg.id);
            if (target && typeof msg.title === 'string' && msg.title.trim()) {
              target.title = msg.title.trim().slice(0, 80);
              await context.globalState.update('antigravity.conversations', list);
            }
            if (activeWebviewView) {
              activeWebviewView.webview.postMessage({
                type: 'conversationsList',
                conversations: formatConversationsPayload(list),
                activeId: activeConversationId,
              });
            }
            break;
          }

          case 'togglePinConversation': {
            const list = getSavedConversations();
            const target = list.find((c) => c.id === msg.id);
            if (target) {
              target.pinned = !target.pinned;
              await context.globalState.update('antigravity.conversations', list);
            }
            if (activeWebviewView) {
              activeWebviewView.webview.postMessage({
                type: 'conversationsList',
                conversations: formatConversationsPayload(list),
                activeId: activeConversationId,
              });
            }
            break;
          }

          case 'deleteConversation': {
            const filtered = getSavedConversations().filter((c) => c.id !== msg.id);
            await context.globalState.update('antigravity.conversations', filtered);
            if (activeConversationId === msg.id) {
              activeConversationId = null;
              chatHistory = [];
            }
            if (activeWebviewView) {
              activeWebviewView.webview.postMessage({
                type: 'conversationsList',
                conversations: formatConversationsPayload(filtered),
                activeId: activeConversationId,
              });
            }
            break;
          }

          case 'reindexCodebase':
            await vscode.commands.executeCommand('antigravity.reindexCodebase');
            break;

          case 'copyCode':
            if (msg.text) {
              await vscode.env.clipboard.writeText(msg.text);
              vscode.window.showInformationMessage('Code copied to clipboard');
            }
            break;

          case 'applyCode':
            if (msg.text) {
              await applyCodeToActiveEditor(msg.text);
            }
            break;

          case 'reviewDiff':
            if (msg.text) {
              const editor = vscode.window.activeTextEditor;
              if (editor && editor.document) {
                await DiffManager.showDiffReview(editor.document.uri, msg.text);
              } else {
                vscode.window.showWarningMessage('Please open a file in the editor to review the diff against!');
              }
            }
            break;

          case 'reloadMcp':
            await vscode.commands.executeCommand('antigravity.reloadMcp');
            break;

          case 'listMcpTools':
            await vscode.commands.executeCommand('antigravity.listMcpTools');
            break;

          case 'chat':
            if (msg.text) {
              if (activeMode === 'agent') {
                await handleAgentLoop(msg.text);
              } else {
                await handleChatRequest(msg.text, msg.attachedImage);
              }
            }
            break;
        }
      });

      webviewView.onDidDispose(() => {
        if (activeWebviewView === webviewView) {
          activeWebviewView = null;
        }
      });
    }
  };

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('antigravity.cascadeView', provider, {
      webviewOptions: { retainContextWhenHidden: true }
    })
  );

  // Command: Select Model
  const selectModelCmd = vscode.commands.registerCommand('antigravity.selectModel', async () => {
    try {
      const cleanHost = ollamaHost.replace(/\/+$/, '');
      const res = await fetch(`${cleanHost}/api/tags`);
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      const data = await res.json();
      const allModels = data.models || [];

      if (allModels.length === 0) {
        vscode.window.showWarningMessage(`No models found on Ollama server at ${cleanHost}`);
        return;
      }

      const items = allModels.map((m) => {
        const isSelected = currentModel === m.name;
        const sizeGb = (m.size / (1024 * 1024 * 1024)).toFixed(1);
        return {
          label: isSelected ? `$(check) ${m.name}` : `   ${m.name}`,
          description: `${sizeGb} GB`,
          detail: `Format: ${m.details?.format || 'gguf'} | Family: ${m.details?.family || 'llm'}`,
          rawName: m.name
        };
      });

      const picked = await vscode.window.showQuickPick(items, {
        placeHolder: `Current model: ${currentModel}. Choose model to use:`
      });

      if (picked && picked.rawName) {
        currentModel = picked.rawName;
        await context.globalState.update('antigravity.currentModel', currentModel);
        ollamaConfig.saveOllamaConfig({ ollamaBaseUrl: ollamaHost, selectedModel: currentModel });
        updateStatusBar();
        sendInitState();
        vscode.window.showInformationMessage(`Switched model to: ${currentModel}`);
      }
    } catch (err) {
      vscode.window.showErrorMessage(`Cannot reach Ollama at ${ollamaHost}: ${err.message}`);
    }
  });
  context.subscriptions.push(selectModelCmd);

  // Command: Toggle Tab Autocomplete
  const toggleAutoCmd = vscode.commands.registerCommand('antigravity.toggleAutocomplete', async () => {
    isAutocompleteEnabled = !isAutocompleteEnabled;
    await context.globalState.update('antigravity.enableAutocomplete', isAutocompleteEnabled);
    vscode.window.showInformationMessage(`Antigravity Tab Autocomplete: ${isAutocompleteEnabled ? 'ENABLED' : 'DISABLED'}`);
    sendInitState();
  });
  context.subscriptions.push(toggleAutoCmd);

  // Command: Open Settings
  const openSettingsCmd = vscode.commands.registerCommand('antigravity.openSettings', () => {
    if (activeWebviewView) {
      activeWebviewView.webview.postMessage({ type: 'toggleSettingsDrawer' });
    }
  });
  context.subscriptions.push(openSettingsCmd);

  // Command: Vision Inspect Webpage
  const visionInspectCmd = vscode.commands.registerCommand('antigravity.visionInspect', async () => {
    const url = await vscode.window.showInputBox({
      prompt: 'Enter URL for Chromium Vision Subagent to inspect',
      placeHolder: 'http://localhost:3000, http://localhost:8080 or https://example.com',
      value: 'http://localhost:3000'
    });
    if (url && url.trim()) {
      await executeVisionInspection(url.trim());
    }
  });
  context.subscriptions.push(visionInspectCmd);

  // Command: Set Host
  const setHostCmd = vscode.commands.registerCommand('antigravity.setHost', async () => {
    const input = await vscode.window.showInputBox({
      prompt: 'Enter Ollama Server URL',
      value: ollamaHost,
      placeHolder: 'http://127.0.0.1:11434 or http://localhost:11434'
    });

    if (input && input.trim()) {
      const check = ollamaConfig.validateAndNormalizeOllamaUrl(input);
      if (!check.valid) {
        vscode.window.showErrorMessage(check.error);
        return;
      }
      ollamaHost = check.normalizedUrl;
      await context.globalState.update('antigravity.ollamaHost', ollamaHost);
      ollamaConfig.saveOllamaConfig({ ollamaBaseUrl: ollamaHost, selectedModel: currentModel });
      sendInitState();
      if (check.warning) {
        vscode.window.showWarningMessage(check.warning);
      }
      vscode.window.showInformationMessage(`Ollama server updated to ${ollamaHost}`);
    }
  });
  context.subscriptions.push(setHostCmd);

  // Command: New Chat
  const newChatCmd = vscode.commands.registerCommand('antigravity.newChat', () => {
    cancelActiveCascadeGeneration();
    chatHistory = [];
    activeConversationId = null;
    if (activeWebviewView) {
      activeWebviewView.webview.postMessage({ type: 'clearChat' });
    }
  });
  context.subscriptions.push(newChatCmd);

  // Command: Reindex Codebase
  const reindexCmd = vscode.commands.registerCommand('antigravity.reindexCodebase', async () => {
    vscode.window.showInformationMessage('⚡ Antigravity: Indexing codebase symbols...');
    const count = await codebaseIndexer.indexWorkspace();
    vscode.window.showInformationMessage(`✅ Antigravity: Indexed ${count} codebase files!`);
    if (activeWebviewView) {
      activeWebviewView.webview.postMessage({
        type: 'codebaseIndexed',
        count: count,
        files: codebaseIndexer.filesIndex.slice(0, 30)
      });
    }
  });
  context.subscriptions.push(reindexCmd);

  // Command: Review Diff in Side-by-Side Editor
  const reviewDiffCmd = vscode.commands.registerCommand('antigravity.reviewDiff', async (proposedCode, customTitle) => {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !editor.document) {
      vscode.window.showWarningMessage('Please open a file in editor to review diff against!');
      return;
    }
    await DiffManager.showDiffReview(editor.document.uri, proposedCode || '', customTitle);
  });
  context.subscriptions.push(reviewDiffCmd);

  // Command: Reload MCP Servers, Rules & Skills
  const reloadMcpCmd = vscode.commands.registerCommand('antigravity.reloadMcp', async () => {
    vscode.window.showInformationMessage('🔄 Antigravity: Reloading MCP Servers, Rules & Skills...');
    mcpClient.shutdown();
    rulesLoader.loadRules(workspaceRoot);
    skillsLoader.loadSkills(workspaceRoot);
    const toolCount = await mcpClient.init(workspaceRoot);
    vscode.window.showInformationMessage(`✅ Antigravity: Active with ${toolCount} dynamic MCP tools, ${skillsLoader.skills.size} skills, ${rulesLoader.rules.length} rules!`);
    broadcastMcpStatus();
  });
  context.subscriptions.push(reloadMcpCmd);

  // Command: List Discovered MCP Tools
  const listMcpCmd = vscode.commands.registerCommand('antigravity.listMcpTools', async () => {
    const tools = mcpClient.getRegisteredTools();
    if (tools.length === 0) {
      vscode.window.showInformationMessage('No dynamic MCP tools currently active. Add servers to mcp_config.json');
      return;
    }
    const items = tools.map((t) => ({
      label: `$(tools) ${t.name}`,
      description: `Server: ${t.server}`,
      detail: t.description
    }));
    await vscode.window.showQuickPick(items, { placeHolder: `Active Antigravity MCP Tools (${tools.length})` });
  });
  context.subscriptions.push(listMcpCmd);

  // Auto-focus Cascade panel on launch
  setTimeout(async () => {
    try {
      await vscode.commands.executeCommand('workbench.action.focusAuxiliaryBar');
    } catch (e) {}
  }, 1000);

  // Listen for editor changes to update context badge
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(() => {
      sendActiveContext();
    })
  );
}

function broadcastMcpStatus() {
  if (activeWebviewView) {
    activeWebviewView.webview.postMessage({
      type: 'mcpStatusUpdate',
      servers: mcpClient.getServerStatuses(),
      toolCount: mcpClient.toolMap.size,
      skillsCount: skillsLoader.skills.size,
      rulesCount: rulesLoader.rules.length,
      tools: mcpClient.getRegisteredTools().map((t) => ({ name: t.name, server: t.server, desc: t.description })),
      skills: Array.from(skillsLoader.skills.values()).map((s) => ({ name: s.name, desc: s.description }))
    });
  }
}

// =========================================================================
// FEATURE 1: Antigravity Tab (Ghost Text Autocomplete / FIM Provider)
// =========================================================================
function registerInlineCompletionProvider(context) {
  const provider = {
    async provideInlineCompletionItems(document, position, contextItem, token) {
      if (!isAutocompleteEnabled) return [];

      const lineText = document.lineAt(position.line).text;
      const prefix = document.getText(
        new vscode.Range(new vscode.Position(Math.max(0, position.line - 25), 0), position)
      );
      const suffix = document.getText(
        new vscode.Range(position, new vscode.Position(Math.min(document.lineCount - 1, position.line + 15), 0))
      );

      if (!prefix.trim()) return [];

      // Debounce: wait 250ms for user to stop typing
      await new Promise((r) => setTimeout(r, 250));
      if (token.isCancellationRequested) return [];

      try {
        const cleanHost = ollamaHost.replace(/\/+$/, '');
        // Fast Fill-in-the-Middle (FIM) prompt
        const prompt = `<PRE> ${prefix} <SUF> ${suffix} <MID>`;

        const res = await fetch(`${cleanHost}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: currentModel,
            prompt: prompt,
            raw: true,
            stream: false,
            options: {
              num_predict: 48,
              temperature: 0.1,
              stop: ['\n\n', '<MID>', '<PRE>', '<SUF>', '<|endoftext|>']
            }
          })
        });

        if (!res.ok) return [];
        const data = await res.json();
        let completion = data.response || '';
        if (!completion || !completion.trim()) return [];

        // Remove trailing stop sequences
        completion = completion.replace(/<MID>|<PRE>|<SUF>|<\|endoftext\|>/g, '');

        return [
          new vscode.InlineCompletionItem(
            completion,
            new vscode.Range(position, position)
          )
        ];
      } catch (e) {
        return [];
      }
    }
  };

  context.subscriptions.push(
    vscode.languages.registerInlineCompletionItemProvider({ pattern: '**' }, provider)
  );
}

// =========================================================================
// FEATURE 2: Inline Edit Command (Ctrl+I / Cmd+I)
// =========================================================================
function registerInlineEditCommand(context) {
  const inlineEditCmd = vscode.commands.registerCommand('antigravity.inlineEdit', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage('Open a file first to use Antigravity Inline Edit (Ctrl+I)!');
      return;
    }

    let selection = editor.selection;
    let selectedText = editor.document.getText(selection);

    // If no text selected, select the current line or function block
    if (selection.isEmpty) {
      const line = editor.document.lineAt(selection.active.line);
      selection = new vscode.Selection(line.range.start, line.range.end);
      selectedText = line.text;
    }

    const instruction = await vscode.window.showInputBox({
      title: 'Antigravity Inline Edit (Ctrl+I)',
      prompt: `Edit selected code in ${editor.document.fileName.split('/').pop().split('\\').pop()}`,
      placeHolder: 'e.g. Add error handling, refactor to async/await, add type hints, optimize loop'
    });

    if (!instruction || !instruction.trim()) return;

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: '⚡ Antigravity is editing code...',
        cancellable: false
      },
      async () => {
        try {
          const cleanHost = ollamaHost.replace(/\/+$/, '');
          const sysPrompt = 'You are an expert AI code editor. You will receive an original code snippet and an edit instruction. Output ONLY the replacement code. Do NOT include markdown code blocks (```), do NOT include explanations, do NOT add chatter. Just output the raw code.';
          const userPrompt = `[Instruction]: ${instruction}\n\n[Original Code]:\n${selectedText}`;

          const res = await fetch(`${cleanHost}/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: currentModel,
              messages: [
                { role: 'system', content: sysPrompt },
                { role: 'user', content: userPrompt }
              ],
              stream: false,
              options: {
                num_ctx: 16384,
                temperature: 0.1
              }
            })
          });

          if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
          const data = await res.json();
          let newCode = data.message?.content || '';

          // Strip <think> tags if reasoning model
          newCode = newCode.replace(/<think>[\s\S]*?<\/think>/g, '').trim();

          // Strip accidental markdown fences
          if (newCode.startsWith('```')) {
            newCode = newCode.replace(/^```[a-zA-Z0-9_-]*\n/, '').replace(/\n```$/, '');
          }

          if (newCode) {
            // For multi-line edits, offer side-by-side diff review
            if (newCode.includes('\n') && newCode.split('\n').length > 2) {
              const action = await vscode.window.showInformationMessage(
                `⚡ Antigravity: Generated ${newCode.split('\n').length} lines. Apply directly or review diff?`,
                '✅ Apply Directly',
                '👁️ Review Diff',
                '❌ Discard'
              );
              if (action === '👁️ Review Diff') {
                const fullText = editor.document.getText();
                const startOff = editor.document.offsetAt(selection.start);
                const endOff = editor.document.offsetAt(selection.end);
                const proposedDoc = fullText.substring(0, startOff) + newCode + fullText.substring(endOff);
                await DiffManager.showDiffReview(editor.document.uri, proposedDoc);
                return;
              } else if (action === '❌ Discard') {
                return;
              }
            }

            await editor.edit((editBuilder) => {
              editBuilder.replace(selection, newCode);
            });
            vscode.window.showInformationMessage('⚡ Antigravity: Code updated inline! (Ctrl+Z to undo)');
          }
        } catch (err) {
          vscode.window.showErrorMessage(`Inline edit failed: ${err.message}`);
        }
      }
    );
  });

  context.subscriptions.push(inlineEditCmd);
}

// =========================================================================
// FEATURE 3: Autonomous Agent Mode (Auto-Pilot with Local Tools)
// =========================================================================
async function handleAgentLoop(goalText) {
  if (!activeWebviewView) return;
  saveConversationTurn('user', goalText).catch(() => {});

  activeWebviewView.webview.postMessage({
    type: 'startAssistant',
    model: `${currentModel} [AGENT MODE]`
  });

  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath || process.cwd();

  const mcpTools = mcpClient.getRegisteredTools();
  let mcpToolsSection = '';
  if (mcpTools.length > 0) {
    mcpToolsSection = '\nDYNAMIC MCP TOOLS (Configured in mcp_config.json):\n' +
      mcpTools.map((t) => `- ${t.name}(${Object.keys(t.inputSchema?.properties || {}).join(', ')}): ${t.description}`).join('\n');
  }

  const projectRules = rulesLoader.formatRulesForPrompt(2000);
  const skillsCatalog = skillsLoader.formatCatalogForPrompt();

  const systemInstructions = `You are Antigravity Autonomous Agent running inside the user's IDE workspace (${workspaceRoot}).
Your objective is to accomplish the user's task by planning and executing tools iteratively.
You have the following tools available:

BUILT-IN TOOLS:
1. execute_terminal(command) / run_command(command): Execute a shell/bash command in the workspace directory.
2. read_file(path) / view_file(path): Read the full contents of a file (path relative to workspace root).
3. write_file(path, content) / write_to_file(path, content): Create or overwrite a file in the workspace.
4. replace_file_content(path, targetContent, replacementContent): Surgically find and replace a specific code block in an existing file.
5. list_dir(path): List files and directories in a path.
6. browser_inspect(url): Navigate Chromium and inspect web page UI, screenshot, and DOM.
7. read_skill(name): Retrieve full step-by-step runbook instructions for an available specialized skill.
${mcpToolsSection}

${projectRules ? `${projectRules}\n` : ''}${skillsCatalog ? `${skillsCatalog}\n` : ''}
HOW TO USE TOOLS:
To invoke a tool, output a single JSON block strictly wrapped inside \`\`\`tool_call ... \`\`\` tags:
\`\`\`tool_call
{"tool": "execute_terminal", "args": {"command": "git status"}}
\`\`\`
Or an MCP tool:
\`\`\`tool_call
{"tool": "mcp_...", "args": {...}}
\`\`\`
Or read a skill runbook:
\`\`\`tool_call
{"tool": "read_skill", "args": {"name": "skill-name"}}
\`\`\`

After each tool call, the system will execute it and provide you with the output.
When the entire goal is completed, output your final summary to the user without any more tool_call tags.`;

  const conversationHistory = [
    { role: 'system', content: systemInstructions },
    { role: 'user', content: goalText }
  ];

  let stepCount = 0;
  const maxSteps = 8;

  while (stepCount < maxSteps) {
    stepCount++;

    try {
      const cleanHost = ollamaHost.replace(/\/+$/, '');
      const res = await fetch(`${cleanHost}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: currentModel,
          messages: conversationHistory,
          stream: false,
          options: {
            num_ctx: contextWindow,
            temperature: 0.2
          }
        })
      });

      if (!res.ok) throw new Error(`Ollama error HTTP ${res.status}`);
      const data = await res.json();
      const assistantMsg = data.message?.content || '';

      // Stream thinking or text to UI
      activeWebviewView.webview.postMessage({
        type: 'chunk',
        text: assistantMsg + '\n\n'
      });

      conversationHistory.push({ role: 'assistant', content: assistantMsg });

      // Check if assistant called a tool with fault-tolerant JSON repair
      const toolCallObj = repairToolCallJson(assistantMsg);
      if (!toolCallObj || !toolCallObj.tool) {
        // Agent finished without calling further tools (or completed task)
        break;
      }

      const toolName = toolCallObj.tool;
      const toolArgs = toolCallObj.args || {};

      // Execute tool
      activeWebviewView.webview.postMessage({
        type: 'chunk',
        text: `> ⚙️ **[Agent Tool Step ${stepCount}]:** \`${toolName}\` (${JSON.stringify(toolArgs)})\n\n`
      });

      const toolResult = await executeAgentTool(toolName, toolArgs, workspaceRoot);

      activeWebviewView.webview.postMessage({
        type: 'chunk',
        text: `\`\`\`text\n${toolResult.substring(0, 400)}${toolResult.length > 400 ? '... [truncated]' : ''}\n\`\`\`\n\n`
      });

      conversationHistory.push({
        role: 'user',
        content: `[Tool Execution Result for ${toolName}]:\n${toolResult}`
      });

    } catch (err) {
      activeWebviewView.webview.postMessage({
        type: 'error',
        error: `Agent step ${stepCount} failed: ${err.message}`
      });
      break;
    }
  }

  activeWebviewView.webview.postMessage({ type: 'done' });
}

function executeAgentTool(toolName, args, workspaceRoot) {
  return new Promise(async (resolve) => {
    try {
      // 1. Skill Progressive Disclosure Runner
      if (toolName === 'read_skill') {
        const skillName = args.name || args.skill_name;
        if (!skillName) return resolve('Error: skill name required in args');
        const content = skillsLoader.getSkillContent(skillName);
        if (content) {
          return resolve(`[SKILL: ${skillName} RUNBOOK INSTRUCTIONS]:\n${content}`);
        }
        return resolve(`Skill "${skillName}" not found. Available skills: ${skillsLoader.listSkillNames().join(', ')}`);
      }

      // 2. Dynamic MCP Tools Router
      if (mcpClient.toolMap.has(toolName)) {
        try {
          const res = await mcpClient.callTool(toolName, args);
          return resolve(res);
        } catch (mcpErr) {
          return resolve(`MCP Tool Execution Error (${toolName}): ${mcpErr.message}`);
        }
      }

      // 3. Built-in Tools
      const resolveContainedPath = (rawPath) => {
        if (typeof rawPath !== 'string' || rawPath.includes('\0')) {
          throw new Error('Access denied: Invalid path.');
        }
        const resolvedRoot = fs.existsSync(workspaceRoot)
          ? fs.realpathSync(path.resolve(workspaceRoot))
          : path.resolve(workspaceRoot);
        const trimmed = rawPath.trim();
        const candidate = path.isAbsolute(trimmed)
          ? path.resolve(trimmed)
          : path.resolve(resolvedRoot, trimmed || '.');
        const isWithin = (rootP, targetP) => {
          const r = process.platform === 'win32' ? rootP.toLowerCase() : rootP;
          const t = process.platform === 'win32' ? targetP.toLowerCase() : targetP;
          const rel = path.relative(r, t);
          return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
        };
        if (!isWithin(resolvedRoot, candidate)) {
          throw new Error(`Access denied: Path "${rawPath}" is outside the authorized workspace.`);
        }
        if (fs.existsSync(candidate)) {
          const realCandidate = fs.realpathSync(candidate);
          if (!isWithin(resolvedRoot, realCandidate)) {
            throw new Error(`Access denied: Symlink "${rawPath}" escapes the authorized workspace.`);
          }
          return realCandidate;
        }
        let current = path.dirname(candidate);
        while (!fs.existsSync(current)) {
          const parent = path.dirname(current);
          if (parent === current) break;
          current = parent;
        }
        if (fs.existsSync(current)) {
          const realAncestor = fs.realpathSync(current);
          if (!isWithin(resolvedRoot, realAncestor)) {
            throw new Error(`Access denied: Parent directory for "${rawPath}" escapes the authorized workspace.`);
          }
        }
        return candidate;
      };

      if (toolName === 'execute_terminal' || toolName === 'run_command') {
        const cmd = args.command || args.CommandLine || args.cmd;
        if (!cmd || typeof cmd !== 'string' || !cmd.trim()) return resolve('Error: command required');
        if (!vscode || !vscode.window || typeof vscode.window.showWarningMessage !== 'function') {
          return resolve('Command execution denied: Approval UI is unavailable.');
        }
        vscode.window.showWarningMessage(
          `Allow shell command execution?\n\nCommand: ${cmd}\nWorking Directory: ${workspaceRoot}`,
          { modal: true },
          'Approve and Run'
        ).then((selection) => {
          if (selection !== 'Approve and Run') {
            return resolve('Command execution denied: User did not approve the command.');
          }
          exec(cmd, { cwd: workspaceRoot, timeout: 30000, maxBuffer: 1024 * 1024 * 4 }, (error, stdout, stderr) => {
            if (error) {
              return resolve(`Exit Code ${error.code}:\n${stderr || error.message}`);
            }
            resolve(stdout || stderr || 'Command succeeded with zero output.');
          });
        }, () => {
          resolve('Command execution denied: Approval prompt failed.');
        });
      } else if (toolName === 'read_file' || toolName === 'view_file') {
        const targetPath = resolveContainedPath(args.path || args.AbsolutePath || args.file || '');
        if (!fs.existsSync(targetPath)) return resolve(`Error: File ${args.path || args.AbsolutePath || args.file} does not exist`);
        const content = fs.readFileSync(targetPath, 'utf8');
        resolve(content.substring(0, 10000));
      } else if (toolName === 'write_file' || toolName === 'write_to_file') {
        const targetPath = resolveContainedPath(args.path || args.TargetFile || args.file || '');
        const fileContent = args.content !== undefined ? args.content : (args.CodeContent !== undefined ? args.CodeContent : '');
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, fileContent, 'utf8');
        resolve(`Successfully wrote ${Buffer.byteLength(fileContent)} bytes to ${args.path || args.TargetFile || args.file}`);
      } else if (toolName === 'replace_file_content') {
        const targetPath = resolveContainedPath(args.path || args.TargetFile || args.file || '');
        if (!fs.existsSync(targetPath)) return resolve(`Error: File does not exist for replacement: ${targetPath}`);
        const currentContent = fs.readFileSync(targetPath, 'utf8');
        const targetSnippet = args.targetContent || args.TargetContent || '';
        const replacementSnippet = args.replacementContent !== undefined ? args.replacementContent : (args.ReplacementContent !== undefined ? args.ReplacementContent : '');
        if (!targetSnippet) return resolve('Error: targetContent is required for replace_file_content');
        if (!currentContent.includes(targetSnippet)) {
          return resolve(`Error: targetContent could not be uniquely found in ${targetPath}`);
        }
        const updated = currentContent.replace(targetSnippet, replacementSnippet);
        fs.writeFileSync(targetPath, updated, 'utf8');
        resolve(`Successfully replaced code block in ${args.path || args.TargetFile || args.file}`);
      } else if (toolName === 'list_dir') {
        const targetDir = resolveContainedPath(args.path || args.DirectoryPath || '.');
        if (!fs.existsSync(targetDir)) return resolve(`Error: Directory ${args.path || args.DirectoryPath} not found`);
        const files = fs.readdirSync(targetDir);
        resolve(files.slice(0, 100).join('\n'));
      } else if (toolName === 'browser_inspect') {
        executeVisionInspection(args.url || 'http://localhost:3000').then(() => {
          resolve(`Chromium inspected ${args.url}. Screenshot and DOM captured.`);
        }).catch((e) => {
          resolve(`Browser error: ${e.message}`);
        });
      } else {
        resolve(`Unknown tool: ${toolName}`);
      }
    } catch (err) {
      resolve(`Tool execution exception: ${err.message}`);
    }
  });
}

function updateStatusBar() {
  if (!statusBarItem) return;
  const levelBadge = reasoningLevel.toUpperCase().charAt(0);
  const autoBadge = isAutocompleteEnabled ? 'Tab:ON' : 'Tab:OFF';
  statusBarItem.text = `$(sparkle) ${currentModel} [${levelBadge}] [${autoBadge}]`;
  statusBarItem.tooltip = `Active Model: ${currentModel} | Reasoning: ${reasoningLevel.toUpperCase()} | Autocomplete: ${autoBadge} | Context: ${contextWindow} tokens`;
}

function getWorkspaceMeta() {
  const wsFolder = vscode.workspace.workspaceFolders?.[0];
  const workspaceName = wsFolder ? wsFolder.name : 'Workspace';
  let gitBranch = 'main';
  if (wsFolder) {
    try {
      const headPath = path.join(wsFolder.uri.fsPath, '.git', 'HEAD');
      if (fs.existsSync(headPath)) {
        const head = fs.readFileSync(headPath, 'utf8').trim();
        if (head.startsWith('ref: refs/heads/')) {
          gitBranch = head.replace('ref: refs/heads/', '');
        } else if (head) {
          gitBranch = head.slice(0, 7);
        }
      }
    } catch {}
  }
  return { workspaceName, gitBranch };
}

function sendInitState() {
  if (activeWebviewView) {
    const { workspaceName, gitBranch } = getWorkspaceMeta();
    activeWebviewView.webview.postMessage({
      type: 'initState',
      model: currentModel,
      host: ollamaHost,
      reasoningLevel: reasoningLevel,
      contextWindow: contextWindow,
      temperature: temperature,
      visionHost: visionHost,
      enableAutocomplete: isAutocompleteEnabled,
      activeMode: activeMode,
      workspaceName,
      gitBranch,
      permissionPreset,
      allowOutsideWorkspace,
      skills: skillsLoader.listSkillNames ? skillsLoader.listSkillNames() : [],
      rulesCount: rulesLoader.loadRules ? rulesLoader.loadRules().length : 0,
      installedPlugins: extensionContext ? extensionContext.globalState.get('antigravity.installedPlugins', ['filesystem', 'chromium-vision', 'ollama-local']) : ['filesystem', 'chromium-vision', 'ollama-local'],
      pluginAuth: extensionContext ? extensionContext.globalState.get('antigravity.pluginAuth', {}) : {},
      pluginCatalog: pluginManager.PLUGIN_CATALOG,
      mcpTools: mcpClient.getRegisteredTools ? mcpClient.getRegisteredTools().map((t) => t.name) : [],
    });
  }
}

let settingsPanel = null;

function openAntigravitySettingsTab(context) {
  if (settingsPanel) {
    settingsPanel.reveal(vscode.ViewColumn.Active);
    return;
  }
  settingsPanel = vscode.window.createWebviewPanel(
    'antigravity.settingsTab',
    'Antigravity Settings',
    vscode.ViewColumn.Active,
    { enableScripts: true }
  );

  const renderSettingsHtml = () => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  body { margin: 0; font-family: var(--vscode-font-family, system-ui, sans-serif); background: var(--vscode-editor-background, #18181b); color: var(--vscode-editor-foreground, #e4e4e7); display: flex; height: 100vh; }
  .nav { width: 220px; border-right: 1px solid var(--vscode-panel-border, #27272a); padding: 24px 12px; display: flex; flex-direction: column; gap: 4px; }
  .nav-title { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: #71717a; padding: 0 10px 8px; }
  .nav-item { padding: 8px 12px; border-radius: 6px; cursor: pointer; font-size: 13px; color: #a1a1aa; }
  .nav-item.active, .nav-item:hover { background: rgba(255,255,255,0.07); color: #f4f4f5; }
  .main { flex: 1; padding: 36px 48px; overflow-y: auto; max-width: 760px; }
  h1 { font-size: 20px; font-weight: 600; margin: 0 0 6px; }
  .sub { font-size: 13px; color: #a1a1aa; margin-bottom: 28px; }
  .section-title { font-size: 14px; font-weight: 600; margin: 24px 0 6px; }
  .section-desc { font-size: 12px; color: #8b8b99; margin-bottom: 14px; }
  .card { background: rgba(255,255,255,0.03); border: 1px solid var(--vscode-panel-border, #27272a); border-radius: 8px; overflow: hidden; }
  .row { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px; border-bottom: 1px solid var(--vscode-panel-border, #27272a); gap: 16px; }
  .row:last-child { border-bottom: none; }
  .row-label { font-size: 13px; font-weight: 500; }
  .row-hint { font-size: 11.5px; color: #8b8b99; margin-top: 2px; }
  select, input[type="text"], input[type="number"] { background: var(--vscode-input-background, #222228); color: var(--vscode-input-foreground, #e4e4e7); border: 1px solid var(--vscode-input-border, #3f3f46); border-radius: 5px; padding: 6px 10px; font-size: 12.5px; min-width: 190px; }
  .save-bar { margin-top: 20px; display: flex; align-items: center; gap: 12px; }
  .btn-primary { background: #2563eb; color: #fff; border: none; border-radius: 6px; padding: 8px 16px; font-size: 12.5px; font-weight: 500; cursor: pointer; }
  .btn-primary:hover { background: #1d4ed8; }
  .status { font-size: 12px; color: #4ade80; }
</style>
</head>
<body>
  <div class="nav">
    <div class="nav-title">Settings</div>
    <div class="nav-item active" onclick="showTab('general', this)">General</div>
    <div class="nav-item" onclick="showTab('models', this)">Models</div>
    <div class="nav-item" onclick="showTab('network', this)">Network &amp; Browser</div>
  </div>
  <div class="main">
    <div id="tab-general">
      <h1>General</h1>
      <div class="sub">Configure agent execution, queued message delivery, and permissions.</div>
      <div class="section-title">Global Permissions</div>
      <div class="section-desc">Configure global allowed and denied resource permissions.</div>
      <div class="card">
        <div class="row">
          <div>
            <div class="row-label">Permission preset</div>
            <div class="row-hint">Controls whether terminal commands prompt for explicit approval.</div>
          </div>
          <select id="permissionPreset">
            <option value="ask" ${permissionPreset === 'ask' ? 'selected' : ''}>Ask Every Time (Recommended)</option>
            <option value="workspace" ${permissionPreset === 'workspace' ? 'selected' : ''}>Workspace Auto</option>
            <option value="turbo" ${permissionPreset === 'turbo' ? 'selected' : ''}>Turbo</option>
          </select>
        </div>
        <div class="row">
          <div>
            <div class="row-label">Outside-workspace file access</div>
            <div class="row-hint">Strictly contained to workspace root by default for security.</div>
          </div>
          <select id="allowOutsideWorkspace">
            <option value="false" ${!allowOutsideWorkspace ? 'selected' : ''}>Deny (Workspace Only)</option>
            <option value="true" ${allowOutsideWorkspace ? 'selected' : ''}>Prompt Before Access</option>
          </select>
        </div>
      </div>
    </div>

    <div id="tab-models" style="display:none;">
      <h1>Models</h1>
      <div class="sub">Configure local Ollama model, reasoning depth, and context window.</div>
      <div class="card">
        <div class="row">
          <div><div class="row-label">Active Model</div></div>
          <input type="text" id="model" value="${currentModel}" />
        </div>
        <div class="row">
          <div><div class="row-label">Reasoning Level</div></div>
          <select id="reasoningLevel">
            <option value="low" ${reasoningLevel === 'low' ? 'selected' : ''}>Low (Fast)</option>
            <option value="medium" ${reasoningLevel === 'medium' ? 'selected' : ''}>Medium (Balanced)</option>
            <option value="high" ${reasoningLevel === 'high' ? 'selected' : ''}>High (Deep)</option>
          </select>
        </div>
        <div class="row">
          <div><div class="row-label">Context Window</div></div>
          <input type="number" id="contextWindow" value="${contextWindow}" />
        </div>
        <div class="row">
          <div><div class="row-label">Temperature</div></div>
          <input type="number" step="0.1" id="temperature" value="${temperature}" />
        </div>
      </div>
    </div>

    <div id="tab-network" style="display:none;">
      <h1>Ollama Server Connection</h1>
      <div class="sub">Configure your local or private-network Ollama server URL, test connectivity, and select an installed model.</div>
      <div class="card">
        <div class="row">
          <div style="flex:1;">
            <div class="row-label">Ollama Server URL / IP Address</div>
            <div class="row-hint">e.g. http://127.0.0.1:11434, http://192.168.1.50:11434, http://my-ollama-server:11434</div>
          </div>
          <input type="text" id="ollamaHost" value="${ollamaHost}" />
        </div>
        <div id="nonLoopbackWarn" style="display:none; padding:10px 16px; background:rgba(245,158,11,0.12); color:#fcd34d; font-size:12px; border-bottom:1px solid #27272a;">
          Your prompts and relevant application data may be sent to the configured Ollama server. Only connect to a server you trust.
        </div>
        <div class="row">
          <div>
            <div class="row-label">Installed Model</div>
            <div class="row-hint">Populated dynamically from the configured Ollama server.</div>
          </div>
          <select id="modelSelect">
            <option value="${currentModel}">${currentModel || '-- Click Refresh Models --'}</option>
          </select>
        </div>
        <div id="modelMissingWarn" style="display:none; padding:8px 16px; color:#fca5a5; font-size:12px; border-bottom:1px solid #27272a;"></div>
        <div class="row">
          <div><div class="row-label">Connection Status</div></div>
          <span id="connStatus" style="font-size:12px; color:#a1a1aa;">Not connected</span>
        </div>
        <div class="row">
          <div><div class="row-label">Chromium Vision URL</div></div>
          <input type="text" id="visionHost" value="${visionHost}" />
        </div>
      </div>
      <div style="margin-top:12px; display:flex; gap:8px; flex-wrap:wrap;">
        <button class="btn-primary" style="background:#3f3f46;" onclick="testOllama()">Test Connection</button>
        <button class="btn-primary" style="background:#3f3f46;" onclick="refreshModels()">Refresh Models</button>
        <button class="btn-primary" style="background:#3f3f46;" onclick="resetDefaults()">Reset to Default</button>
      </div>
    </div>

    <div class="save-bar">
      <button class="btn-primary" onclick="save()">Save Settings</button>
      <span id="status" class="status"></span>
    </div>
  </div>
  <script>
    const vscode = acquireVsCodeApi();
    function showTab(name, el) {
      document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
      el.classList.add('active');
      ['general', 'models', 'network'].forEach(t => {
        document.getElementById('tab-' + t).style.display = t === name ? 'block' : 'none';
      });
    }
    let testSeq = 0;
    function testOllama() {
      const seq = ++testSeq;
      const host = document.getElementById('ollamaHost').value.trim();
      document.getElementById('connStatus').textContent = 'Testing connection...';
      document.getElementById('modelMissingWarn').style.display = 'none';
      document.getElementById('modelSelect').innerHTML = '<option value="">-- Refreshing models... --</option>';
      vscode.postMessage({ command: 'testOllamaHost', host, seq });
    }
    function refreshModels() {
      testOllama();
    }
    function resetDefaults() {
      testSeq++;
      vscode.postMessage({ command: 'resetOllamaDefaults' });
    }
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d) return;
      if (d.type === 'ollamaTestResult') {
        if (typeof d.seq === 'number' && d.seq !== testSeq) return;
        document.getElementById('connStatus').textContent = d.status + ' — ' + d.message;
        document.getElementById('nonLoopbackWarn').style.display = d.warning ? 'block' : 'none';
        if (!d.ok) {
          document.getElementById('modelSelect').innerHTML = '<option value="">-- Server unavailable --</option>';
          return;
        }
        if (d.ok && Array.isArray(d.models)) {
          const sel = document.getElementById('modelSelect');
          const prev = sel.value || document.getElementById('model').value.trim();
          sel.innerHTML = '';
          if (d.models.length === 0) {
            const opt = document.createElement('option');
            opt.value = '';
            opt.textContent = '-- No models installed --';
            sel.appendChild(opt);
            sel.value = '';
            if (prev) {
              document.getElementById('modelMissingWarn').textContent = 'Selected model "' + prev + '" is unavailable because no models are installed on this server.';
              document.getElementById('modelMissingWarn').style.display = 'block';
            }
          } else {
            const ph = document.createElement('option');
            ph.value = '';
            ph.textContent = '-- Select a model --';
            sel.appendChild(ph);
            d.models.forEach(m => {
              const opt = document.createElement('option');
              opt.value = m.name;
              opt.textContent = m.name;
              sel.appendChild(opt);
            });
            const exists = Boolean(prev && d.models.some(m => m.name === prev));
            if (exists) {
              sel.value = prev;
              document.getElementById('model').value = prev;
            } else {
              sel.value = '';
              if (prev) {
                document.getElementById('modelMissingWarn').textContent = 'Selected model "' + prev + '" is unavailable on this server. Please choose another model.';
                document.getElementById('modelMissingWarn').style.display = 'block';
              }
            }
          }
        }
      } else if (d.type === 'ollamaResetResult') {
        document.getElementById('ollamaHost').value = d.ollamaBaseUrl;
        document.getElementById('model').value = '';
        document.getElementById('modelSelect').innerHTML = '<option value="">-- Click Refresh Models --</option>';
        document.getElementById('nonLoopbackWarn').style.display = 'none';
        document.getElementById('modelMissingWarn').style.display = 'none';
        document.getElementById('connStatus').textContent = 'Reset to default (' + d.ollamaBaseUrl + ')';
      } else if (d.type === 'ollamaSaveError') {
        document.getElementById('connStatus').textContent = 'Invalid URL — ' + d.error;
        document.getElementById('status').textContent = '';
      } else if (d.type === 'ollamaSaveSuccess') {
        document.getElementById('ollamaHost').value = d.host;
        document.getElementById('nonLoopbackWarn').style.display = d.warning ? 'block' : 'none';
        document.getElementById('status').textContent = '✓ Saved';
        setTimeout(() => { document.getElementById('status').textContent = ''; }, 2500);
      }
    });
    function save() {
      const selEl = document.getElementById('modelSelect');
      const selModel = selEl ? selEl.value : '';
      const textModel = document.getElementById('model').value.trim();
      const chosenModel = selEl && selEl.options.length > 1 ? selModel : (selModel || textModel);
      document.getElementById('model').value = chosenModel;
      vscode.postMessage({
        command: 'saveAllSettings',
        settings: {
          permissionPreset: document.getElementById('permissionPreset').value,
          allowOutsideWorkspace: document.getElementById('allowOutsideWorkspace').value === 'true',
          model: chosenModel,
          reasoningLevel: document.getElementById('reasoningLevel').value,
          contextWindow: Number(document.getElementById('contextWindow').value) || 32768,
          temperature: Number(document.getElementById('temperature').value) || 0.2,
          host: document.getElementById('ollamaHost').value.trim() || 'http://127.0.0.1:11434',
          visionHost: document.getElementById('visionHost').value.trim() || 'http://localhost:5050'
        }
      });
    }
  </script>
</body>
</html>`;

  settingsPanel.webview.html = renderSettingsHtml();
  settingsPanel.webview.onDidReceiveMessage(async (msg) => {
    if (msg.command === 'testOllamaHost') {
      if (activeCascadeTestController) activeCascadeTestController.abort();
      activeCascadeTestController = new AbortController();
      const ctrl = activeCascadeTestController;
      try {
        const result = await ollamaConfig.testOllamaConnection(msg.host, {
          timeoutMs: 5000,
          signal: ctrl.signal,
        });
        settingsPanel.webview.postMessage({ type: 'ollamaTestResult', seq: msg.seq, ...result });
      } finally {
        if (activeCascadeTestController === ctrl) activeCascadeTestController = null;
      }
      return;
    }
    if (msg.command === 'resetOllamaDefaults') {
      const reset = ollamaConfig.resetOllamaConfig();
      ollamaHost = reset.ollamaBaseUrl;
      currentModel = reset.selectedModel || '';
      await context.globalState.update('antigravity.ollamaHost', ollamaHost);
      await context.globalState.update('antigravity.currentModel', currentModel);
      const cfg = vscode.workspace.getConfiguration('antigravity');
      await cfg.update('ollamaHost', ollamaHost, vscode.ConfigurationTarget.Global);
      await cfg.update('defaultModel', currentModel, vscode.ConfigurationTarget.Global);
      updateStatusBar();
      sendInitState();
      settingsPanel.webview.postMessage({ type: 'ollamaResetResult', ollamaBaseUrl: ollamaHost });
      return;
    }
    if (msg.command === 'saveAllSettings' && msg.settings) {
      const s = msg.settings;
      const check = ollamaConfig.validateAndNormalizeOllamaUrl(s.host || ollamaConfig.DEFAULT_OLLAMA_BASE_URL);
      if (!check.valid) {
        settingsPanel.webview.postMessage({ type: 'ollamaSaveError', error: check.error });
        vscode.window.showErrorMessage(check.error);
        return;
      }
      permissionPreset = s.permissionPreset || 'ask';
      allowOutsideWorkspace = !!s.allowOutsideWorkspace;
      currentModel = s.model !== undefined ? s.model : currentModel;
      reasoningLevel = s.reasoningLevel || reasoningLevel;
      contextWindow = s.contextWindow || contextWindow;
      temperature = s.temperature ?? temperature;
      ollamaHost = check.normalizedUrl;
      visionHost = s.visionHost || visionHost;

      ollamaConfig.saveOllamaConfig({
        ollamaBaseUrl: ollamaHost,
        selectedModel: currentModel,
      });

      await context.globalState.update('antigravity.permissionPreset', permissionPreset);
      await context.globalState.update('antigravity.allowOutsideWorkspace', allowOutsideWorkspace);
      await context.globalState.update('antigravity.currentModel', currentModel);
      await context.globalState.update('antigravity.reasoningLevel', reasoningLevel);
      await context.globalState.update('antigravity.contextWindow', contextWindow);
      await context.globalState.update('antigravity.temperature', temperature);
      await context.globalState.update('antigravity.ollamaHost', ollamaHost);
      await context.globalState.update('antigravity.visionHost', visionHost);

      const cfg = vscode.workspace.getConfiguration('antigravity');
      await cfg.update('ollamaHost', ollamaHost, vscode.ConfigurationTarget.Global);
      await cfg.update('defaultModel', currentModel, vscode.ConfigurationTarget.Global);
      await cfg.update('reasoningLevel', reasoningLevel, vscode.ConfigurationTarget.Global);
      await cfg.update('contextWindow', contextWindow, vscode.ConfigurationTarget.Global);
      await cfg.update('temperature', temperature, vscode.ConfigurationTarget.Global);
      await cfg.update('visionHost', visionHost, vscode.ConfigurationTarget.Global);

      updateStatusBar();
      sendInitState();
      settingsPanel.webview.postMessage({ type: 'ollamaSaveSuccess', host: ollamaHost, warning: check.warning });
      if (check.warning) {
        vscode.window.showWarningMessage(check.warning);
      }
      vscode.window.showInformationMessage(`Antigravity Settings saved & applied (Host: ${ollamaHost})`);
    }
  });

  settingsPanel.onDidDispose(() => {
    settingsPanel = null;
  });
}

function sendActiveContext() {
  if (!activeWebviewView) return;
  const editor = vscode.window.activeTextEditor;
  if (editor && editor.document) {
    const fileName = editor.document.fileName.split('/').pop().split('\\').pop();
    activeWebviewView.webview.postMessage({
      type: 'contextUpdate',
      file: fileName
    });
  } else {
    activeWebviewView.webview.postMessage({
      type: 'contextUpdate',
      file: null
    });
  }
}

async function applyCodeToActiveEditor(code) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showWarningMessage('No active editor open to apply code into!');
    return;
  }

  const selection = editor.selection;
  await editor.edit((editBuilder) => {
    if (!selection.isEmpty) {
      editBuilder.replace(selection, code);
    } else {
      editBuilder.insert(selection.active, code);
    }
  });
  vscode.window.showInformationMessage('Code applied to active editor!');
}

async function executeVisionInspection(targetUrl, followUpPrompt) {
  if (!activeWebviewView) return;

  activeWebviewView.webview.postMessage({
    type: 'visionStatus',
    status: 'inspecting',
    message: `Chromium Vision Subagent is navigating to ${targetUrl}...`
  });

  try {
    const cleanVisionHost = visionHost.replace(/\/+$/, '');
    const inspectUrl = `${cleanVisionHost}/browser/vision-inspect`;

    const res = await fetch(inspectUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: targetUrl,
        timeout_ms: 15000,
        capture_screenshot: true
      })
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Vision service HTTP ${res.status}: ${errText}`);
    }

    const data = await res.json();
    if (!data.success) {
      throw new Error(data.message || 'Vision inspection failed');
    }

    activeWebviewView.webview.postMessage({
      type: 'visionResult',
      url: data.url,
      title: data.title,
      screenshot_b64: data.screenshot_b64,
      dom: data.dom
    });

    const prompt = followUpPrompt || `Please analyze this webpage UI (${data.url} - "${data.title}"). Suggest visual enhancements, verify responsiveness, and note any UX issues found.`;
    const visualContext = `[Chromium Vision Subagent Inspection]:\nURL: ${data.url}\nTitle: ${data.title}\n` +
      `Headings: ${JSON.stringify(data.dom?.h1 || [])}\n` +
      `Buttons: ${JSON.stringify(data.dom?.buttons || [])}\n` +
      `Inputs: ${JSON.stringify(data.dom?.inputs || [])}\n` +
      `Body excerpt: "${data.dom?.bodyTextSample || ''}"\n\n` +
      `User Query:\n${prompt}`;

    await handleChatRequest(visualContext, data.screenshot_b64);

  } catch (err) {
    activeWebviewView.webview.postMessage({
      type: 'visionStatus',
      status: 'error',
      message: `Vision Subagent error: ${err.message}. Ensure Docker container is running on port 5050.`
    });
    vscode.window.showErrorMessage(`Vision Subagent error: ${err.message}`);
  }
}

async function handleChatRequest(userPrompt, attachedImageB64) {
  if (!activeWebviewView) return;

  const visionMatch = userPrompt.match(/^@(browser|vision)\s+([^\s]+)(.*)/i);
  if (visionMatch) {
    const targetUrl = visionMatch[2].trim();
    const promptRemainder = visionMatch[3].trim();
    await executeVisionInspection(targetUrl, promptRemainder || undefined);
    return;
  }

  activeWebviewView.webview.postMessage({
    type: 'startAssistant',
    model: currentModel
  });

  let contextPrompt = userPrompt;
  const editor = vscode.window.activeTextEditor;
  if (editor && editor.document) {
    const fileName = editor.document.fileName.split('/').pop().split('\\').pop();
    const selection = editor.selection;
    if (!selection.isEmpty) {
      const selectedText = editor.document.getText(selection);
      contextPrompt = `[Context from file: ${fileName} (selected lines)]:\n\`\`\`\n${selectedText}\n\`\`\`\n\n[User question]:\n${userPrompt}`;
    }
  }

  // Workspace Codebase Knowledge Search (skip for short greetings / conversational turns)
  const isGreetingOrShort = userPrompt.trim().length < 12 || /^(hi|hello|hey|ok|okay|thanks|thank you|bye)[!.\s]*$/i.test(userPrompt.trim());
  const codeMatches = isGreetingOrShort ? [] : codebaseIndexer.search(userPrompt, 3);
  if (codeMatches && codeMatches.length > 0) {
    const codebaseSummary = codeMatches
      .map((m) => `[File: ${m.relPath}] (Symbols: ${m.symbols.join(', ') || 'N/A'})\n\`\`\`${m.ext.replace('.', '')}\n${m.snippet}\n\`\`\``)
      .join('\n\n');
    contextPrompt = `[Workspace Codebase Knowledge]:\n${codebaseSummary}\n\n${contextPrompt}`;
  }

  let systemGuidance = '';
  let tokenBudget = 8192;
  let tempVal = temperature;

  if (reasoningLevel === 'low') {
    tokenBudget = 4096;
    tempVal = Math.min(tempVal, 0.2);
    systemGuidance = 'You are in FAST REASONING mode. Keep your thinking concise and directly focused on the immediate problem. Output working code with minimal chit-chat.';
  } else if (reasoningLevel === 'high') {
    tokenBudget = 32768;
    tempVal = Math.max(tempVal, 0.3);
    systemGuidance = 'You are in DEEP REASONING mode. Perform exhaustive, multi-step chain-of-thought analysis. Verify edge cases, architecture integrity, and edge cases thoroughly before writing the solution.';
  } else {
    tokenBudget = 16384;
    systemGuidance = 'You are in BALANCED REASONING mode. Methodically analyze key design requirements, check common edge cases, and output complete, clean code.';
  }

  // Inject Project Rules (GEMINI.md / AGENTS.md) & Skills Catalog
  const projectRules = rulesLoader.formatRulesForPrompt(1500);
  if (projectRules) {
    systemGuidance += `\n\n${projectRules}`;
  }
  const skillsCatalog = skillsLoader.formatCatalogForPrompt();
  if (skillsCatalog) {
    systemGuidance += `\n\n${skillsCatalog}`;
  }

  try {
    const cleanHost = ollamaHost.replace(/\/+$/, '');
    const url = new URL(`${cleanHost}/api/chat`);
    const isHttps = url.protocol === 'https:';
    const transport = isHttps ? https : http;

    const messages = [];
    if (systemGuidance) {
      messages.push({ role: 'system', content: systemGuidance });
    }
    messages.push(...chatHistory);

    const userMessageObj = { role: 'user', content: contextPrompt };
    if (attachedImageB64) {
      userMessageObj.images = [attachedImageB64];
    }
    messages.push(userMessageObj);
    chatHistory.push({ role: 'user', content: contextPrompt });
    if (chatHistory.length > 40) {
      chatHistory = chatHistory.slice(-40);
    }
    saveConversationTurn('user', userPrompt).catch(() => {});

    const payload = JSON.stringify({
      model: currentModel,
      messages: messages,
      stream: true,
      options: {
        num_ctx: contextWindow,
        num_predict: tokenBudget,
        temperature: tempVal
      }
    });

    cancelActiveCascadeGeneration();

    const resetInactivityTimer = (targetReq) => {
      if (activeCascadeStreamTimer) clearTimeout(activeCascadeStreamTimer);
      activeCascadeStreamTimer = setTimeout(() => {
        if (activeCascadeStreamReq === targetReq) {
          cancelActiveCascadeGeneration();
          if (activeWebviewView) {
            activeWebviewView.webview.postMessage({
              type: 'error',
              error: 'Ollama stream timed out due to inactivity.'
            });
          }
        }
      }, 60000);
    };

    const req = transport.request(
      {
        hostname: ollamaConfig.normalizeRequestHostname(url.hostname),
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
            resetInactivityTimer(req);
            errBody += c;
          });
          res.on('end', () => {
            if (activeCascadeStreamReq === req) cancelActiveCascadeGeneration();
            if (activeWebviewView) {
              activeWebviewView.webview.postMessage({
                type: 'error',
                error: `HTTP ${res.statusCode}: ${errBody}`
              });
            }
          });
          return;
        }

        let buffer = '';
        let fullAssistantReply = '';
        res.on('data', (chunk) => {
          resetInactivityTimer(req);
          buffer += chunk.toString('utf-8');
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            try {
              const parsed = JSON.parse(trimmed);
              const token = parsed.message?.content || '';
              if (token) {
                fullAssistantReply += token;
              }
              if (token && activeWebviewView) {
                activeWebviewView.webview.postMessage({
                  type: 'chunk',
                  text: token
                });
              }
            } catch (e) {}
          }
        });

        res.on('end', () => {
          if (activeCascadeStreamReq === req) {
            if (activeCascadeStreamTimer) clearTimeout(activeCascadeStreamTimer);
            activeCascadeStreamTimer = null;
            activeCascadeStreamReq = null;
          }
          if (fullAssistantReply) {
            chatHistory.push({ role: 'assistant', content: fullAssistantReply });
            if (chatHistory.length > 40) {
              chatHistory = chatHistory.slice(-40);
            }
            saveConversationTurn('assistant', fullAssistantReply).catch(() => {});
          }
          if (activeWebviewView) {
            activeWebviewView.webview.postMessage({ type: 'done' });
          }
        });
      }
    );

    activeCascadeStreamReq = req;
    resetInactivityTimer(req);

    req.on('error', (err) => {
      const wasActive = activeCascadeStreamReq === req;
      if (wasActive) {
        if (activeCascadeStreamTimer) clearTimeout(activeCascadeStreamTimer);
        activeCascadeStreamTimer = null;
        activeCascadeStreamReq = null;
      }
      if (wasActive && activeWebviewView) {
        activeWebviewView.webview.postMessage({
          type: 'error',
          error: `Connection error to ${cleanHost}: ${err.message}`
        });
      }
    });

    req.write(payload);
    req.end();
  } catch (err) {
    if (activeWebviewView) {
      activeWebviewView.webview.postMessage({
        type: 'error',
        error: err.message
      });
    }
  }
}

function getHtmlForWebview(webview, extensionUri) {
  const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'cascade.css'));
  const jsUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'cascade.js'));
  const iconUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'icon.svg'));

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Antigravity Cascade</title>
  <link rel="stylesheet" href="${cssUri}">
</head>
<body>
  <!-- Top Header Bar (Antigravity Style) -->
  <div class="cascade-header">
    <div class="header-top-row">
      <div class="brand">
        <button class="icon-btn" id="sidebarToggleBtn" onclick="toggleSidebarDrawer()" title="Toggle Conversations Sidebar">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><path d="M2 2h12a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v10h3.5V3H2zm4.5 0v10H14V3H6.5z"/></svg>
        </button>
        <button class="icon-btn" id="searchHistoryBtn" onclick="toggleHistoryDrawer()" title="Search Conversations">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85zm-5.242.656a5 5 0 1 1 0-10 5 5 0 0 1 0 10z"/></svg>
        </button>
        <span id="activeConvTitle" class="active-conv-title">New Conversation</span>
      </div>
      <div class="header-actions">
        <!-- Mode Switcher (Chat vs Agent vs Canvas) -->
        <div class="mode-pill-group" title="Switch between Chat, Agent, and Visual Canvas">
          <button class="mode-btn ${activeMode === 'chat' ? 'active' : ''}" onclick="setAssistantMode('chat')">Chat</button>
          <button class="mode-btn ${activeMode === 'agent' ? 'active' : ''}" onclick="setAssistantMode('agent')">Agent</button>
          <button class="mode-btn ${activeMode === 'canvas' ? 'active' : ''}" onclick="setAssistantMode('canvas')">Canvas</button>
        </div>

        <!-- Settings Tab Button -->
        <button class="icon-btn" onclick="openSettingsTab()" title="Antigravity Settings">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        </button>

        <!-- New Chat Button -->
        <button class="icon-btn" onclick="newChat()" title="New Conversation">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
        </button>
      </div>
    </div>

    <div class="header-controls-row">
      <!-- Model Switcher Dropdown -->
      <div class="model-dropdown-btn" id="modelSelectBtn" onclick="selectModel()" title="Switch LLM Model">
        <span class="model-dot">✨</span>
        <span id="modelName">${currentModel}</span>
        <span style="font-size:8px;opacity:0.7;">▼</span>
      </div>

      <!-- Reasoning Level Pill Selector -->
      <div class="reasoning-pill-group" title="Thinking / Reasoning Budget">
        <button class="pill-btn ${reasoningLevel === 'low' ? 'active' : ''}" onclick="setReasoning('low')">⚡ Low</button>
        <button class="pill-btn ${reasoningLevel === 'medium' ? 'active' : ''}" onclick="setReasoning('medium')">⚖ Med</button>
        <button class="pill-btn ${reasoningLevel === 'high' ? 'active' : ''}" onclick="setReasoning('high')">🧠 High</button>
      </div>
    </div>
  </div>

  <!-- Left Slide-Over Sidebar (Antigravity Conversations & Plugins) -->
  <div id="sidebar-backdrop" class="sidebar-backdrop" style="display:none;" onclick="if (event.target === this) toggleSidebarDrawer(false)">
    <div id="sidebar-drawer" class="sidebar-drawer">
      <div class="sidebar-top">
        <button class="icon-btn" onclick="toggleSidebarDrawer(false)" title="Close Sidebar">✕</button>
      </div>
      <div class="sidebar-nav-actions">
        <button class="sidebar-nav-btn" onclick="newChat(); toggleSidebarDrawer(false);">
          <span>+</span><span>New Conversation</span>
        </button>
        <button class="sidebar-nav-btn" onclick="openPluginsView(); toggleSidebarDrawer(false);">
          <span>🧩</span><span>Plugins</span>
        </button>
      </div>
      <div class="sidebar-section-header">
        <span>Conversations</span>
        <button class="icon-btn" onclick="toggleHistoryDrawer(); toggleSidebarDrawer(false);" title="Search Conversations">🔍</button>
      </div>
      <div id="sidebar-conversations-list" class="sidebar-conversations-list"></div>
      <div class="sidebar-bottom">
        <button class="sidebar-nav-btn" onclick="openSettingsTab(); toggleSidebarDrawer(false);">
          <span>⚙️</span><span>Settings</span>
        </button>
      </div>
    </div>
  </div>

  <!-- Customizations / Plugins Overlay View -->
  <div id="plugins-view" class="plugins-view" style="display:none;">
    <div class="plugins-header">
      <span>Customizations</span>
      <div class="plugins-tabs">
        <button class="plugins-tab-btn active" id="pluginsTabMarketplace" onclick="switchPluginsTab('marketplace')">Marketplace</button>
        <button class="plugins-tab-btn" id="pluginsTabInstalled" onclick="switchPluginsTab('installed')">Installed</button>
        <button class="icon-btn" onclick="closePluginsView()">✕</button>
      </div>
    </div>
    <div class="plugins-search-wrap">
      <input type="text" id="plugins-search" placeholder="Search customizations..." oninput="renderPluginsList(this.value)" />
    </div>
    <div id="plugins-list" class="plugins-list"></div>
  </div>

  <!-- Settings Drawer / Modal -->
  <!-- Antigravity Conversations Quick-Switcher Modal -->
  <div id="history-drawer" class="history-modal-backdrop" style="display:none;" onclick="if (event.target === this) toggleHistoryDrawer(false)">
    <div class="history-modal">
      <div class="history-search-header">
        <span class="history-search-icon">🔍</span>
        <input type="text" id="history-search" placeholder="Search conversations by title, workspace, or content..." oninput="filterConversations(this.value)" onkeydown="handleHistoryKeydown(event)" />
        <button class="history-new-btn" onclick="newChat(); toggleHistoryDrawer(false);">+ New Chat</button>
        <button class="icon-btn" onclick="toggleHistoryDrawer(false)" title="Close (Esc)">✕</button>
      </div>
      <div id="history-list" class="history-list"></div>
      <div class="history-footer">
        <span>↑↓ Navigate</span>
        <span>↵ Open</span>
        <span>Esc Close</span>
      </div>
    </div>
  </div>

  <div class="settings-drawer" id="settingsDrawer" style="display:none;">
    <div class="drawer-header">
      <div class="drawer-title">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        <span>Antigravity AI Settings</span>
      </div>
      <button class="close-btn" onclick="toggleSettingsDrawer()">✕</button>
    </div>
    <div class="drawer-body">
      <!-- Antigravity Tab Autocomplete Toggle -->
      <div class="setting-group">
        <label class="setting-label">Antigravity Tab (Ghost Autocomplete)</label>
        <div class="setting-desc">Real-time inline code suggestions as you type (press Tab to accept)</div>
        <select id="cfgEnableAutocomplete" class="setting-select">
          <option value="true" ${isAutocompleteEnabled ? 'selected' : ''}>⚡ Enabled (Ghost Text on Keystroke)</option>
          <option value="false" ${!isAutocompleteEnabled ? 'selected' : ''}>✕ Disabled</option>
        </select>
      </div>

      <!-- Reasoning Level -->
      <div class="setting-group">
        <label class="setting-label">Reasoning Effort (Thinking Tokens)</label>
        <div class="setting-desc">Controls internal thought budget for reasoning models (DeepSeek-R1, Qwen2.5)</div>
        <select id="cfgReasoningLevel" class="setting-select">
          <option value="low">⚡ Low (~2K tokens - Fast, brief reasoning)</option>
          <option value="medium" selected>⚖ Medium (~8K tokens - Balanced reasoning)</option>
          <option value="high">🧠 High (~32K tokens - Deep architecture reasoning)</option>
        </select>
      </div>

      <!-- Context Window -->
      <div class="setting-group">
        <label class="setting-label">Context Window (Tokens)</label>
        <div class="setting-desc">Maximum active context buffer provided to Ollama</div>
        <select id="cfgContextWindow" class="setting-select">
          <option value="8192">8,192 (8K tokens - Fast)</option>
          <option value="16384">16,384 (16K tokens)</option>
          <option value="32768" selected>32,768 (32K tokens - Recommended)</option>
          <option value="65536">65,536 (64K tokens)</option>
          <option value="131072">131,072 (128K tokens - Maximum)</option>
        </select>
      </div>

      <!-- Temperature -->
      <div class="setting-group">
        <div style="display:flex; justify-content:space-between;">
          <label class="setting-label">Temperature</label>
          <span id="tempValLabel" style="font-size:11px;color:#60a5fa;font-weight:600;">0.2</span>
        </div>
        <div class="setting-desc">Lower = more deterministic & accurate code; Higher = more creative</div>
        <input type="range" id="cfgTemperature" min="0.0" max="1.0" step="0.05" value="0.2" class="setting-slider" oninput="document.getElementById('tempValLabel').textContent=this.value" />
      </div>

      <!-- Ollama Host -->
      <div class="setting-group">
        <label class="setting-label">Ollama Server Endpoint</label>
        <div class="setting-desc">Local or remote Ollama GPU instance</div>
        <input type="text" id="cfgOllamaHost" class="setting-input" value="${ollamaHost}" />
      </div>

      <!-- Vision Subagent Host -->
      <div class="setting-group">
        <label class="setting-label">Chromium Vision Subagent Endpoint</label>
        <div class="setting-desc">FastAPI + Playwright Chromium Microservice (Docker port 5050)</div>
        <input type="text" id="cfgVisionHost" class="setting-input" value="${visionHost}" />
      </div>

      <!-- Dynamic MCP Tools & Skills Status -->
      <div class="setting-group">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <label class="setting-label">Dynamic MCP & Skills Status</label>
          <button class="canvas-btn-sm" style="padding:1px 6px; font-size:9.5px;" onclick="reloadMcpServers()">🔄 Reload</button>
        </div>
        <div class="setting-desc">Stdio JSON-RPC servers loaded from mcp_config.json</div>
        <div class="mcp-status-box" id="mcpSettingsBox">
          <div class="mcp-item"><span class="mcp-dot active"></span> <strong>Filesystem & Terminal:</strong> Built-in</div>
          <div class="mcp-item"><span class="mcp-dot active"></span> <strong>Chromium Vision:</strong> Port 5050 (Docker)</div>
          <div class="mcp-item"><span class="mcp-dot active"></span> <strong>Project Rules:</strong> <span id="mcpRulesCount">0</span> rules loaded</div>
          <div class="mcp-item"><span class="mcp-dot active"></span> <strong>Skills Runbooks:</strong> <span id="mcpSkillsCount">0</span> skills active</div>
          <div class="mcp-item"><span class="mcp-dot" id="mcpServerDot"></span> <strong>External MCP:</strong> <span id="mcpSummaryLabel">0 tools connected</span></div>
        </div>
      </div>

      <button class="save-settings-btn" onclick="saveSettingsForm()">💾 Save & Apply Settings</button>
    </div>
  </div>

  <!-- Visual Canvas & Interactive Artifacts Panel -->
  <div class="canvas-container" id="canvasContainer" style="display:none;">
    <div class="canvas-nav">
      <div class="canvas-title">
        <span>🎨 Visual Canvas & Artifacts</span>
      </div>
      <div class="canvas-tab-pills">
        <button class="canvas-tab-btn active" id="tabBtnLive" onclick="switchCanvasTab('live')">🌐 Live Runner</button>
        <button class="canvas-tab-btn" id="tabBtnDiagram" onclick="switchCanvasTab('diagram')">📊 Architecture</button>
        <button class="canvas-tab-btn" id="tabBtnIndex" onclick="switchCanvasTab('index')">📁 Codebase (<span id="canvasIndexCount">0</span>)</button>
        <button class="canvas-tab-btn" id="tabBtnMcp" onclick="switchCanvasTab('mcp')">🔌 MCP & Skills (<span id="canvasMcpCount">0</span>)</button>
      </div>
    </div>

    <!-- Sub-view 1: Live Web Runner -->
    <div class="canvas-view" id="canvasViewLive">
      <div class="canvas-toolbar">
        <span class="canvas-status-badge">⚡ Sandboxed HTML/JS Runner</span>
        <button class="canvas-btn-sm" onclick="refreshCanvasRunner()">🔄 Refresh</button>
      </div>
      <div id="canvasEmptyPrompt" class="canvas-empty-state">
        <div class="canvas-empty-icon">🎨</div>
        <div class="canvas-empty-title">Interactive Canvas Ready</div>
        <p>Preview live interactive HTML/JS apps or UI components directly inside your IDE.</p>
        <p style="margin-top:6px;font-size:11px;color:var(--text-dim);">When code is generated in Chat, click <strong>🎨 Canvas</strong> on the code block to preview it live here!</p>
      </div>
      <iframe id="canvasRunnerFrame" class="canvas-frame" sandbox="allow-scripts allow-modals" style="display:none;"></iframe>
    </div>

    <!-- Sub-view 2: Architecture Diagram Visualizer -->
    <div class="canvas-view" id="canvasViewDiagram" style="display:none;">
      <div class="canvas-toolbar">
        <span class="canvas-status-badge">📐 Architecture Visualizer</span>
      </div>
      <div class="diagram-canvas-box" id="diagramCanvasBox">
        <div class="arch-card-flow">
          <div class="arch-step main-step">
            <div class="arch-badge">IDE CORE</div>
            <strong>Ollama Antigravity IDE</strong>
            <div class="arch-detail">VS Code Shell + Cascade AI Assistant</div>
          </div>
          <div class="arch-connector">⬇️</div>
          <div class="arch-grid">
            <div class="arch-step">
              <div class="arch-badge model-badge">OLLAMA ENGINE</div>
              <strong>DeepSeek-R1 / Qwen2.5</strong>
              <div class="arch-detail">Local GPU / CPU Inference</div>
            </div>
            <div class="arch-step">
              <div class="arch-badge docker-badge">MICROSERVICE</div>
              <strong>Chromium Vision Agent</strong>
              <div class="arch-detail">Playwright Port 5050</div>
            </div>
            <div class="arch-step">
              <div class="arch-badge index-badge">WORKSPACE</div>
              <strong>Symbol Indexer</strong>
              <div class="arch-detail">Whole-Codebase Search</div>
            </div>
            <div class="arch-step">
              <div class="arch-badge diff-badge">DIFF ENGINE</div>
              <strong>Visual Diff Review</strong>
              <div class="arch-detail">Accept / Discard Changes</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Sub-view 3: Codebase Index Tree -->
    <div class="canvas-view" id="canvasViewIndex" style="display:none;">
      <div class="canvas-toolbar">
        <span class="canvas-status-badge">📁 Whole-Codebase Index</span>
        <button class="canvas-btn-sm" onclick="triggerReindex()">⚡ Reindex Codebase</button>
      </div>
      <div class="index-items-container" id="indexItemsContainer">
        <div style="padding:15px;color:var(--text-muted);font-size:12px;text-align:center;">
          Scanning repository symbols...
        </div>
      </div>
    </div>

    <!-- Sub-view 4: Dynamic MCP & Skills Explorer -->
    <div class="canvas-view" id="canvasViewMcp" style="display:none;">
      <div class="canvas-toolbar">
        <span class="canvas-status-badge">🔌 Active MCP Servers & Skills Catalog</span>
        <button class="canvas-btn-sm" onclick="reloadMcpServers()">🔄 Reload</button>
      </div>
      <div class="index-items-container" id="mcpCanvasContainer">
        <div style="padding:15px;color:var(--text-muted);font-size:12px;text-align:center;">
          Connecting to configured MCP servers...
        </div>
      </div>
    </div>
  </div>

  <!-- Chat Scroll Area -->
  <div class="chat-container" id="chatContainer">
    <div class="ag-welcome-screen" id="welcomeScreen">
      <img src="${iconUri}" class="ag-welcome-logo" alt="Antigravity" />
      <h2 class="ag-welcome-title">Hey Developer, what should we build today?</h2>
    </div>
  </div>

  <!-- Footer / Input -->
  <div class="cascade-footer">
    <div class="context-indicator" id="contextBadge" style="display:none;">
      <span class="context-badge-icon">📄</span>
      <span>Active: <strong class="context-file"></strong></span>
    </div>

    <!-- Vision preview thumbnail if captured -->
    <div class="vision-preview-bar" id="visionPreviewBar" style="display:none;">
      <img id="visionThumb" class="vision-thumb" alt="screenshot" />
      <div class="vision-thumb-info">
        <span class="vision-thumb-title" id="visionThumbTitle">Webpage Title</span>
        <span class="vision-thumb-url" id="visionThumbUrl">http://...</span>
      </div>
      <button class="vision-remove-btn" onclick="clearVisionPreview()">✕</button>
    </div>

    <div class="input-box-wrapper">
      <div class="composer-meta-chips">
        <span class="composer-chip" title="Active Workspace">📁 <span id="wsNameChip">Workspace</span></span>
        <span class="composer-chip" title="Current Git Branch">⎇ <span id="gitBranchChip">main</span></span>
      </div>
      <textarea id="chatInput" class="chat-input" rows="1" placeholder="Ask anything, @ to mention, / for actions"></textarea>
      <div class="input-toolbar">
        <button class="icon-btn" onclick="promptVision()" title="Inspect Webpage / Attach">+</button>
        <span class="input-hints">Enter to send, Shift+Enter for newline</span>
        <button id="sendBtn" class="send-btn">
          <span>→</span>
        </button>
      </div>
    </div>
  </div>

  <script src="${jsUri}"></script>
</body>
</html>`;
}

function deactivate() {
  mcpClient.shutdown();
}

module.exports = { activate, deactivate };
