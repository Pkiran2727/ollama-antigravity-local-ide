const fs = require('fs');
const path = require('path');
const os = require('os');

class RulesLoader {
  constructor() {
    this.rules = [];
  }

  /**
   * Scans workspace and configuration roots for GEMINI.md, AGENTS.md, and rules/*.md
   */
  loadRules(workspaceRoot) {
    const rulesList = [];
    if (!workspaceRoot) {
      this.rules = [];
      return [];
    }

    // 1. Direct workspace root rules
    const directRuleFiles = ['GEMINI.md', 'AGENTS.md', '.cursorrules', '.windsurfrules'];
    for (const f of directRuleFiles) {
      const fullPath = path.join(workspaceRoot, f);
      if (fs.existsSync(fullPath)) {
        try {
          const content = fs.readFileSync(fullPath, 'utf8').trim();
          if (content) {
            rulesList.push({
              source: f,
              path: fullPath,
              content: content
            });
          }
        } catch (e) {}
      }
    }

    // 2. .agents/rules/*.md or .gemini/rules/*.md
    const rulesDirs = [
      path.join(workspaceRoot, '.agents', 'rules'),
      path.join(workspaceRoot, '.gemini', 'rules'),
      path.join(workspaceRoot, '.agents'),
      path.join(os.homedir(), '.gemini', 'config', 'rules')
    ];

    for (const rDir of rulesDirs) {
      if (fs.existsSync(rDir)) {
        try {
          const files = fs.readdirSync(rDir);
          for (const file of files) {
            if (file.endsWith('.md')) {
              const fullPath = path.join(rDir, file);
              const stat = fs.statSync(fullPath);
              if (stat.isFile() && stat.size < 200000) {
                const content = fs.readFileSync(fullPath, 'utf8').trim();
                if (content) {
                  rulesList.push({
                    source: path.relative(workspaceRoot, fullPath) || file,
                    path: fullPath,
                    content: content
                  });
                }
              }
            }
          }
        } catch (e) {}
      }
    }

    this.rules = rulesList;
    return rulesList;
  }

  /**
   * Formats loaded rules into prompt context
   */
  formatRulesForPrompt(maxTokens = 2000) {
    if (!this.rules.length) return '';

    const lines = ['[Project Rules & Guidelines]:'];
    let currentLength = 0;

    for (const r of this.rules) {
      const snippet = `--- Rule from ${r.source} ---\n${r.content}`;
      if (currentLength + snippet.length > maxTokens * 4) {
        lines.push(`--- Rule from ${r.source} (Truncated) ---\n${r.content.substring(0, 1000)}...`);
        break;
      }
      lines.push(snippet);
      currentLength += snippet.length;
    }

    return lines.join('\n\n');
  }
}

module.exports = { RulesLoader };
