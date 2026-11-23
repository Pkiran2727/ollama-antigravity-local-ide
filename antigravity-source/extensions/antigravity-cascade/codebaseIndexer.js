let vscode = null;
try {
  vscode = require('vscode');
} catch (e) {}

const fs = require('fs');
const path = require('path');

class CodebaseIndexer {
  constructor() {
    this.filesIndex = [];
    this.isIndexing = false;
    this.totalIndexed = 0;
  }

  /**
   * Scans workspace directory and extracts symbol metadata
   */
  async indexWorkspace(customRootPath) {
    let rootPath = customRootPath;
    if (!rootPath && vscode && vscode.workspace && vscode.workspace.workspaceFolders) {
      const folders = vscode.workspace.workspaceFolders;
      if (folders && folders.length > 0) {
        rootPath = folders[0].uri.fsPath;
      }
    }
    if (!rootPath) return 0;
    const results = [];

    const walk = (dir, depth = 0) => {
      if (depth > 6) return;
      let entries = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch (e) {
        return;
      }

      for (const entry of entries) {
        const name = entry.name;
        // Ignore noise directories
        if (
          name.startsWith('.') ||
          name === 'node_modules' ||
          name === 'dist' ||
          name === 'build' ||
          name === 'bin' ||
          name === 'obj' ||
          name === 'coverage' ||
          name === '.git'
        ) {
          continue;
        }

        const fullPath = path.join(dir, name);
        if (entry.isDirectory()) {
          walk(fullPath, depth + 1);
        } else if (entry.isFile()) {
          const ext = path.extname(name).toLowerCase();
          if (['.js', '.ts', '.py', '.json', '.html', '.css', '.md', '.java', '.cpp', '.c', '.go', '.rs', '.sql', '.sh', '.yaml', '.yml'].includes(ext)) {
            try {
              const stat = fs.statSync(fullPath);
              if (stat.size < 400000) { // < 400 KB
                const content = fs.readFileSync(fullPath, 'utf8');
                const symbols = [];
                const lines = content.split('\n');
                
                for (let i = 0; i < Math.min(lines.length, 250); i++) {
                  const line = lines[i];
                  const fnMatch = line.match(/(?:function|def|class|interface|type|const|let|async function)\s+([A-Za-z0-9_]+)/);
                  if (fnMatch) symbols.push(fnMatch[1]);
                }

                results.push({
                  relPath: path.relative(rootPath, fullPath).replace(/\\/g, '/'),
                  name: name,
                  ext: ext,
                  symbols: symbols.slice(0, 12),
                  snippet: content.substring(0, 300).replace(/\s+/g, ' ')
                });
              }
            } catch (e) {}
          }
        }
      }
    };

    walk(rootPath);
    this.filesIndex = results;
    this.totalIndexed = results.length;
    this.isIndexing = false;
    return this.totalIndexed;
  }

  /**
   * Search indexed codebase for relevant context
   */
  search(query, maxResults = 4) {
    if (!this.filesIndex.length) return [];
    const terms = (query || '').toLowerCase().split(/\s+/).filter((t) => t.length > 2);
    if (!terms.length) return this.filesIndex.slice(0, maxResults);

    const scored = this.filesIndex.map((file) => {
      let score = 0;
      const lowerName = file.name.toLowerCase();
      const lowerPath = file.relPath.toLowerCase();

      for (const t of terms) {
        if (lowerName === t) score += 20;
        else if (lowerName.includes(t)) score += 10;

        if (lowerPath.includes(t)) score += 6;

        for (const s of file.symbols) {
          if (s.toLowerCase() === t) score += 15;
          else if (s.toLowerCase().includes(t)) score += 7;
        }

        if (file.snippet.toLowerCase().includes(t)) score += 2;
      }
      return { file, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored
      .filter((s) => s.score > 0)
      .slice(0, maxResults)
      .map((s) => s.file);
  }
}

module.exports = { CodebaseIndexer };
