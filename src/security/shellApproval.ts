import * as fs from 'fs';
import { exec } from 'child_process';
import { resolveWorkspacePath } from './workspacePath';

export interface ShellApprovalRequest {
  command: string;
  cwd: string;
}

export type ShellApprovalHandler = (request: ShellApprovalRequest) => Promise<boolean> | boolean;

export interface ExecuteApprovedCommandOptions {
  command: string;
  workspaceRoot: string;
  cwd?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  approvalHandler?: ShellApprovalHandler;
}

const DEFAULT_TIMEOUT_MS = 30000;
const MAX_TIMEOUT_MS = 120000;
const DEFAULT_MAX_OUTPUT_BYTES = 1024 * 1024 * 4; // 4 MB

/**
 * Executes a shell command only after:
 * 1. Validating the command is a non-empty string.
 * 2. Validating `cwd` is strictly contained within `workspaceRoot`.
 * 3. Obtaining explicit per-command approval from `approvalHandler` (default-deny).
 * 4. Enforcing bounded timeout and output buffer limits.
 */
export async function executeApprovedCommand(options: ExecuteApprovedCommandOptions): Promise<string> {
  const { command, workspaceRoot, cwd, timeoutMs, maxOutputBytes, approvalHandler } = options;

  if (typeof command !== 'string' || !command.trim()) {
    return 'Command execution denied: Command must be a non-empty string.';
  }

  let resolvedCwd: string;
  try {
    resolvedCwd = resolveWorkspacePath(workspaceRoot, cwd || '.');
    if (!fs.existsSync(resolvedCwd) || !fs.statSync(resolvedCwd).isDirectory()) {
      return `Command execution denied: Working directory "${cwd || '.'}" does not exist.`;
    }
  } catch (err: any) {
    return `Command execution denied: ${err.message || String(err)}`;
  }

  if (typeof approvalHandler !== 'function') {
    return 'Command execution denied: Approval UI is unavailable.';
  }

  let approved = false;
  try {
    approved = (await approvalHandler({ command, cwd: resolvedCwd })) === true;
  } catch {
    approved = false;
  }

  if (!approved) {
    return 'Command execution denied: User did not approve the command.';
  }

  const boundedTimeout = Math.min(
    Math.max(typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) ? timeoutMs : DEFAULT_TIMEOUT_MS, 100),
    MAX_TIMEOUT_MS
  );
  const boundedBuffer = Math.min(
    Math.max(typeof maxOutputBytes === 'number' && Number.isFinite(maxOutputBytes) ? maxOutputBytes : DEFAULT_MAX_OUTPUT_BYTES, 1024),
    DEFAULT_MAX_OUTPUT_BYTES
  );

  return new Promise((resolve) => {
    exec(
      command,
      { cwd: resolvedCwd, timeout: boundedTimeout, maxBuffer: boundedBuffer },
      (error, stdout, stderr) => {
        let output = '';
        if (stdout) output += `[STDOUT]:\n${stdout}\n`;
        if (stderr) output += `[STDERR]:\n${stderr}\n`;
        if (error) {
          output += `[EXIT CODE]: ${error.code || 1}\n[ERROR]: ${error.message}`;
        } else {
          output += `[EXIT CODE]: 0 (Success)`;
        }
        resolve(output.trim());
      }
    );
  });
}
