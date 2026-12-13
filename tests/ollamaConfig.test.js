const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const {
  DEFAULT_OLLAMA_BASE_URL,
  NON_LOOPBACK_WARNING,
  normalizeRequestHostname,
  resolveModelSelection,
  validateAndNormalizeOllamaUrl,
  loadOllamaConfig,
  saveOllamaConfig,
  resetOllamaConfig,
  testOllamaConnection,
} = require('../config/ollamaConfig');
const { OllamaStreamRegistry } = require('../config/streamManager');

let passed = 0;
let failed = 0;

async function runTest(name, fn) {
  try {
    await fn();
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ FAIL: ${name}`);
    console.error(`    ${err.stack || err.message}`);
    failed++;
  }
}

async function main() {
  console.log('\n================================================================');
  console.log('      CONFIGURABLE OLLAMA SERVER & CONNECTION TEST SUITE');
  console.log('================================================================\n');

  console.log('[1/3] URL Validation & Normalization Tests');

  await runTest('Accepts default localhost URL (127.0.0.1:11434)', () => {
    const r = validateAndNormalizeOllamaUrl('http://127.0.0.1:11434');
    assert.strictEqual(r.valid, true);
    assert.strictEqual(r.normalizedUrl, 'http://127.0.0.1:11434');
    assert.strictEqual(r.isLoopback, true);
    assert.strictEqual(r.warning, null);
  });

  await runTest('Accepts localhost without port and with port', () => {
    const r = validateAndNormalizeOllamaUrl('http://localhost:11434');
    assert.strictEqual(r.valid, true);
    assert.strictEqual(r.isLoopback, true);
  });

  await runTest('Accepts private LAN IP with port and returns non-loopback warning', () => {
    const r = validateAndNormalizeOllamaUrl('http://192.168.1.50:11434');
    assert.strictEqual(r.valid, true);
    assert.strictEqual(r.normalizedUrl, 'http://192.168.1.50:11434');
    assert.strictEqual(r.isLoopback, false);
    assert.strictEqual(r.warning, NON_LOOPBACK_WARNING);
  });

  await runTest('Accepts hostname with port', () => {
    const r = validateAndNormalizeOllamaUrl('http://my-ollama-server:11434');
    assert.strictEqual(r.valid, true);
    assert.strictEqual(r.normalizedUrl, 'http://my-ollama-server:11434');
    assert.strictEqual(r.isLoopback, false);
  });

  await runTest('Accepts HTTPS endpoint', () => {
    const r = validateAndNormalizeOllamaUrl('https://ollama.internal:8443');
    assert.strictEqual(r.valid, true);
    assert.strictEqual(r.normalizedUrl, 'https://ollama.internal:8443');
  });

  await runTest('Accepts IPv6 loopback endpoint', () => {
    const r = validateAndNormalizeOllamaUrl('http://[::1]:11434');
    assert.strictEqual(r.valid, true);
    assert.strictEqual(r.normalizedUrl, 'http://[::1]:11434');
    assert.strictEqual(r.isLoopback, true);
  });

  await runTest('Normalizes missing scheme (192.168.1.50:11434 -> http://192.168.1.50:11434)', () => {
    const r = validateAndNormalizeOllamaUrl('192.168.1.50:11434');
    assert.strictEqual(r.valid, true);
    assert.strictEqual(r.normalizedUrl, 'http://192.168.1.50:11434');
  });

  await runTest('Normalizes trailing slashes and /api suffix', () => {
    const r1 = validateAndNormalizeOllamaUrl('http://127.0.0.1:11434///');
    const r2 = validateAndNormalizeOllamaUrl('http://127.0.0.1:11434/api/');
    assert.strictEqual(r1.valid, true);
    assert.strictEqual(r1.normalizedUrl, 'http://127.0.0.1:11434');
    assert.strictEqual(r2.valid, true);
    assert.strictEqual(r2.normalizedUrl, 'http://127.0.0.1:11434');
  });

  await runTest('Rejects empty or invalid URL', () => {
    assert.strictEqual(validateAndNormalizeOllamaUrl('').valid, false);
    assert.strictEqual(validateAndNormalizeOllamaUrl('   ').valid, false);
    assert.strictEqual(validateAndNormalizeOllamaUrl('http://').valid, false);
  });

  await runTest('Rejects unsupported protocol', () => {
    assert.strictEqual(validateAndNormalizeOllamaUrl('ftp://127.0.0.1:11434').valid, false);
    assert.strictEqual(validateAndNormalizeOllamaUrl('javascript:alert(1)').valid, false);
  });

  await runTest('Rejects embedded credentials', () => {
    assert.strictEqual(validateAndNormalizeOllamaUrl('http://user:pass@127.0.0.1:11434').valid, false);
  });

  await runTest('Rejects invalid port', () => {
    assert.strictEqual(validateAndNormalizeOllamaUrl('http://127.0.0.1:99999').valid, false);
  });

  await runTest('Rejects query strings and fragments', () => {
    assert.strictEqual(validateAndNormalizeOllamaUrl('http://127.0.0.1:11434?foo=bar').valid, false);
    assert.strictEqual(validateAndNormalizeOllamaUrl('http://127.0.0.1:11434#frag').valid, false);
  });

  await runTest('Rejects bind-all addresses (0.0.0.0 and ::)', () => {
    assert.strictEqual(validateAndNormalizeOllamaUrl('http://0.0.0.0:11434').valid, false);
    assert.strictEqual(validateAndNormalizeOllamaUrl('0.0.0.0:11434').valid, false);
    assert.strictEqual(validateAndNormalizeOllamaUrl('http://[::]:11434').valid, false);
  });

  console.log('\n[2/3] Persistent Configuration Tests');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-ollama-cfg-'));
  const cfgPath = path.join(tmpDir, 'ollama-config.json');

  await runTest('Returns default config when file does not exist', () => {
    const cfg = loadOllamaConfig(cfgPath);
    assert.strictEqual(cfg.ollamaBaseUrl, DEFAULT_OLLAMA_BASE_URL);
    assert.strictEqual(cfg.selectedModel, '');
  });

  await runTest('Saves and reloads configuration across restarts while preserving unrelated keys', () => {
    fs.writeFileSync(cfgPath, JSON.stringify({ unrelatedSetting: 'keep-me' }), 'utf8');
    saveOllamaConfig({ ollamaBaseUrl: '192.168.1.50:11434', selectedModel: 'custom-model:7b' }, cfgPath);
    const reloaded = loadOllamaConfig(cfgPath);
    assert.strictEqual(reloaded.ollamaBaseUrl, 'http://192.168.1.50:11434');
    assert.strictEqual(reloaded.selectedModel, 'custom-model:7b');
    assert.strictEqual(reloaded.unrelatedSetting, 'keep-me');
  });

  await runTest('Resets to default configuration while preserving unrelated keys', () => {
    const reset = resetOllamaConfig(cfgPath);
    assert.strictEqual(reset.ollamaBaseUrl, DEFAULT_OLLAMA_BASE_URL);
    assert.strictEqual(reset.selectedModel, '');
    assert.strictEqual(reset.unrelatedSetting, 'keep-me');
  });

  await runTest('Ignores server-bind OLLAMA_HOST=0.0.0.0:11434 and honors ANTIGRAVITY_OLLAMA_BASE_URL on first run', () => {
    const firstRunPath = path.join(tmpDir, 'first-run-config.json');
    const prevOllamaHost = process.env.OLLAMA_HOST;
    const prevClientEnv = process.env.ANTIGRAVITY_OLLAMA_BASE_URL;
    try {
      process.env.OLLAMA_HOST = '0.0.0.0:11434';
      process.env.ANTIGRAVITY_OLLAMA_BASE_URL = 'http://192.168.1.77:11434';
      const cfg = loadOllamaConfig(firstRunPath);
      assert.strictEqual(cfg.ollamaBaseUrl, 'http://192.168.1.77:11434');

      // Generated default file with isUserConfigured: false must not override ANTIGRAVITY_OLLAMA_BASE_URL
      fs.writeFileSync(firstRunPath, JSON.stringify({ ollamaBaseUrl: DEFAULT_OLLAMA_BASE_URL, isUserConfigured: false }), 'utf8');
      const cfgWithGeneratedDefault = loadOllamaConfig(firstRunPath);
      assert.strictEqual(cfgWithGeneratedDefault.ollamaBaseUrl, 'http://192.168.1.77:11434');

      // Explicitly saved configuration overrides ANTIGRAVITY_OLLAMA_BASE_URL
      saveOllamaConfig({ ollamaBaseUrl: 'http://192.168.1.88:11434', selectedModel: 'custom:latest' }, firstRunPath);
      const cfgExplicit = loadOllamaConfig(firstRunPath);
      assert.strictEqual(cfgExplicit.ollamaBaseUrl, 'http://192.168.1.88:11434');
      assert.strictEqual(cfgExplicit.selectedModel, 'custom:latest');
    } finally {
      if (prevOllamaHost === undefined) delete process.env.OLLAMA_HOST;
      else process.env.OLLAMA_HOST = prevOllamaHost;
      if (prevClientEnv === undefined) delete process.env.ANTIGRAVITY_OLLAMA_BASE_URL;
      else process.env.ANTIGRAVITY_OLLAMA_BASE_URL = prevClientEnv;
    }
  });

  console.log('\n[3/3] Mocked Connection & Model Discovery Tests');

  await runTest('Discovers multiple models on connected server', async () => {
    const mockFetch = async (url) => {
      assert.strictEqual(url, 'http://192.168.1.50:11434/api/tags');
      return {
        ok: true,
        status: 200,
        json: async () => ({ models: [{ name: 'model-a:latest' }, { name: 'model-b:7b' }] }),
      };
    };
    const res = await testOllamaConnection('192.168.1.50:11434', { fetchFn: mockFetch });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.status, 'Connected');
    assert.strictEqual(res.modelCount, 2);
    assert.strictEqual(res.isLoopback, false);
    assert.strictEqual(res.warning, NON_LOOPBACK_WARNING);
  });

  await runTest('Reports "No models installed" when server returns empty model list', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ models: [] }),
    });
    const res = await testOllamaConnection('http://127.0.0.1:11434', { fetchFn: mockFetch });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.status, 'No models installed');
    assert.strictEqual(res.modelCount, 0);
  });

  await runTest('Reports "Server unavailable" on network failure', async () => {
    const mockFetch = async () => {
      throw new Error('connect ECONNREFUSED');
    };
    const res = await testOllamaConnection('http://127.0.0.1:11434', { fetchFn: mockFetch });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 'Server unavailable');
  });

  await runTest('Reports "Request timed out" on timeout/abort', async () => {
    const mockFetch = async (_url, init) =>
      new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    const res = await testOllamaConnection('http://127.0.0.1:11434', { fetchFn: mockFetch, timeoutMs: 50 });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 'Request timed out');
  });

  await runTest('Reports "Invalid URL" without making network call', async () => {
    let called = false;
    const res = await testOllamaConnection('ftp://bad-host', {
      fetchFn: async () => {
        called = true;
      },
    });
    assert.strictEqual(called, false);
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 'Invalid URL');
  });

  console.log('\n[4/6] IPv6 HTTP Request Construction & Live Loopback Test');

  await runTest('normalizeRequestHostname strips brackets for IPv6 and preserves IPv4/hostnames', () => {
    assert.strictEqual(normalizeRequestHostname(new URL('http://[::1]:11434').hostname), '::1');
    assert.strictEqual(normalizeRequestHostname(new URL('http://[fd00::1]:11434').hostname), 'fd00::1');
    assert.strictEqual(normalizeRequestHostname(new URL('http://127.0.0.1:11434').hostname), '127.0.0.1');
    assert.strictEqual(normalizeRequestHostname(new URL('http://my-ollama-server:11434').hostname), 'my-ollama-server');
  });

  await runTest('Executes real http.request against IPv6 [::1] using normalized hostname', async () => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise((resolve) => server.listen(0, '::1', resolve));
    const { port } = server.address();
    try {
      const url = new URL(`http://[::1]:${port}/api/tags`);
      const body = await new Promise((resolve, reject) => {
        const req = http.request(
          {
            hostname: normalizeRequestHostname(url.hostname),
            port: url.port,
            path: url.pathname,
            method: 'GET',
          },
          (res) => {
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => resolve(data));
          }
        );
        req.on('error', reject);
        req.end();
      });
      assert.strictEqual(JSON.parse(body).ok, true);
    } finally {
      server.close();
    }
  });

  console.log('\n[5/6] Model Selector Behavior Tests');

  await runTest('Preserves previous model when available on server', () => {
    const res = resolveModelSelection([{ name: 'alpha:7b' }, { name: 'beta:14b' }], 'beta:14b');
    assert.strictEqual(res.selectedModel, 'beta:14b');
    assert.strictEqual(res.missingModelWarning, null);
  });

  await runTest('Does not auto-select first model when previous model is missing', () => {
    const res = resolveModelSelection([{ name: 'alpha:7b' }, { name: 'beta:14b' }], 'removed-model:latest');
    assert.strictEqual(res.selectedModel, '');
    assert.strictEqual(res.placeholder, '-- Select a model --');
    assert.ok(res.missingModelWarning.includes('removed-model:latest'));
  });

  await runTest('Does not auto-select first model when no model was previously selected', () => {
    const res = resolveModelSelection([{ name: 'alpha:7b' }], '');
    assert.strictEqual(res.selectedModel, '');
    assert.strictEqual(res.placeholder, '-- Select a model --');
    assert.strictEqual(res.missingModelWarning, null);
  });

  await runTest('Handles empty model list safely', () => {
    const res = resolveModelSelection([], 'alpha:7b');
    assert.strictEqual(res.selectedModel, '');
    assert.strictEqual(res.placeholder, '-- No models installed --');
    assert.ok(res.missingModelWarning.includes('no models are installed'));
  });

  console.log('\n[6/6] Stream Cancellation & Inactivity Timeout Tests');

  await runTest('Cancels stream only for originating sender and destroys HTTP request', () => {
    const reg = new OllamaStreamRegistry(5000);
    let destroyed = false;
    reg.register('req-1', 101, { destroy: () => { destroyed = true; } });
    const unauth = reg.cancel('req-1', 999);
    assert.strictEqual(unauth.cancelled, false);
    assert.strictEqual(destroyed, false);

    const auth = reg.cancel('req-1', 101);
    assert.strictEqual(auth.cancelled, true);
    assert.strictEqual(destroyed, true);
    assert.strictEqual(reg.streams.has('req-1'), false);
  });

  await runTest('Inactivity timeout resets when data arrives and fires when idle', async () => {
    const reg = new OllamaStreamRegistry(60);
    let timedOut = false;
    let destroyed = false;
    reg.register('req-2', 101, { destroy: () => { destroyed = true; } }, () => { timedOut = true; });
    await new Promise((r) => setTimeout(r, 35));
    reg.touch('req-2');
    await new Promise((r) => setTimeout(r, 35));
    assert.strictEqual(timedOut, false);
    assert.strictEqual(destroyed, false);

    await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(timedOut, true);
    assert.strictEqual(destroyed, true);
  });

  await runTest('cancelAllForSender cleans up all streams on window destruction', () => {
    const reg = new OllamaStreamRegistry(5000);
    let d1 = false;
    let d2 = false;
    reg.register('r1', 55, { destroy: () => { d1 = true; } });
    reg.register('r2', 55, { destroy: () => { d2 = true; } });
    const count = reg.cancelAllForSender(55);
    assert.strictEqual(count, 2);
    assert.strictEqual(d1 && d2, true);
  });

  await runTest('TypeScript resolveAuthoritativeOllamaConfig enforces shared config > env > one-time VS Code migration', () => {
    const tsOutDir = path.join(tmpDir, 'ts-out');
    const tscBin = path.join(__dirname, '..', 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc');
    execFileSync(tscBin, ['src/config/ollamaConfig.ts', '--outDir', tsOutDir, '--module', 'commonjs', '--target', 'ES2022', '--strict'], {
      cwd: path.join(__dirname, '..'),
    });
    const tsCfg = require(path.join(tsOutDir, 'ollamaConfig.js'));

    const sharedPath = path.join(tmpDir, 'ts-shared.json');
    const prevEnv = process.env.ANTIGRAVITY_OLLAMA_BASE_URL;
    try {
      delete process.env.ANTIGRAVITY_OLLAMA_BASE_URL;
      // 1. One-time migration when shared file does not exist
      const migrated = tsCfg.resolveAuthoritativeOllamaConfig('http://192.168.1.60:11434', 'legacy-model:7b', sharedPath);
      assert.strictEqual(migrated.ollamaBaseUrl, 'http://192.168.1.60:11434');
      assert.strictEqual(migrated.selectedModel, 'legacy-model:7b');

      // 2. Old VS Code setting must NEVER override explicitly saved shared configuration
      saveOllamaConfig({ ollamaBaseUrl: 'http://192.168.1.99:11434', selectedModel: 'new-model:14b' }, sharedPath);
      const authoritative = tsCfg.resolveAuthoritativeOllamaConfig('http://192.168.1.60:11434', 'legacy-model:7b', sharedPath);
      assert.strictEqual(authoritative.ollamaBaseUrl, 'http://192.168.1.99:11434');
      assert.strictEqual(authoritative.selectedModel, 'new-model:14b');
    } finally {
      if (prevEnv === undefined) delete process.env.ANTIGRAVITY_OLLAMA_BASE_URL;
      else process.env.ANTIGRAVITY_OLLAMA_BASE_URL = prevEnv;
    }
  });

  fs.rmSync(tmpDir, { recursive: true, force: true });

  console.log(`\n================================================================`);
  console.log(`  OLLAMA CONFIG & CONNECTION TESTS: ${passed}/${passed + failed} PASSED`);
  console.log(`================================================================\n`);

  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
