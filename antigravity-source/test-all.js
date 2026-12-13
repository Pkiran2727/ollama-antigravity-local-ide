/**
 * Comprehensive Automated Test Suite for Antigravity Cascade
 * Tests:
 * 1. Syntax & File Integrity
 * 2. jsonRepair (Fault-tolerant JSON parser & regex fallback)
 * 3. codebaseIndexer (Workspace indexing, symbol extraction, search ranking)
 * 4. rulesLoader (GEMINI.md, AGENTS.md, rules directory discovery)
 * 5. skillsLoader (Skills discovery, YAML parsing, progressive disclosure, getSkillContent)
 * 6. mcpClient (JSON-RPC 2.0 Stdio handshake, tool listing, tool invocation, lifecycle)
 * 7. diffManager (AntigravityDiffProvider virtual content retrieval)
 * 8. Distro Synchronization Parity (Linux & Windows distros hash match)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

// Color helpers
const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';
const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;
const failures = [];

function assert(condition, testName, details = '') {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ${GREEN}✓ PASS:${RESET} ${testName}`);
  } else {
    failedTests++;
    console.log(`  ${RED}✗ FAIL:${RESET} ${testName} ${details ? '(' + details + ')' : ''}`);
    failures.push({ testName, details });
  }
}

async function runAllTests() {
  console.log(`\n${BOLD}${CYAN}================================================================${RESET}`);
  console.log(`${BOLD}${CYAN}      ANTIGRAVITY CASCADE - COMPREHENSIVE TEST SUITE           ${RESET}`);
  console.log(`${BOLD}${CYAN}================================================================${RESET}\n`);

  const extDir = path.resolve(__dirname, 'extensions/antigravity-cascade');
  const rootDir = path.resolve(__dirname, '..');

  // ==========================================
  // SUITE 1: SYNTAX & FILE INTEGRITY
  // ==========================================
  console.log(`${BOLD}[1/8] Syntax & File Integrity Verification${RESET}`);
  const filesToCheck = [
    'extension.js',
    'codebaseIndexer.js',
    'diffManager.js',
    'jsonRepair.js',
    'mcpClient.js',
    'ollamaConfig.js',
    'rulesLoader.js',
    'skillsLoader.js',
    'media/cascade.js',
    'media/cascade.css'
  ];

  for (const f of filesToCheck) {
    const fullPath = path.join(extDir, f);
    assert(fs.existsSync(fullPath), `File exists: ${f}`);
    if (f.endsWith('.js')) {
      try {
        execSync(`node -c "${fullPath}"`, { stdio: 'pipe' });
        assert(true, `JS Syntax valid: ${f}`);
      } catch (err) {
        assert(false, `JS Syntax valid: ${f}`, err.message);
      }
    }
  }

  // Check package.json
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(extDir, 'package.json'), 'utf8'));
    assert(pkg.name === 'antigravity-cascade', 'package.json valid name');
    assert(Array.isArray(pkg.contributes.commands), 'package.json contributes commands array');
    const expectedCmds = [
      'antigravity.selectModel',
      'antigravity.inlineEdit',
      'antigravity.toggleAutocomplete',
      'antigravity.newChat',
      'antigravity.reindexCodebase',
      'antigravity.reloadMcp',
      'antigravity.listMcpTools',
      'antigravity.reviewDiff'
    ];
    for (const cmd of expectedCmds) {
      const found = pkg.contributes.commands.some(c => c.command === cmd);
      assert(found, `Command registered in package.json: ${cmd}`);
    }
  } catch (err) {
    assert(false, 'package.json parsed successfully', err.message);
  }

  // ==========================================
  // SUITE 2: JSON REPAIR (Local LLM Resilience)
  // ==========================================
  console.log(`\n${BOLD}[2/8] jsonRepair Engine Tests${RESET}`);
  const { repairAndParseJson, repairToolCallJson } = require(path.join(extDir, 'jsonRepair.js'));

  // Test 2.1: Valid JSON
  const res1 = repairAndParseJson('{"name": "test", "value": 123}');
  assert(res1 && res1.name === 'test' && res1.value === 123, 'Valid JSON parsed intact');

  // Test 2.2: Markdown code blocks
  const res2 = repairAndParseJson('```json\n{"action": "search", "query": "hello"}\n```');
  assert(res2 && res2.action === 'search' && res2.query === 'hello', 'JSON in markdown code blocks stripped and parsed');

  // Test 2.3: Trailing commas
  const res3 = repairAndParseJson('{"items": [1, 2, 3,], "active": true, }');
  assert(res3 && res3.items.length === 3 && res3.active === true, 'Trailing commas repaired in objects and arrays');

  // Test 2.4: Single-quoted JSON
  const res4 = repairAndParseJson("{'tool': 'list_dir', 'args': {'path': '/workspace'}}");
  assert(res4 && res4.tool === 'list_dir' && res4.args.path === '/workspace', 'Single-quoted JSON normalized and parsed');

  // Test 2.5: Unescaped newlines inside strings
  const res5 = repairAndParseJson('{"thought": "line 1\nline 2", "code": "def foo():\n  return 1"}');
  assert(res5 && res5.thought.includes('line 1') && res5.code.includes('def foo'), 'Multiline unescaped strings in JSON handled');

  // Test 2.6: repairToolCallJson with tool calls wrapper
  const toolCallRaw = '```json\n{"tool": "run_command", "arguments": {"command": "npm test", "cwd": "./",}}\n```';
  const toolCallRes = repairToolCallJson(toolCallRaw);
  assert(toolCallRes && toolCallRes.tool === 'run_command' && (toolCallRes.args || toolCallRes.arguments).command === 'npm test', 'repairToolCallJson tool extraction succeeds');

  // Test 2.7: Regex fallback when JSON is broken with conversational prefix
  const conversationalBreak = 'I will execute the following tool for you:\n{"tool": "read_file", "arguments": {"path": "main.js"}}\nHope this helps!';
  const toolCallFallback = repairToolCallJson(conversationalBreak);
  assert(toolCallFallback && toolCallFallback.tool === 'read_file' && (toolCallFallback.args || toolCallFallback.arguments).path === 'main.js', 'Regex fallback parses tool call with conversational preamble');

  // ==========================================
  // SUITE 3: CODEBASE INDEXER & SEARCH
  // ==========================================
  console.log(`\n${BOLD}[3/8] CodebaseIndexer Tests${RESET}`);
  const { CodebaseIndexer } = require(path.join(extDir, 'codebaseIndexer.js'));
  const indexer = new CodebaseIndexer();

  const startTime = Date.now();
  const fileCount = await indexer.indexWorkspace(rootDir);
  const elapsed = Date.now() - startTime;

  assert(fileCount > 50, `Indexed codebase successfully: ${fileCount} files scanned in ${elapsed}ms`);
  assert(indexer.totalIndexed === fileCount, 'totalIndexed matches returned count');

  // Test symbol search
  const searchResults = indexer.search('Indexer');
  assert(searchResults.length > 0, `Search query 'Indexer' returned ${searchResults.length} relevant files`);
  const topResult = searchResults[0];
  assert(topResult.name.includes('codebaseIndexer') || topResult.relPath.includes('codebaseIndexer'), `Top search result found codebaseIndexer: ${topResult.relPath}`);

  // Test multi-term search
  const multiSearch = indexer.search('json repair parse');
  assert(multiSearch.length > 0, `Multi-term search returned ${multiSearch.length} results`);

  // ==========================================
  // SUITE 4: RULES LOADER (GEMINI.md / AGENTS.md)
  // ==========================================
  console.log(`\n${BOLD}[4/8] RulesLoader Tests${RESET}`);
  const { RulesLoader } = require(path.join(extDir, 'rulesLoader.js'));
  const rulesLoader = new RulesLoader();

  const loadedRules = rulesLoader.loadRules(rootDir);
  assert(Array.isArray(loadedRules), 'loadRules returns an array');
  const rulesPrompt = rulesLoader.formatRulesForPrompt();
  assert(typeof rulesPrompt === 'string', 'formatRulesForPrompt returns formatted string');
  console.log(`    Discovered rules count: ${loadedRules.length}`);

  // ==========================================
  // SUITE 5: SKILLS PROGRESSIVE DISCLOSURE
  // ==========================================
  console.log(`\n${BOLD}[5/8] SkillsLoader Tests${RESET}`);
  const { SkillsLoader } = require(path.join(extDir, 'skillsLoader.js'));
  const skillsLoader = new SkillsLoader();

  const skillsCount = skillsLoader.loadSkills(rootDir);
  assert(skillsCount > 0, `Skills loaded successfully: ${skillsCount} skills discovered`);

  const catalogPrompt = skillsLoader.formatCatalogForPrompt();
  assert(catalogPrompt.includes('Available Antigravity Skills'), 'Skills catalog header present in prompt');
  assert(catalogPrompt.includes('read_skill'), 'read_skill instruction present in progressive disclosure prompt');

  // Test reading a known skill
  const skillNames = skillsLoader.listSkillNames();
  assert(skillNames.length > 0, `listSkillNames returns ${skillNames.length} names`);
  if (skillNames.length > 0) {
    const testSkillName = skillNames[0];
    const skillContent = skillsLoader.getSkillContent(testSkillName);
    assert(skillContent && skillContent.length > 20, `getSkillContent("${testSkillName}") retrieved full runbook (${skillContent.length} chars)`);
  }

  // Test non-existent skill
  const missingSkill = skillsLoader.getSkillContent('non_existent_skill_xyz_123');
  assert(missingSkill === null, 'Non-existent skill returns null gracefully');

  // ==========================================
  // SUITE 6: MCP CLIENT (JSON-RPC 2.0 Stdio)
  // ==========================================
  console.log(`\n${BOLD}[6/8] McpClient (Stdio JSON-RPC 2.0 Handshake & Execution)${RESET}`);
  const { McpClient } = require(path.join(extDir, 'mcpClient.js'));

  // Create a standalone mock MCP server for testing standard JSON-RPC 2.0
  const mockServerScript = path.join(__dirname, 'mock-mcp-server.js');
  fs.writeFileSync(mockServerScript, `
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });

rl.on('line', (line) => {
  try {
    const req = JSON.parse(line.trim());
    if (req.method === 'initialize') {
      const resp = {
        jsonrpc: '2.0',
        id: req.id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'test-mcp-server', version: '1.0.0' }
        }
      };
      process.stdout.write(JSON.stringify(resp) + '\\n');
    } else if (req.method === 'notifications/initialized') {
      // acknowledged
    } else if (req.method === 'tools/list') {
      const resp = {
        jsonrpc: '2.0',
        id: req.id,
        result: {
          tools: [
            {
              name: 'echo_message',
              description: 'Echo back message with timestamp',
              inputSchema: {
                type: 'object',
                properties: { message: { type: 'string' } },
                required: ['message']
              }
            },
            {
              name: 'calculate_sum',
              description: 'Compute sum of two numbers',
              inputSchema: {
                type: 'object',
                properties: {
                  a: { type: 'number' },
                  b: { type: 'number' }
                },
                required: ['a', 'b']
              }
            }
          ]
        }
      };
      process.stdout.write(JSON.stringify(resp) + '\\n');
    } else if (req.method === 'tools/call') {
      const { name, arguments: args } = req.params;
      let content = [];
      if (name === 'echo_message') {
        content = [{ type: 'text', text: 'ECHO: ' + args.message }];
      } else if (name === 'calculate_sum') {
        content = [{ type: 'text', text: 'RESULT: ' + (args.a + args.b) }];
      }
      const resp = {
        jsonrpc: '2.0',
        id: req.id,
        result: { content }
      };
      process.stdout.write(JSON.stringify(resp) + '\\n');
    }
  } catch (e) {}
});
  `);

  const mcpClient = new McpClient();
  await mcpClient.startStdioServer('mockServer', {
    command: 'node',
    args: [mockServerScript],
    cwd: __dirname
  }, __dirname);

  const registeredTools = mcpClient.getRegisteredTools();
  assert(registeredTools.length === 2, `McpClient negotiated handshake and discovered ${registeredTools.length} tools`);

  const echoTool = registeredTools.find(t => t.name === 'mcp_mockServer_echo_message');
  assert(!!echoTool, 'Namespaced tool registered: mcp_mockServer_echo_message');

  // Test tool execution
  const toolResult1 = await mcpClient.callTool('mcp_mockServer_echo_message', { message: 'Hello Antigravity Local!' });
  assert(toolResult1 && toolResult1.includes('ECHO: Hello Antigravity Local!'), `Tool call result matched: ${toolResult1}`);

  const toolResult2 = await mcpClient.callTool('mcp_mockServer_calculate_sum', { a: 25, b: 17 });
  assert(toolResult2 && toolResult2.includes('RESULT: 42'), `Sum tool result matched: ${toolResult2}`);

  // Test Server statuses
  const statuses = mcpClient.getServerStatuses();
  assert(statuses.length === 1 && statuses[0].status === 'connected', 'Server status correctly reported as connected');

  // Test Shutdown
  mcpClient.shutdown();
  assert(mcpClient.servers.size === 0 && mcpClient.toolMap.size === 0, 'All MCP servers cleanly shut down');

  // Cleanup mock script
  try { fs.unlinkSync(mockServerScript); } catch (e) {}

  // ==========================================
  // SUITE 7: DIFF MANAGER & VIRTUAL PROVIDER
  // ==========================================
  console.log(`\n${BOLD}[7/8] DiffManager & AntigravityDiffProvider Tests${RESET}`);
  const { AntigravityDiffProvider, pendingDiffs } = require(path.join(extDir, 'diffManager.js'));
  const provider = new AntigravityDiffProvider();

  // Test provider with stored diff
  const testDiffId = `test-diff-${Date.now()}`;
  pendingDiffs.set(testDiffId, {
    proposedContent: 'console.log("Antigravity Diff Proposed Content");'
  });

  const mockUri = { authority: testDiffId, path: '' };
  const retrievedContent = provider.provideTextDocumentContent(mockUri);
  assert(retrievedContent.includes('Antigravity Diff Proposed Content'), 'AntigravityDiffProvider retrieves proposed content by authority');

  pendingDiffs.delete(testDiffId);
  const emptyContent = provider.provideTextDocumentContent(mockUri);
  assert(emptyContent === '', 'AntigravityDiffProvider returns empty string after diff cleanup');

  // ==========================================
  // SUITE 8: DISTRO SYNCHRONIZATION PARITY
  // ==========================================
  console.log(`\n${BOLD}[8/8] Distro Parity Verification (Linux vs Windows Packages)${RESET}`);
  const linuxDir = path.join(rootDir, 'ollama-antigravity-linux/resources/app/extensions/antigravity-cascade');
  const winDir = path.join(rootDir, 'ollama-antigravity-windows/resources/app/extensions/antigravity-cascade');

  const criticalFiles = [
    'extension.js',
    'codebaseIndexer.js',
    'diffManager.js',
    'jsonRepair.js',
    'mcpClient.js',
    'ollamaConfig.js',
    'rulesLoader.js',
    'skillsLoader.js',
    'media/cascade.js',
    'media/cascade.css'
  ];

  function getFileHash(filepath) {
    if (!fs.existsSync(filepath)) return null;
    const content = fs.readFileSync(filepath);
    return crypto.createHash('sha256').update(content).digest('hex');
  }

  for (const cf of criticalFiles) {
    const srcHash = getFileHash(path.join(extDir, cf));
    const linHash = getFileHash(path.join(linuxDir, cf));
    const winHash = getFileHash(path.join(winDir, cf));

    assert(srcHash !== null, `Source file exists: ${cf}`);
    assert(srcHash === linHash, `Linux distro parity matches source: ${cf}`);
    assert(srcHash === winHash, `Windows distro parity matches source: ${cf}`);
  }

  // ==========================================
  // SUMMARY
  // ==========================================
  console.log(`\n${BOLD}================================================================${RESET}`);
  if (failedTests === 0) {
    console.log(`${BOLD}${GREEN}  ALL ${passedTests}/${totalTests} TESTS PASSED SUCCESSFULLY! 🚀${RESET}`);
  } else {
    console.log(`${BOLD}${RED}  ${failedTests}/${totalTests} TESTS FAILED!${RESET}`);
    for (const fail of failures) {
      console.log(`  - ${fail.testName}: ${fail.details}`);
    }
  }
  console.log(`${BOLD}================================================================${RESET}\n`);

  return failedTests === 0;
}

runAllTests().then(success => {
  process.exit(success ? 0 : 1);
}).catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
