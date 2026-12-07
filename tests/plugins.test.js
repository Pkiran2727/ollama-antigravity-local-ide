const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const pluginManager = require('../antigravity-source/extensions/antigravity-cascade/pluginManager');

let passed = 0;
let failed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ FAIL: ${name}`);
    console.error(`    ${err.stack || err.message}`);
    failed++;
  }
}

console.log('\n================================================================');
console.log('      PLUGIN MANAGER & MCP INSTALL/AUTH TEST SUITE');
console.log('================================================================\n');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-plugin-test-'));
const cfgPath = path.join(tmpDir, 'mcp_config.json');

runTest('Catalog contains Canva, Firebase, GitHub, Gmail, Drive, Postgres, Docker', () => {
  const ids = pluginManager.PLUGIN_CATALOG.map((p) => p.id);
  for (const reqId of ['canva', 'firebase', 'github', 'gmail', 'gdrive', 'postgres', 'docker']) {
    assert.ok(ids.includes(reqId), `Missing plugin ${reqId}`);
  }
});

runTest('Installs Canva MCP server into mcp_config.json with token', () => {
  const canva = pluginManager.PLUGIN_CATALOG.find((p) => p.id === 'canva');
  const ok = pluginManager.upsertPluginInMcpConfig(canva, cfgPath, 'canva_tok_123');
  assert.strictEqual(ok, true);
  const saved = pluginManager.readMcpConfig(cfgPath);
  assert.strictEqual(saved.mcpServers.canva.command, 'npx');
  assert.deepStrictEqual(saved.mcpServers.canva.args, ['-y', 'mcp-remote', 'https://mcp.canva.com/mcp']);
  assert.strictEqual(saved.mcpServers.canva.env.CANVA_ACCESS_TOKEN, 'canva_tok_123');
});

runTest('Installs PostgreSQL MCP server with connection URL arg', () => {
  const pg = pluginManager.PLUGIN_CATALOG.find((p) => p.id === 'postgres');
  const ok = pluginManager.upsertPluginInMcpConfig(pg, cfgPath, 'postgresql://localhost:5432/mydb');
  assert.strictEqual(ok, true);
  const saved = pluginManager.readMcpConfig(cfgPath);
  assert.ok(saved.mcpServers.postgres.args.includes('postgresql://localhost:5432/mydb'));
});

runTest('Uninstalls plugin from mcp_config.json cleanly', () => {
  const removed = pluginManager.removePluginFromMcpConfig('canva', cfgPath);
  assert.strictEqual(removed, true);
  const saved = pluginManager.readMcpConfig(cfgPath);
  assert.strictEqual(saved.mcpServers.canva, undefined);
  assert.ok(saved.mcpServers.postgres);
});

fs.rmSync(tmpDir, { recursive: true, force: true });

console.log(`\n================================================================`);
console.log(`  PLUGIN TESTS: ${passed}/${passed + failed} PASSED`);
console.log(`================================================================\n`);

if (failed > 0) process.exit(1);
