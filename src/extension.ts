import * as vscode from 'vscode';
import { OllamaClient } from './ollamaClient';
import { AntigravityAgent } from './agent';
import { AntigravityDiffContentProvider, DiffManager } from './diffManager';
import { resolveAuthoritativeOllamaConfig } from './config/ollamaConfig';

export function activate(context: vscode.ExtensionContext) {
  // Load configuration (shared ~/.antigravity/ollama-config.json is authoritative)
  const config = vscode.workspace.getConfiguration('antigravity');
  const legacyHost = config.inspect<string>('ollamaHost')?.globalValue;
  const legacyModel = config.inspect<string>('model')?.globalValue;
  const resolved = resolveAuthoritativeOllamaConfig(legacyHost, legacyModel);
  const ollamaHost = resolved.ollamaBaseUrl;
  const modelName = resolved.selectedModel || '';
  const contextWindow = config.get<number>('contextWindow', 32768);

  const ollama = new OllamaClient(ollamaHost, modelName, contextWindow);
  const agent = new AntigravityAgent(ollama);

  // Register Virtual Diff Provider
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider('antigravity-diff', new AntigravityDiffContentProvider())
  );

  // Register Webview View Provider for Sidebar
  const chatProvider = new AntigravityChatViewProvider(context.extensionUri, agent, ollama);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('antigravity.chatView', chatProvider, {
      webviewOptions: { retainContextWhenHidden: true }
    })
  );

  // Command: Open Chat
  context.subscriptions.push(
    vscode.commands.registerCommand('antigravity.openChat', async () => {
      await vscode.commands.executeCommand('antigravity.chatView.focus');
    })
  );

  // Command: New Session
  context.subscriptions.push(
    vscode.commands.registerCommand('antigravity.newSession', () => {
      agent.clearSession();
      chatProvider.resetSession();
      vscode.window.showInformationMessage('Antigravity session cleared.');
    })
  );

  // Command: Inline Edit (Ctrl+I)
  context.subscriptions.push(
    vscode.commands.registerCommand('antigravity.inlineEdit', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage('Please open a file to use Antigravity Inline Edit.');
        return;
      }

      const selection = editor.selection;
      const selectedText = editor.document.getText(selection);

      const instruction = await vscode.window.showInputBox({
        prompt: 'Antigravity Inline Edit: What changes would you like to make?',
        placeHolder: 'e.g. Refactor this function to be async, add docstrings, optimize loop...'
      });

      if (!instruction) return;

      vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'Antigravity is editing code...',
          cancellable: true
        },
        async (_progress, token) => {
          try {
            const prompt = `You are performing an inline code edit.
Instruction: ${instruction}
Target Code:
\`\`\`
${selectedText || editor.document.getText()}
\`\`\`
Return ONLY the modified code without explanations, markdown backticks, or preamble.`;

            let modifiedCode = '';
            await ollama.streamChat(
              [{ role: 'user', content: prompt }],
              {
                onContent: (chunk) => {
                  modifiedCode += chunk;
                }
              }
            );

            // Clean any backticks if returned
            modifiedCode = modifiedCode.replace(/^```[a-zA-Z]*\n?/, '').replace(/\n?```$/, '');

            if (selectedText) {
              await editor.edit((editBuilder) => {
                editBuilder.replace(selection, modifiedCode.trim());
              });
            } else {
              // Full file diff preview
              await DiffManager.showDiff(editor.document.uri, modifiedCode, 'Antigravity Proposed Changes');
            }
          } catch (err: any) {
            vscode.window.showErrorMessage(`Inline Edit failed: ${err.message || String(err)}`);
          }
        }
      );
    })
  );

  // Listen to configuration changes
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('antigravity')) {
        const updatedConfig = vscode.workspace.getConfiguration('antigravity');
        const resolvedUpdated = resolveAuthoritativeOllamaConfig(
          updatedConfig.inspect<string>('ollamaHost')?.globalValue,
          updatedConfig.inspect<string>('model')?.globalValue
        );
        const newCtx = updatedConfig.get<number>('contextWindow', 32768);
        ollama.updateConfig(resolvedUpdated.ollamaBaseUrl, resolvedUpdated.selectedModel || '', newCtx);
      }
    })
  );
}

export function deactivate() {}

class AntigravityChatViewProvider implements vscode.WebviewViewProvider {
  private _view?: vscode.WebviewView;
  private pendingApprovals = new Map<string, (approved: boolean) => void>();

  constructor(
    private readonly _extensionUri: vscode.Uri,
    private readonly agent: AntigravityAgent,
    private readonly ollama: OllamaClient
  ) {}

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this._view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this._extensionUri]
    };

    webviewView.webview.html = this.getHtmlForWebview(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(async (data) => {
      switch (data.type) {
        case 'send_prompt': {
          await this.handleUserPrompt(data.prompt);
          break;
        }
        case 'cancel_task': {
          this.agent.cancelCurrentTask();
          break;
        }
        case 'new_session': {
          this.agent.clearSession();
          break;
        }
        case 'tool_approval_response': {
          const resolver = this.pendingApprovals.get(data.toolCallId);
          if (resolver) {
            resolver(data.approved);
            this.pendingApprovals.delete(data.toolCallId);
          }
          break;
        }
      }
    });
  }

  public resetSession() {
    this._view?.webview.postMessage({ type: 'status_change', status: 'idle' });
  }

  private async handleUserPrompt(prompt: string) {
    const config = vscode.workspace.getConfiguration('antigravity');
    const autoApproveReadOnly = config.get<boolean>('autoApproveReadOnly', true);
    const autoApproveWrite = config.get<boolean>('autoApproveWrite', false);
    const autoApproveTerminal = config.get<boolean>('autoApproveTerminal', false);

    await this.agent.runTask(prompt, {
      onThoughtDelta: (delta) => {
        this._view?.webview.postMessage({ type: 'thought_delta', delta });
      },
      onContentDelta: (delta) => {
        this._view?.webview.postMessage({ type: 'content_delta', delta });
      },
      onToolRequested: async (toolCallId, tool, params) => {
        // Check auto-approve policies
        const isReadOnly = ['read_file', 'list_directory', 'grep_search'].includes(tool);
        const isWrite = ['write_file', 'replace_file_content'].includes(tool);
        const isTerminal = tool === 'run_command';

        if (isReadOnly && autoApproveReadOnly) return true;
        if (isWrite && autoApproveWrite) return true;
        if (isTerminal && autoApproveTerminal) return true;

        // Otherwise post message to webview and await user clicking Approve/Reject
        this._view?.webview.postMessage({
          type: 'tool_requested',
          toolCallId,
          tool,
          params
        });

        return new Promise<boolean>((resolve) => {
          this.pendingApprovals.set(toolCallId, resolve);
        });
      },
      onToolExecuted: (toolCallId, tool, result) => {
        this._view?.webview.postMessage({
          type: 'tool_executed',
          toolCallId,
          tool,
          result
        });
      },
      onStatusChange: (status, message) => {
        this._view?.webview.postMessage({
          type: 'status_change',
          status,
          message
        });
      }
    });
  }

  private getHtmlForWebview(webview: vscode.Webview): string {
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'style.css'));
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'main.js'));

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${styleUri}">
  <title>Antigravity Local</title>
</head>
<body>
  <div class="header-bar">
    <div class="model-badge">
      <span class="dot"></span>
      <span>${this.ollama.getModel()}</span>
    </div>
    <div class="header-actions">
      <button id="new-session-btn" title="New Session">↻ Clear</button>
    </div>
  </div>

  <div id="chat-container">
    <div class="message assistant">
      <div class="message-label">Antigravity</div>
      <div class="message-text">Hello! I am Antigravity running on your local <strong>deepseek-r1:14b</strong> model. I can inspect your code, edit files, and execute terminal commands. How can I assist you today?</div>
    </div>
  </div>

  <div id="status-indicator"></div>

  <div class="input-area">
    <div class="input-box-wrapper">
      <textarea id="user-input" placeholder="Ask Antigravity to build, edit, or refactor code..."></textarea>
    </div>
    <div class="action-buttons">
      <button class="stop-btn" id="stop-btn" style="display: none;">■ Stop</button>
      <button class="primary-btn" id="send-btn">Send ➔</button>
    </div>
  </div>

  <script src="${scriptUri}"></script>
</body>
</html>`;
  }
}
