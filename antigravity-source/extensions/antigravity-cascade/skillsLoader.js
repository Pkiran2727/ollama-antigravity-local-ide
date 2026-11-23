const fs = require('fs');
const path = require('path');
const os = require('os');

class SkillsLoader {
  constructor() {
    this.skills = new Map(); // skillName -> { name, description, filePath, content }
  }

  /**
   * Scans workspace and global roots for SKILL.md definitions
   */
  loadSkills(workspaceRoot) {
    this.skills.clear();
    const searchDirs = [];

    if (workspaceRoot) {
      searchDirs.push(path.join(workspaceRoot, '.agents', 'skills'));
      searchDirs.push(path.join(workspaceRoot, 'skills'));
      searchDirs.push(path.join(workspaceRoot, '.gemini', 'skills'));
    }

    const home = os.homedir();
    searchDirs.push(path.join(home, '.gemini', 'config', 'skills'));
    searchDirs.push(path.join(home, '.gemini', 'antigravity-ide', 'builtin', 'skills'));
    searchDirs.push(path.join(home, '.antigravity', 'skills'));

    for (const sDir of searchDirs) {
      if (fs.existsSync(sDir)) {
        try {
          const entries = fs.readdirSync(sDir, { withFileTypes: true });
          for (const entry of entries) {
            if (entry.isDirectory()) {
              const skillFilePath = path.join(sDir, entry.name, 'SKILL.md');
              if (fs.existsSync(skillFilePath)) {
                try {
                  const content = fs.readFileSync(skillFilePath, 'utf8');
                  const meta = this.parseSkillFrontmatter(content, entry.name);
                  if (meta && !this.skills.has(meta.name)) {
                    this.skills.set(meta.name, {
                      name: meta.name,
                      description: meta.description,
                      filePath: skillFilePath,
                      fullContent: content
                    });
                  }
                } catch (e) {}
              }
            }
          }
        } catch (e) {}
      }
    }

    return this.skills.size;
  }

  parseSkillFrontmatter(content, defaultName) {
    let name = defaultName;
    let description = '';

    const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (fmMatch) {
      const frontmatter = fmMatch[1];
      const nameMatch = frontmatter.match(/name:\s*([^\r\n]+)/);
      if (nameMatch) name = nameMatch[1].trim();

      const descMatch = frontmatter.match(/description:\s*(?:>-\s*)?([\s\S]*?)(?=\n[a-zA-Z0-9_-]+:|$)/);
      if (descMatch) {
        description = descMatch[1].replace(/\r?\n/g, ' ').trim();
      }
    } else {
      // Fallback: first heading
      const h1Match = content.match(/^#\s+(.+)$/m);
      if (h1Match) description = h1Match[1];
    }

    return { name, description };
  }

  /**
   * Generates Progressive Disclosure summary catalog for system prompt
   */
  formatCatalogForPrompt() {
    if (!this.skills.size) return '';

    const lines = ['[Available Antigravity Skills (Load on-demand with tool "read_skill")]:'];
    for (const [name, s] of this.skills.entries()) {
      lines.push(`- **${name}**: ${s.description.substring(0, 160)}`);
    }
    return lines.join('\n');
  }

  getSkillContent(skillName) {
    const s = this.skills.get(skillName);
    if (!s) return null;
    return s.fullContent;
  }

  listSkillNames() {
    return Array.from(this.skills.keys());
  }
}

module.exports = { SkillsLoader };
