import * as vscode from 'vscode';
import * as path from 'path';

export class DiffManager {
  /**
   * Opens a native side-by-side diff in VS Code between the original file and proposed changes.
   */
  public static async showDiff(originalUri: vscode.Uri, modifiedContent: string, title?: string): Promise<void> {
    const fileName = path.basename(originalUri.fsPath);
    const virtualUri = vscode.Uri.parse(`antigravity-diff:${fileName}.diff?${encodeURIComponent(modifiedContent)}`);

    const diffTitle = title || `${fileName} (Original ↔ Proposed)`;
    await vscode.commands.executeCommand('vscode.diff', originalUri, virtualUri, diffTitle);
  }
}

/**
 * TextDocumentContentProvider for virtual diff schemas
 */
export class AntigravityDiffContentProvider implements vscode.TextDocumentContentProvider {
  provideTextDocumentContent(uri: vscode.Uri): string {
    return decodeURIComponent(uri.query);
  }
}
