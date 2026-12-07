const fs = require('fs');
const path = require('path');
const os = require('os');

const PLUGIN_CATALOG = [
  {
    id: 'canva',
    name: 'Canva',
    category: 'Design, Creative & Media',
    icon: '🎨',
    desc: 'Create, edit, resize, and export Canva designs via Canva MCP.',
    authType: 'oauth_browser',
    authUrl: 'https://www.canva.com/developers/',
    authPrompt: 'Sign in with Canva OAuth in your browser or paste a Canva MCP/API token.',
    envKey: 'CANVA_ACCESS_TOKEN',
    mcpServer: {
      command: 'npx',
      args: ['-y', 'mcp-remote', 'https://mcp.canva.com/mcp'],
      env: {},
    },
  },
  {
    id: 'firebase',
    name: 'Firebase',
    category: 'Build with Google',
    icon: '🔥',
    desc: 'Prototype, build & run apps with Firestore, Auth, Hosting & Cloud Functions.',
    authType: 'cli_or_token',
    authUrl: 'https://firebase.google.com/docs/cli',
    authPrompt: 'Enter FIREBASE_TOKEN (from `firebase login:ci`) or leave empty to use local `firebase login` ADC.',
    envKey: 'FIREBASE_TOKEN',
    mcpServer: {
      command: 'npx',
      args: ['-y', 'firebase-tools@latest', 'mcp'],
      env: {},
    },
  },
  {
    id: 'google-dev-docs',
    name: 'Google Developer Knowledge',
    category: 'Build with Google',
    icon: '📚',
    desc: 'Search official documentation across Google Cloud, Gemini, Android, and Web.',
    authType: 'none',
    mcpServer: {
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-fetch'],
      env: {},
    },
  },
  {
    id: 'gdrive',
    name: 'Google Drive',
    category: 'Google Workspace',
    icon: '📁',
    desc: 'Search, read, export, and manage Google Drive files and folders.',
    authType: 'oauth_browser',
    authUrl: 'https://console.cloud.google.com/apis/credentials',
    authPrompt: 'Enter path to Google OAuth credentials JSON (GDRIVE_OAUTH_PATH):',
    envKey: 'GDRIVE_OAUTH_PATH',
    mcpServer: {
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-gdrive'],
      env: {},
    },
  },
  {
    id: 'gmail',
    name: 'Gmail',
    category: 'Google Workspace',
    icon: '✉️',
    desc: 'Read, search, draft, and send emails directly from your workspace.',
    authType: 'oauth_browser',
    authUrl: 'https://console.cloud.google.com/apis/credentials',
    authPrompt: 'Sign in via Google OAuth in browser or provide Gmail OAuth credentials path:',
    envKey: 'GMAIL_OAUTH_PATH',
    mcpServer: {
      command: 'npx',
      args: ['-y', '@gongrzhe/server-gmail-autoauth-mcp'],
      env: {},
    },
  },
  {
    id: 'gcalendar',
    name: 'Google Calendar',
    category: 'Google Workspace',
    icon: '📅',
    desc: 'Check availability, schedule events, and manage invites.',
    authType: 'oauth_browser',
    authUrl: 'https://console.cloud.google.com/apis/credentials',
    authPrompt: 'Enter path to Google Calendar OAuth credentials JSON:',
    envKey: 'GOOGLE_OAUTH_CREDENTIALS',
    mcpServer: {
      command: 'npx',
      args: ['-y', '@cocal/google-calendar-mcp'],
      env: {},
    },
  },
  {
    id: 'github',
    name: 'GitHub MCP',
    category: 'Developer & Data Tools',
    icon: '🐙',
    desc: 'Inspect PRs, issues, branches, and repository code via GitHub MCP.',
    authType: 'token',
    authUrl: 'https://github.com/settings/tokens',
    authPrompt: 'Enter your GitHub Personal Access Token (GITHUB_PERSONAL_ACCESS_TOKEN):',
    envKey: 'GITHUB_PERSONAL_ACCESS_TOKEN',
    mcpServer: {
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      env: {},
    },
  },
  {
    id: 'postgres',
    name: 'PostgreSQL / SQL',
    category: 'Developer & Data Tools',
    icon: '🐘',
    desc: 'Query schemas, inspect tables, and run read-only SQL diagnostics.',
    authType: 'token',
    authPrompt: 'Enter PostgreSQL connection URL (e.g. postgresql://user:pass@localhost:5432/db):',
    envKey: 'POSTGRES_URL',
    mcpServer: {
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-postgres'],
      env: {},
    },
  },
  {
    id: 'docker',
    name: 'Docker & Containers',
    category: 'Developer & Data Tools',
    icon: '🐳',
    desc: 'Manage containers, compose stacks, and inspect service logs.',
    authType: 'none',
    mcpServer: {
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-docker'],
      env: {},
    },
  },
  {
    id: 'chromium-vision',
    name: 'Chromium Vision',
    category: 'Developer & Data Tools',
    icon: '🌐',
    desc: 'Local Playwright headless browser inspection, screenshots, and DOM checks.',
    authType: 'none',
    builtin: true,
  },
  {
    id: 'filesystem',
    name: 'Workspace Filesystem',
    category: 'Developer & Data Tools',
    icon: '🗂️',
    desc: 'Workspace-contained file read, write, edit, and grep search.',
    authType: 'none',
    builtin: true,
  },
  {
    id: 'ollama-local',
    name: 'Ollama Local Engine',
    category: 'Developer & Data Tools',
    icon: '⚡',
    desc: 'Local LLM inference, FIM ghost autocomplete, and reasoning budgets.',
    authType: 'none',
    builtin: true,
  },
];

function getTargetMcpConfigPath(mcpClient, workspaceRoot) {
  const existing = mcpClient && typeof mcpClient.findConfigFile === 'function'
    ? mcpClient.findConfigFile(workspaceRoot)
    : null;
  if (existing) return existing;
  return path.join(os.homedir(), '.antigravity', 'mcp_config.json');
}

function readMcpConfig(configPath) {
  if (!fs.existsSync(configPath)) {
    return { mcpServers: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return { mcpServers: {} };
    if (!parsed.mcpServers || typeof parsed.mcpServers !== 'object') parsed.mcpServers = {};
    return parsed;
  } catch {
    return { mcpServers: {} };
  }
}

function writeMcpConfig(configPath, configObj) {
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(configObj, null, 2), { encoding: 'utf8', mode: 0o600 });
}

function upsertPluginInMcpConfig(plugin, configPath, credentialValue) {
  if (!plugin || plugin.builtin || !plugin.mcpServer) return false;
  const cfg = readMcpConfig(configPath);
  const entry = {
    command: plugin.mcpServer.command,
    args: [...(plugin.mcpServer.args || [])],
    env: { ...(plugin.mcpServer.env || {}) },
  };
  if (plugin.id === 'postgres' && credentialValue) {
    entry.args.push(credentialValue);
  } else if (plugin.envKey && credentialValue) {
    entry.env[plugin.envKey] = credentialValue;
  }
  cfg.mcpServers[plugin.id] = entry;
  writeMcpConfig(configPath, cfg);
  return true;
}

function removePluginFromMcpConfig(pluginId, configPath) {
  if (!fs.existsSync(configPath)) return false;
  const cfg = readMcpConfig(configPath);
  if (cfg.mcpServers && cfg.mcpServers[pluginId]) {
    delete cfg.mcpServers[pluginId];
    writeMcpConfig(configPath, cfg);
    return true;
  }
  return false;
}

module.exports = {
  PLUGIN_CATALOG,
  getTargetMcpConfigPath,
  readMcpConfig,
  writeMcpConfig,
  upsertPluginInMcpConfig,
  removePluginFromMcpConfig,
};
