let vscode = null;
try {
  vscode = require('vscode');
} catch (e) {}

const fs = require('fs');
const path = require('path');

const pendingDiffs = new Map();

class AntigravityDiffProvider {
  provideTextDocumentContent(uri) {
    const diffKey = uri.authority || uri.path.replace(/^\//, '');
    const data = pendingDiffs.get(diffKey);
    return data ? data.proposedContent : '';
  }
}

class DiffManager {
  static register(context) {
    const provider = new AntigravityDiffProvider();
    context.subscriptions.push(
      vscode.workspace.registerTextDocumentContentProvider('antigravity-diff', provider)
    );
  }

  /**
   * Opens side-by-side visual diff in VS Code editor
   */
  static async showDiffReview(originalUri, proposedContent, customTitle) {
    const fileName = path.basename(originalUri.fsPath);
    const diffId = `diff-${Date.now()}`;
    
    pendingDiffs.set(diffId, {
      originalUri,
      proposedContent,
      fileName
    });

    const virtualUri = vscode.Uri.parse(`antigravity-diff://${diffId}/${fileName}.proposed`);
    const title = customTitle || `${fileName} (Original ↔ Antigravity Proposed)`;

    await vscode.commands.executeCommand('vscode.diff', originalUri, virtualUri, title);

    // Prompt user with Accept / Discard action buttons
    vscode.window.showInformationMessage(
      `Antigravity: Review proposed changes for ${fileName}`,
      '✅ Accept Changes',
      '❌ Discard'
    ).then(async (action) => {
      if (action === '✅ Accept Changes') {
        try {
          fs.writeFileSync(originalUri.fsPath, proposedContent, 'utf8');
          vscode.window.showInformationMessage(`✅ Antigravity: Changes saved to ${fileName}!`);
        } catch (err) {
          vscode.window.showErrorMessage(`Failed to save changes: ${err.message}`);
        }
      } else {
        vscode.window.showInformationMessage(`❌ Antigravity: Changes discarded.`);
      }

      // Cleanup
      pendingDiffs.delete(diffId);
    });
  }
}

module.exports = { DiffManager, AntigravityDiffProvider, pendingDiffs };
