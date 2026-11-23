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
const { RulesLoader } = require('./rulesLoader');
const { SkillsLoader } = require('./skillsLoader');

const codebaseIndexer = new CodebaseIndexer();
const mcpClient = new McpClient();
const rulesLoader = new RulesLoader();
const skillsLoader = new SkillsLoader();

let currentModel = 'deepseek-r1:14b';
let ollamaHost = 'http://192.168.1.34:11434';
let reasoningLevel = 'medium'; // 'low' | 'medium' | 'high'
let contextWindow = 32768;
let temperature = 0.2;
let visionHost = 'http://localhost:5050';
let isAutocompleteEnabled = true;
let activeMode = 'chat'; // 'chat' | 'agent' | 'canvas'

let activeWebviewView = null;
let statusBarItem = null;

function activate(context) {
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

  // Load settings from config or globalState
  const config = vscode.workspace.getConfiguration('antigravity');
  ollamaHost = context.globalState.get('antigravity.ollamaHost') || config.get('ollamaHost') || 'http://192.168.1.34:11434';
  currentModel = context.globalState.get('antigravity.currentModel') || config.get('defaultModel') || 'deepseek-r1:14b';
  reasoningLevel = context.globalState.get('antigravity.reasoningLevel') || config.get('reasoningLevel') || 'medium';
  contextWindow = context.globalState.get('antigravity.contextWindow') || config.get('contextWindow') || 32768;
  temperature = context.globalState.get('antigravity.temperature') || config.get('temperature') || 0.2;
  visionHost = context.globalState.get('antigravity.visionHost') || config.get('visionHost') || 'http://localhost:5050';
  isAutocompleteEnabled = context.globalState.get('antigravity.enableAutocomplete', true);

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

          case 'openSettings':
            if (activeWebviewView) {
              activeWebviewView.webview.postMessage({ type: 'toggleSettingsDrawer' });
            }
            break;

          case 'visionInspect':
            await executeVisionInspection(msg.url, msg.prompt);
            break;

          case 'newChat':
            await vscode.commands.executeCommand('antigravity.newChat');
            break;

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
      placeHolder: 'http://192.168.1.34:11434 or http://localhost:11434'
    });

    if (input && input.trim()) {
      ollamaHost = input.trim();
      await context.globalState.update('antigravity.ollamaHost', ollamaHost);
      sendInitState();
      vscode.window.showInformationMessage(`Ollama server updated to ${ollamaHost}`);
    }
  });
  context.subscriptions.push(setHostCmd);

  // Command: New Chat
  const newChatCmd = vscode.commands.registerCommand('antigravity.newChat', () => {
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
      if (toolName === 'execute_terminal' || toolName === 'run_command') {
        const cmd = args.command || args.CommandLine || args.cmd;
        if (!cmd) return resolve('Error: command required');
        exec(cmd, { cwd: workspaceRoot, timeout: 30000, maxBuffer: 1024 * 1024 * 4 }, (error, stdout, stderr) => {
          if (error) {
            return resolve(`Exit Code ${error.code}:\n${stderr || error.message}`);
          }
          resolve(stdout || stderr || 'Command succeeded with zero output.');
        });
      } else if (toolName === 'read_file' || toolName === 'view_file') {
        const targetPath = path.resolve(workspaceRoot, args.path || args.AbsolutePath || args.file || '');
        if (!fs.existsSync(targetPath)) return resolve(`Error: File ${args.path || args.AbsolutePath || args.file} does not exist`);
        const content = fs.readFileSync(targetPath, 'utf8');
        resolve(content.substring(0, 10000));
      } else if (toolName === 'write_file' || toolName === 'write_to_file') {
        const targetPath = path.resolve(workspaceRoot, args.path || args.TargetFile || args.file || '');
        const fileContent = args.content !== undefined ? args.content : (args.CodeContent !== undefined ? args.CodeContent : '');
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, fileContent, 'utf8');
        resolve(`Successfully wrote ${Buffer.byteLength(fileContent)} bytes to ${args.path || args.TargetFile || args.file}`);
      } else if (toolName === 'replace_file_content') {
        const targetPath = path.resolve(workspaceRoot, args.path || args.TargetFile || args.file || '');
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
        const targetDir = path.resolve(workspaceRoot, args.path || args.DirectoryPath || '.');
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

function sendInitState() {
  if (activeWebviewView) {
    activeWebviewView.webview.postMessage({
      type: 'initState',
      model: currentModel,
      host: ollamaHost,
      reasoningLevel: reasoningLevel,
      contextWindow: contextWindow,
      temperature: temperature,
      visionHost: visionHost,
      enableAutocomplete: isAutocompleteEnabled,
      activeMode: activeMode
    });
  }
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

  // Workspace Codebase Knowledge Search
  const codeMatches = codebaseIndexer.search(userPrompt, 3);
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

    const userMessageObj = { role: 'user', content: contextPrompt };
    if (attachedImageB64) {
      userMessageObj.images = [attachedImageB64];
    }
    messages.push(userMessageObj);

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

    const req = transport.request(
      {
        hostname: url.hostname,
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
          res.on('data', (c) => (errBody += c));
          res.on('end', () => {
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
        res.on('data', (chunk) => {
          buffer += chunk.toString('utf-8');
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            try {
              const parsed = JSON.parse(trimmed);
              const token = parsed.message?.content || '';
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
          if (activeWebviewView) {
            activeWebviewView.webview.postMessage({ type: 'done' });
          }
        });
      }
    );

    req.on('error', (err) => {
      if (activeWebviewView) {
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
  <!-- Header Bar (Responsive Two-Tier) -->
  <div class="cascade-header">
    <div class="header-top-row">
      <div class="brand">
        <img src="${iconUri}" class="brand-icon" alt="icon" />
        <span>Antigravity Cascade</span>
      </div>
      <div class="header-actions">
        <!-- Mode Switcher (Chat vs Agent vs Canvas) -->
        <div class="mode-pill-group" title="Switch between Chat, Agent, and Visual Canvas">
          <button class="mode-btn ${activeMode === 'chat' ? 'active' : ''}" onclick="setAssistantMode('chat')">💬 Chat</button>
          <button class="mode-btn ${activeMode === 'agent' ? 'active' : ''}" onclick="setAssistantMode('agent')">🤖 Agent</button>
          <button class="mode-btn ${activeMode === 'canvas' ? 'active' : ''}" onclick="setAssistantMode('canvas')">🎨 Canvas</button>
        </div>

        <!-- Vision Action Button -->
        <button class="icon-btn" onclick="promptVision()" title="Chromium Vision Inspect Webpage">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
        </button>

        <!-- Settings Drawer Button -->
        <button class="icon-btn" onclick="toggleSettingsDrawer()" title="Antigravity Settings">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        </button>

        <!-- New Chat Button -->
        <button class="icon-btn" onclick="newChat()" title="New Chat Session">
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

  <!-- Settings Drawer / Modal -->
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
    <div class="message-row assistant-row">
      <div class="assistant-bubble markdown-body">
        <div class="msg-header">
          <span class="msg-model-tag">✨ Antigravity Cascade</span>
        </div>
        <p>Welcome to <strong>Antigravity Cascade</strong>! Powered by local Ollama & Chromium Vision Subagent.</p>
        <div class="welcome-feature-grid">
          <div class="feature-card">
            <div class="feature-title">⌨️ Antigravity Tab</div>
            <div class="feature-desc">Ghost-text autocomplete as you type code in the editor. Press <strong>Tab</strong> to accept.</div>
          </div>
          <div class="feature-card">
            <div class="feature-title">⚡ Inline Edit (Ctrl+I)</div>
            <div class="feature-desc">Highlight any code in your editor, press <strong>Ctrl+I</strong> to refactor or edit inline.</div>
          </div>
          <div class="feature-card">
            <div class="feature-title">🤖 Agent Auto-Pilot</div>
            <div class="feature-desc">Toggle <strong>Agent</strong> mode to execute terminal commands and multi-step file tasks.</div>
          </div>
          <div class="feature-card">
            <div class="feature-title">🌐 Chromium Vision</div>
            <div class="feature-desc">Unlimited local Chromium inspects. Type <code>@browser http://localhost:3000</code>.</div>
          </div>
        </div>
      </div>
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
      <textarea id="chatInput" class="chat-input" rows="1" placeholder="Ask anything, @browser <url>, or switch to Agent mode..."></textarea>
      <div class="input-toolbar">
        <span class="input-hints">Enter to send, Shift+Enter for newline</span>
        <button id="sendBtn" class="send-btn">
          <span>Send</span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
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
