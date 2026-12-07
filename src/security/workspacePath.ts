import * as fs from 'fs';
import * as path from 'path';

/**
 * Checks whether `targetPath` is equal to or inside `rootPath`.
 * Handles platform-specific case sensitivity (Windows) and prevents
 * prefix-match bypasses (e.g. /workspace vs /workspace-other).
 */
export function isPathWithinRoot(rootPath: string, targetPath: string): boolean {
  const normRoot = process.platform === 'win32' ? rootPath.toLowerCase() : rootPath;
  const normTarget = process.platform === 'win32' ? targetPath.toLowerCase() : targetPath;

  const rel = path.relative(normRoot, normTarget);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Resolves a user- or AI-supplied path against `workspaceRoot` and enforces
 * strict workspace containment, including:
 * - Rejecting absolute paths outside workspaceRoot
 * - Rejecting ../ traversal outside workspaceRoot
 * - Rejecting symlink escapes for existing files/directories
 * - Rejecting symlink escapes via existing ancestor directories for new write targets
 */
export function resolveWorkspacePath(workspaceRoot: string, targetPath: string): string {
  if (typeof targetPath !== 'string' || targetPath.includes('\0')) {
    throw new Error('Access denied: Invalid path.');
  }

  const resolvedRoot = fs.existsSync(workspaceRoot)
    ? fs.realpathSync(path.resolve(workspaceRoot))
    : path.resolve(workspaceRoot);

  const trimmed = targetPath.trim();
  const candidate = path.isAbsolute(trimmed)
    ? path.resolve(trimmed)
    : path.resolve(resolvedRoot, trimmed || '.');

  if (!isPathWithinRoot(resolvedRoot, candidate)) {
    throw new Error(`Access denied: Path "${targetPath}" is outside the authorized workspace.`);
  }

  if (fs.existsSync(candidate)) {
    const realCandidate = fs.realpathSync(candidate);
    if (!isPathWithinRoot(resolvedRoot, realCandidate)) {
      throw new Error(`Access denied: Symlink "${targetPath}" escapes the authorized workspace.`);
    }
    return realCandidate;
  }

  // For non-existent targets (e.g., write_file), walk up to the nearest existing ancestor
  // and verify it does not resolve outside the workspace via a symlink.
  let current = path.dirname(candidate);
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }

  if (fs.existsSync(current)) {
    const realAncestor = fs.realpathSync(current);
    if (!isPathWithinRoot(resolvedRoot, realAncestor)) {
      throw new Error(`Access denied: Parent directory for "${targetPath}" escapes the authorized workspace.`);
    }
  }

  return candidate;
}
