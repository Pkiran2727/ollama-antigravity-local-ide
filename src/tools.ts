let vscode: any;
try {
  vscode = require('vscode');
} catch {
  // Running in standalone test environment
}
import * as fs from 'fs';
import * as path from 'path';
import { resolveWorkspacePath, isPathWithinRoot } from './security/workspacePath';
import { executeApprovedCommand, ShellApprovalHandler } from './security/shellApproval';

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, { type: string; description: string; required?: boolean }>;
}

export const AGENT_TOOLS: ToolDefinition[] = [
  {
    name: 'read_file',
    description: 'Reads contents of a file within the workspace. Optional startLine and endLine (1-indexed).',
    parameters: {
      filePath: { type: 'string', description: 'Relative path to the file from workspace root.', required: true },
      startLine: { type: 'number', description: 'Optional 1-indexed starting line number.' },
      endLine: { type: 'number', description: 'Optional 1-indexed ending line number.' }
    }
  },
  {
    name: 'write_file',
    description: 'Creates a new file or completely overwrites an existing file.',
    parameters: {
      filePath: { type: 'string', description: 'Relative path to the file from workspace root.', required: true },
      content: { type: 'string', description: 'The entire text content to write.', required: true },
      overwrite: { type: 'boolean', description: 'Set to true if overwriting an existing file.' }
    }
  },
  {
    name: 'replace_file_content',
    description: 'Modifies an existing file by replacing an exact or near-exact target string with replacement text.',
    parameters: {
      filePath: { type: 'string', description: 'Relative path to the file from workspace root.', required: true },
      targetContent: { type: 'string', description: 'The exact code snippet to find and replace.', required: true },
      replacementContent: { type: 'string', description: 'The new code to insert in place of targetContent.', required: true }
    }
  },
  {
    name: 'run_command',
    description: 'Executes a bash / shell command in the project root workspace directory.',
    parameters: {
      command: { type: 'string', description: 'The shell command to execute.', required: true },
      timeoutMs: { type: 'number', description: 'Optional execution timeout in milliseconds (default 30000).' }
    }
  },
  {
    name: 'list_directory',
    description: 'Lists all files and subdirectories at the given workspace path.',
    parameters: {
      dirPath: { type: 'string', description: 'Relative path of directory to inspect (empty string or "." for root).' }
    }
  },
  {
    name: 'grep_search',
    description: 'Searches for text or regex pattern across workspace files.',
    parameters: {
      query: { type: 'string', description: 'The search query or pattern.', required: true },
      searchPath: { type: 'string', description: 'Optional subdirectory to restrict search to.' }
    }
  }
];

export class ToolExecutor {
  private workspaceRoot: string;
  private approvalHandler?: ShellApprovalHandler;

  constructor(customWorkspaceRoot?: string, approvalHandler?: ShellApprovalHandler) {
    this.workspaceRoot = customWorkspaceRoot || vscode?.workspace?.workspaceFolders?.[0]?.uri?.fsPath || process.cwd();
    this.approvalHandler = approvalHandler;
  }

  public getWorkspaceRoot(): string {
    return this.workspaceRoot;
  }

  private resolvePath(relativePath: string): string {
    return resolveWorkspacePath(this.workspaceRoot, relativePath);
  }

  public async readFile(params: { filePath: string; startLine?: number; endLine?: number }): Promise<string> {
    const fullPath = this.resolvePath(params.filePath);
    if (!fs.existsSync(fullPath)) {
      return `Error: File not found at path "${params.filePath}"`;
    }

    const content = await fs.promises.readFile(fullPath, 'utf-8');
    const lines = content.split('\n');

    const start = params.startLine ? Math.max(1, params.startLine) : 1;
    const end = params.endLine ? Math.min(lines.length, params.endLine) : lines.length;

    const slice = lines.slice(start - 1, end);
    const numbered = slice.map((l, i) => `${start + i}: ${l}`).join('\n');
    return `File: ${params.filePath} (lines ${start}-${end} of ${lines.length})\n${numbered}`;
  }

  public async writeFile(params: { filePath: string; content: string; overwrite?: boolean }): Promise<string> {
    const fullPath = this.resolvePath(params.filePath);
    const exists = fs.existsSync(fullPath);

    if (exists && !params.overwrite) {
      return `Error: File already exists at "${params.filePath}". Set overwrite=true to overwrite.`;
    }

    const dir = path.dirname(fullPath);
    if (!fs.existsSync(dir)) {
      await fs.promises.mkdir(dir, { recursive: true });
    }

    await fs.promises.writeFile(fullPath, params.content, 'utf-8');
    return `Successfully written file: ${params.filePath} (${Buffer.byteLength(params.content)} bytes)`;
  }

  public async replaceFileContent(params: { filePath: string; targetContent: string; replacementContent: string }): Promise<string> {
    const fullPath = this.resolvePath(params.filePath);
    if (!fs.existsSync(fullPath)) {
      return `Error: File not found at "${params.filePath}"`;
    }

    let original = await fs.promises.readFile(fullPath, 'utf-8');

    // Attempt 1: Exact match
    if (original.includes(params.targetContent)) {
      const occurrences = original.split(params.targetContent).length - 1;
      if (occurrences > 1) {
        return `Error: targetContent appears ${occurrences} times in file. Please include more surrounding context to make it unique.`;
      }
      original = original.replace(params.targetContent, params.replacementContent);
      await fs.promises.writeFile(fullPath, original, 'utf-8');
      return `Successfully updated ${params.filePath}`;
    }

    // Attempt 2: Line-ending normalization (\r\n vs \n)
    const normOriginal = original.replace(/\r\n/g, '\n');
    const normTarget = params.targetContent.replace(/\r\n/g, '\n');
    const normReplacement = params.replacementContent.replace(/\r\n/g, '\n');

    if (normOriginal.includes(normTarget)) {
      const replaced = normOriginal.replace(normTarget, normReplacement);
      await fs.promises.writeFile(fullPath, replaced, 'utf-8');
      return `Successfully updated ${params.filePath} (line endings normalized)`;
    }

    // Attempt 3: Trimmed indentation fuzzy match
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
      return `Successfully updated ${params.filePath} (via whitespace-resilient matching)`;
    }

    return `Error: targetContent could not be found in "${params.filePath}". Check lines and formatting.`;
  }

  public async runCommand(params: { command: string; cwd?: string; timeoutMs?: number }): Promise<string> {
    const handler: ShellApprovalHandler | undefined =
      this.approvalHandler ||
      (vscode?.window?.showWarningMessage
        ? async ({ command, cwd }) => {
            const selection = await vscode.window.showWarningMessage(
              `Allow shell command execution?\n\nCommand: ${command}\nWorking Directory: ${cwd}`,
              { modal: true },
              'Approve and Run'
            );
            return selection === 'Approve and Run';
          }
        : undefined);

    return executeApprovedCommand({
      command: params.command,
      workspaceRoot: this.workspaceRoot,
      cwd: params.cwd,
      timeoutMs: params.timeoutMs,
      approvalHandler: handler,
    });
  }

  public async listDirectory(params: { dirPath?: string }): Promise<string> {
    const fullPath = this.resolvePath(params.dirPath || '.');
    if (!fs.existsSync(fullPath)) {
      return `Error: Directory not found at "${params.dirPath}"`;
    }

    const entries = await fs.promises.readdir(fullPath, { withFileTypes: true });
    const formatted = entries
      .filter((e) => !e.name.startsWith('.') && e.name !== 'node_modules')
      .map((e) => `${e.isDirectory() ? '[DIR] ' : '[FILE]'} ${e.name}`)
      .join('\n');

    return `Directory contents of ${params.dirPath || '.'}:\n${formatted || '(empty)'}`;
  }

  public async grepSearch(params: { query: string; searchPath?: string }): Promise<string> {
    const baseDir = this.resolvePath(params.searchPath || '.');
    const results: string[] = [];

    const searchRecursive = async (currentDir: string) => {
      if (results.length > 50) return;
      const entries = await fs.promises.readdir(currentDir, { withFileTypes: true });

      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'out') {
          continue;
        }

        const itemPath = path.join(currentDir, entry.name);
        try {
          const realItemPath = fs.realpathSync(itemPath);
          const resolvedRoot = fs.existsSync(this.workspaceRoot)
            ? fs.realpathSync(path.resolve(this.workspaceRoot))
            : path.resolve(this.workspaceRoot);
          if (!isPathWithinRoot(resolvedRoot, realItemPath)) {
            continue;
          }
        } catch {
          continue;
        }
        if (entry.isDirectory()) {
          await searchRecursive(itemPath);
        } else if (entry.isFile()) {
          try {
            const data = await fs.promises.readFile(itemPath, 'utf-8');
            const lines = data.split('\n');
            lines.forEach((line, idx) => {
              if (line.includes(params.query)) {
                const rel = path.relative(this.workspaceRoot, itemPath);
                results.push(`${rel}:${idx + 1}: ${line.trim()}`);
              }
            });
          } catch {
            // Binary or unreadable file; skip
          }
        }
      }
    };

    await searchRecursive(baseDir);
    if (results.length === 0) {
      return `No matches found for "${params.query}"`;
    }
    return `Matches for "${params.query}" (max 50):\n` + results.slice(0, 50).join('\n');
  }

  public async executeTool(toolName: string, args: Record<string, any>): Promise<string> {
    try {
      switch (toolName) {
        case 'read_file':
          return await this.readFile(args as any);
        case 'write_file':
          return await this.writeFile(args as any);
        case 'replace_file_content':
          return await this.replaceFileContent(args as any);
        case 'run_command':
          return await this.runCommand(args as any);
        case 'list_directory':
          return await this.listDirectory(args as any);
        case 'grep_search':
          return await this.grepSearch(args as any);
        default:
          return `Error: Unknown tool "${toolName}"`;
      }
    } catch (err: any) {
      return `Tool execution failed: ${err.message || String(err)}`;
    }
  }
}
