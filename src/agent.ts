import * as vscode from 'vscode';
import { OllamaClient, ChatMessage } from './ollamaClient';
import { ToolExecutor, AGENT_TOOLS } from './tools';
import { DiffManager } from './diffManager';

export interface AgentCallbacks {
  onThoughtDelta: (delta: string) => void;
  onContentDelta: (delta: string) => void;
  onToolRequested: (toolCallId: string, tool: string, params: any) => Promise<boolean>;
  onToolExecuted: (toolCallId: string, tool: string, result: string) => void;
  onStatusChange: (status: 'thinking' | 'generating' | 'tool_executing' | 'idle' | 'error', message?: string) => void;
}

export class AntigravityAgent {
  private ollama: OllamaClient;
  private tools: ToolExecutor;
  private conversationHistory: ChatMessage[] = [];
  private abortController: AbortController | null = null;
  private maxIterations = 15;

  constructor(ollama: OllamaClient) {
    this.ollama = ollama;
    this.tools = new ToolExecutor();
  }

  public clearSession(): void {
    this.conversationHistory = [];
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  public cancelCurrentTask(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  private buildSystemPrompt(): string {
    const toolsJson = JSON.stringify(AGENT_TOOLS, null, 2);
    const workspaceRoot = this.tools.getWorkspaceRoot();

    return `You are Antigravity, an expert autonomous AI pair programmer running inside VS Code.
Workspace Root: "${workspaceRoot}"

You have full authority to inspect the codebase, edit files, and execute terminal commands to achieve the user's goal.

### AVAILABLE TOOLS:
${toolsJson}

### HOW TO CALL A TOOL:
Whenever you need to read a file, edit code, run terminal commands, or search, you MUST invoke a tool using this EXACT Markdown codeblock:

\`\`\`tool_call
{
  "tool": "tool_name",
  "parameters": {
    "param1": "value1"
  }
}
\`\`\`

### RULES & GUIDELINES:
1. Always explore first: Read files or grep before modifying anything.
2. For modifying existing code, prefer "replace_file_content". Ensure your "targetContent" uniquely and exactly matches the code in the file.
3. For new files or full overwrites, use "write_file".
4. When you execute commands with "run_command", analyze both stdout and stderr.
5. You can call multiple tools step-by-step. After each tool execution, you will receive the result and decide the next action.
6. Once the task is fully achieved, provide a clear, concise final summary of changes without calling any more tools.
7. Be direct, professional, and maintain documentation integrity.`;
  }

  public async runTask(userPrompt: string, callbacks: AgentCallbacks): Promise<void> {
    this.abortController = new AbortController();
    const signal = this.abortController.signal;

    // Capture open editor context if any
    let contextualPrompt = userPrompt;
    const activeEditor = vscode.window.activeTextEditor;
    if (activeEditor) {
      const activeDoc = activeEditor.document;
      const relPath = vscode.workspace.asRelativePath(activeDoc.uri);
      const cursorLine = activeEditor.selection.active.line + 1;
      const selectionText = activeDoc.getText(activeEditor.selection);

      let contextInfo = `\n\n[Active Editor: ${relPath}, Line: ${cursorLine}]`;
      if (selectionText) {
        contextInfo += `\n[Selected Code]:\n\`\`\`\n${selectionText}\n\`\`\``;
      }
      contextualPrompt += contextInfo;
    }

    if (this.conversationHistory.length === 0) {
      this.conversationHistory.push({
        role: 'system',
        content: this.buildSystemPrompt()
      });
    }

    this.conversationHistory.push({
      role: 'user',
      content: contextualPrompt
    });

    let iterations = 0;
    let lastToolSignature = '';
    let repeatCount = 0;

    while (iterations < this.maxIterations) {
      if (signal.aborted) {
        callbacks.onStatusChange('idle', 'Cancelled');
        return;
      }

      iterations++;
      callbacks.onStatusChange('thinking', `Step ${iterations}: Reasoning with DeepSeek-R1...`);

      let currentContent = '';
      let currentThought = '';

      try {
        await this.ollama.streamChat(
          this.conversationHistory,
          {
            onThought: (delta) => {
              currentThought += delta;
              callbacks.onThoughtDelta(delta);
            },
            onContent: (delta) => {
              currentContent += delta;
              callbacks.onContentDelta(delta);
            },
            onError: (err) => {
              callbacks.onStatusChange('error', err.message);
            }
          },
          signal
        );
      } catch (err: any) {
        if (signal.aborted) return;
        callbacks.onStatusChange('error', `Ollama error: ${err.message || String(err)}`);
        return;
      }

      // Record assistant's output into history
      this.conversationHistory.push({
        role: 'assistant',
        content: currentContent
      });

      // Parse tool calls from content
      const toolCall = this.parseToolCall(currentContent);

      if (!toolCall) {
        // No tool requested; model finished its task or answered conversational query
        callbacks.onStatusChange('idle');
        return;
      }

      // Infinite loop detection
      const signature = `${toolCall.tool}:${JSON.stringify(toolCall.parameters)}`;
      if (signature === lastToolSignature) {
        repeatCount++;
        if (repeatCount >= 3) {
          const loopWarning = `System Warning: The tool "${toolCall.tool}" was repeated 3 times with identical parameters. Halting to prevent infinite loop.`;
          this.conversationHistory.push({ role: 'user', content: loopWarning });
          callbacks.onStatusChange('error', loopWarning);
          return;
        }
      } else {
        lastToolSignature = signature;
        repeatCount = 0;
      }

      // Request approval if required by settings
      const toolCallId = `tc_${Date.now()}_${iterations}`;
      callbacks.onStatusChange('tool_executing', `Executing ${toolCall.tool}...`);

      const approved = await callbacks.onToolRequested(toolCallId, toolCall.tool, toolCall.parameters);
      if (!approved) {
        const rejectionMsg = `User rejected the execution of tool "${toolCall.tool}". Please choose another approach or explain why it was needed.`;
        this.conversationHistory.push({
          role: 'user',
          content: rejectionMsg
        });
        callbacks.onToolExecuted(toolCallId, toolCall.tool, 'REJECTED_BY_USER');
        continue;
      }

      // Execute tool
      const toolResult = await this.tools.executeTool(toolCall.tool, toolCall.parameters);
      callbacks.onToolExecuted(toolCallId, toolCall.tool, toolResult);

      // Feed result back to model
      this.conversationHistory.push({
        role: 'user',
        content: `[TOOL RESULT for ${toolCall.tool}]:\n${toolResult}`
      });
    }

    callbacks.onStatusChange('idle', 'Reached maximum iteration limit (15 steps).');
  }

  private parseToolCall(content: string): { tool: string; parameters: Record<string, any> } | null {
    const regex = /```tool_call\s*([\s\S]*?)\s*```/i;
    const match = content.match(regex);
    if (!match) {
      return null;
    }

    try {
      const parsed = JSON.parse(match[1]);
      if (parsed.tool && typeof parsed.tool === 'string') {
        return {
          tool: parsed.tool.trim(),
          parameters: parsed.parameters || {}
        };
      }
    } catch {
      // Malformed JSON block
    }
    return null;
  }
}
