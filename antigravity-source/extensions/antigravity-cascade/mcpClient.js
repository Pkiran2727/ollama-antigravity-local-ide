const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

class McpClient {
  constructor() {
    this.servers = new Map(); // serverName -> { process, pendingRequests, reqId, tools, status, buffer }
    this.toolMap = new Map(); // toolName -> { serverName, originalName, description, inputSchema }
    this.isInitialized = false;
  }

  /**
   * Discovers and starts all configured MCP servers
   */
  async init(workspaceRoot) {
    this.toolMap.clear();
    const configPath = this.findConfigFile(workspaceRoot);
    if (!configPath) {
      console.log('[Antigravity MCP] No mcp_config.json found.');
      return 0;
    }

    let config;
    try {
      const content = fs.readFileSync(configPath, 'utf8');
      config = JSON.parse(content);
    } catch (e) {
      console.error(`[Antigravity MCP] Failed to read ${configPath}: ${e.message}`);
      return 0;
    }

    const mcpServers = config.mcpServers || {};
    const serverNames = Object.keys(mcpServers);
    console.log(`[Antigravity MCP] Found ${serverNames.length} server(s) in ${configPath}`);

    for (const name of serverNames) {
      const srvConfig = mcpServers[name];
      if (srvConfig && srvConfig.command) {
        try {
          await this.startStdioServer(name, srvConfig, workspaceRoot);
        } catch (err) {
          console.error(`[Antigravity MCP] Failed to start server ${name}: ${err.message}`);
        }
      }
    }

    this.isInitialized = true;
    return this.toolMap.size;
  }

  findConfigFile(workspaceRoot) {
    const candidates = [];
    if (workspaceRoot) {
      candidates.push(path.join(workspaceRoot, '.agents', 'mcp_config.json'));
      candidates.push(path.join(workspaceRoot, 'mcp_config.json'));
      candidates.push(path.join(workspaceRoot, '.gemini', 'mcp_config.json'));
    }
    const home = os.homedir();
    candidates.push(path.join(home, '.gemini', 'config', 'mcp_config.json'));
    candidates.push(path.join(home, '.antigravity', 'mcp_config.json'));

    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return null;
  }

  /**
   * Spawns a stdio MCP server process and performs JSON-RPC handshake
   */
  async startStdioServer(serverName, config, workspaceRoot) {
    const cwd = config.cwd || workspaceRoot || process.cwd();
    const env = { ...process.env, ...(config.env || {}) };

    const child = spawn(config.command, config.args || [], {
      cwd: cwd,
      env: env,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    const serverEntry = {
      name: serverName,
      process: child,
      pendingRequests: new Map(),
      reqId: 1,
      tools: [],
      status: 'connecting',
      buffer: ''
    };

    this.servers.set(serverName, serverEntry);

    child.stdout.on('data', (chunk) => {
      serverEntry.buffer += chunk.toString('utf8');
      const lines = serverEntry.buffer.split('\n');
      serverEntry.buffer = lines.pop(); // Retain remainder

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const msg = JSON.parse(trimmed);
          this.handleJsonRpcMessage(serverEntry, msg);
        } catch (pe) {
          // Non-JSON stdout or log message
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      // Log errors or debugging from MCP server
      const str = chunk.toString('utf8').trim();
      if (str) {
        console.warn(`[MCP Server ${serverName} stderr]: ${str.substring(0, 150)}`);
      }
    });

    child.on('close', (code) => {
      serverEntry.status = 'stopped';
      console.log(`[Antigravity MCP] Server ${serverName} exited with code ${code}`);
      // Remove tools of this server
      for (const [tName, tMeta] of this.toolMap.entries()) {
        if (tMeta.serverName === serverName) {
          this.toolMap.delete(tName);
        }
      }
    });

    child.on('error', (err) => {
      serverEntry.status = 'error';
      console.error(`[Antigravity MCP] Server ${serverName} spawn error: ${err.message}`);
    });

    // 1. Send 'initialize'
    try {
      await this.sendRpcRequest(serverEntry, 'initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'antigravity-local-client', version: '1.2.0' }
      }, 5000);

      // 2. Send initialized notification
      this.sendRpcNotification(serverEntry, 'notifications/initialized', {});

      // 3. Request tools/list
      const toolsRes = await this.sendRpcRequest(serverEntry, 'tools/list', {}, 5000);
      const tools = (toolsRes && toolsRes.tools) || [];
      serverEntry.tools = tools;
      serverEntry.status = 'connected';

      for (const tool of tools) {
        const toolName = `mcp_${serverName}_${tool.name}`;
        this.toolMap.set(toolName, {
          serverName: serverName,
          originalName: tool.name,
          description: tool.description || `MCP Tool from ${serverName}`,
          inputSchema: tool.inputSchema || {}
        });
      }

      console.log(`[Antigravity MCP] Server ${serverName} connected! Discovered ${tools.length} tool(s).`);
    } catch (err) {
      serverEntry.status = 'handshake_timeout';
      console.warn(`[Antigravity MCP] Server ${serverName} handshake skipped or timed out: ${err.message}`);
    }
  }

  handleJsonRpcMessage(serverEntry, msg) {
    if (msg.id !== undefined && serverEntry.pendingRequests.has(msg.id)) {
      const { resolve, reject, timer } = serverEntry.pendingRequests.get(msg.id);
      clearTimeout(timer);
      serverEntry.pendingRequests.delete(msg.id);

      if (msg.error) {
        reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      } else {
        resolve(msg.result);
      }
    }
  }

  sendRpcRequest(serverEntry, method, params, timeoutMs = 25000) {
    return new Promise((resolve, reject) => {
      if (!serverEntry.process || serverEntry.process.killed) {
        return reject(new Error(`Server ${serverEntry.name} process is not running`));
      }

      const id = serverEntry.reqId++;
      const timer = setTimeout(() => {
        if (serverEntry.pendingRequests.has(id)) {
          serverEntry.pendingRequests.delete(id);
          reject(new Error(`MCP request ${method} timed out after ${timeoutMs}ms`));
        }
      }, timeoutMs);

      serverEntry.pendingRequests.set(id, { resolve, reject, timer });

      const payload = JSON.stringify({
        jsonrpc: '2.0',
        id: id,
        method: method,
        params: params || {}
      }) + '\n';

      try {
        serverEntry.process.stdin.write(payload);
      } catch (e) {
        clearTimeout(timer);
        serverEntry.pendingRequests.delete(id);
        reject(e);
      }
    });
  }

  sendRpcNotification(serverEntry, method, params) {
    if (!serverEntry.process || serverEntry.process.killed) return;
    const payload = JSON.stringify({
      jsonrpc: '2.0',
      method: method,
      params: params || {}
    }) + '\n';
    try {
      serverEntry.process.stdin.write(payload);
    } catch (e) {}
  }

  /**
   * Invokes an MCP tool by its namespaced name
   */
  async callTool(toolName, args) {
    const meta = this.toolMap.get(toolName);
    if (!meta) {
      throw new Error(`Tool ${toolName} not found in MCP registry.`);
    }

    const serverEntry = this.servers.get(meta.serverName);
    if (!serverEntry || serverEntry.status !== 'connected') {
      throw new Error(`MCP server ${meta.serverName} is not connected.`);
    }

    const res = await this.sendRpcRequest(serverEntry, 'tools/call', {
      name: meta.originalName,
      arguments: args || {}
    });

    if (res && res.content) {
      if (Array.isArray(res.content)) {
        return res.content.map((c) => c.text || JSON.stringify(c)).join('\n');
      }
      return typeof res.content === 'string' ? res.content : JSON.stringify(res.content);
    }

    return JSON.stringify(res || 'Tool executed successfully');
  }

  getRegisteredTools() {
    const list = [];
    for (const [name, meta] of this.toolMap.entries()) {
      list.push({
        name: name,
        server: meta.serverName,
        description: meta.description,
        inputSchema: meta.inputSchema
      });
    }
    return list;
  }

  getServerStatuses() {
    const statuses = [];
    for (const [name, s] of this.servers.entries()) {
      statuses.push({
        name: name,
        status: s.status,
        toolCount: s.tools ? s.tools.length : 0
      });
    }
    return statuses;
  }

  shutdown() {
    for (const [name, s] of this.servers.entries()) {
      try {
        if (s.process && !s.process.killed) {
          s.process.kill();
        }
      } catch (e) {}
    }
    this.servers.clear();
    this.toolMap.clear();
  }
}

module.exports = { McpClient };
