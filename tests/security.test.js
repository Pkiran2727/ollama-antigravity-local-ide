const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { resolveWorkspacePath, isPathWithinRoot } = require('../security/workspacePath');
const { executeApprovedCommand } = require('../security/shellApproval');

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
  console.log('      M8VEN SECURITY & TOOL CONTAINMENT TEST SUITE');
  console.log('================================================================\n');

  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'm8ven-sec-test-'));
  const workspace = path.join(tmpBase, 'workspace');
  const outsideDir = path.join(tmpBase, 'outside');
  const siblingPrefixDir = path.join(tmpBase, 'workspace-other');

  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });
  fs.mkdirSync(siblingPrefixDir, { recursive: true });

  const insideFile = path.join(workspace, 'hello.txt');
  fs.writeFileSync(insideFile, 'hello world\nline 2\n', 'utf8');

  const outsideFile = path.join(outsideDir, 'secret.txt');
  fs.writeFileSync(outsideFile, 'top secret\n', 'utf8');

  const siblingFile = path.join(siblingPrefixDir, 'sibling.txt');
  fs.writeFileSync(siblingFile, 'sibling secret\n', 'utf8');

  const symlinkEscapeFile = path.join(workspace, 'escape-link.txt');
  fs.symlinkSync(outsideFile, symlinkEscapeFile);

  const symlinkEscapeDir = path.join(workspace, 'escape-dir');
  fs.symlinkSync(outsideDir, symlinkEscapeDir);

  console.log('[1/2] Workspace Path Containment Tests');

  await runTest('Allows valid workspace-relative path', () => {
    const resolved = resolveWorkspacePath(workspace, 'hello.txt');
    assert.strictEqual(resolved, fs.realpathSync(insideFile));
  });

  await runTest('Allows workspace root "."', () => {
    const resolved = resolveWorkspacePath(workspace, '.');
    assert.strictEqual(resolved, fs.realpathSync(workspace));
  });

  await runTest('Allows non-existent nested write target inside workspace', () => {
    const resolved = resolveWorkspacePath(workspace, 'nested/dir/newfile.txt');
    assert.strictEqual(resolved, path.join(fs.realpathSync(workspace), 'nested', 'dir', 'newfile.txt'));
  });

  await runTest('Rejects ../ parent-directory traversal', () => {
    assert.throws(() => resolveWorkspacePath(workspace, '../outside/secret.txt'), /Access denied/);
  });

  await runTest('Rejects prefix-match sibling directory traversal', () => {
    assert.throws(() => resolveWorkspacePath(workspace, '../workspace-other/sibling.txt'), /Access denied/);
    assert.strictEqual(isPathWithinRoot(workspace, siblingPrefixDir), false);
  });

  await runTest('Rejects absolute path outside workspace', () => {
    assert.throws(() => resolveWorkspacePath(workspace, outsideFile), /Access denied/);
  });

  await runTest('Rejects symlink file escaping workspace', () => {
    assert.throws(() => resolveWorkspacePath(workspace, 'escape-link.txt'), /Access denied/);
  });

  await runTest('Rejects write target inside symlinked directory escaping workspace', () => {
    assert.throws(() => resolveWorkspacePath(workspace, 'escape-dir/new-evil.txt'), /Access denied/);
  });

  await runTest('Rejects null-byte injection in path', () => {
    assert.throws(() => resolveWorkspacePath(workspace, 'hello.txt\0.png'), /Access denied/);
  });

  console.log('\n[2/2] Explicit Shell Command Approval Tests');

  await runTest('Denies execution when approval UI is unavailable', async () => {
    const res = await executeApprovedCommand({
      command: 'echo should-not-run',
      workspaceRoot: workspace,
      approvalHandler: undefined,
    });
    assert.strictEqual(res.denied, true);
    assert.ok(res.output.includes('Approval UI is unavailable'));
  });

  await runTest('Denies execution when user denies', async () => {
    const res = await executeApprovedCommand({
      command: 'echo should-not-run',
      workspaceRoot: workspace,
      approvalHandler: async () => false,
    });
    assert.strictEqual(res.denied, true);
    assert.ok(res.output.includes('User did not approve'));
  });

  await runTest('Denies execution when approval handler throws (cancellation)', async () => {
    const res = await executeApprovedCommand({
      command: 'echo should-not-run',
      workspaceRoot: workspace,
      approvalHandler: async () => {
        throw new Error('Cancelled');
      },
    });
    assert.strictEqual(res.denied, true);
  });

  await runTest('Denies execution when cwd is outside workspace', async () => {
    let prompted = false;
    const res = await executeApprovedCommand({
      command: 'echo should-not-run',
      workspaceRoot: workspace,
      cwd: '../outside',
      approvalHandler: async () => {
        prompted = true;
        return true;
      },
    });
    assert.strictEqual(res.denied, true);
    assert.strictEqual(prompted, false);
    assert.ok(res.output.includes('outside the authorized workspace'));
  });

  await runTest('Executes benign command when explicitly approved', async () => {
    let seenReq = null;
    const res = await executeApprovedCommand({
      command: 'node -e "console.log(1 + 1)"',
      workspaceRoot: workspace,
      approvalHandler: async (req) => {
        seenReq = req;
        return true;
      },
    });
    assert.strictEqual(res.denied, false);
    assert.strictEqual(seenReq.command, 'node -e "console.log(1 + 1)"');
    assert.strictEqual(seenReq.cwd, fs.realpathSync(workspace));
    assert.ok(res.output.includes('2'));
  });

  await runTest('Does not reuse approval for a subsequent command', async () => {
    let calls = 0;
    const handler = async () => {
      calls++;
      return calls === 1;
    };
    const first = await executeApprovedCommand({
      command: 'node -e "console.log(\'first\')"',
      workspaceRoot: workspace,
      approvalHandler: handler,
    });
    const second = await executeApprovedCommand({
      command: 'node -e "console.log(\'second\')"',
      workspaceRoot: workspace,
      approvalHandler: handler,
    });
    assert.strictEqual(first.denied, false);
    assert.strictEqual(second.denied, true);
    assert.strictEqual(calls, 2);
  });

  await runTest('Enforces command timeout', async () => {
    const res = await executeApprovedCommand({
      command: 'node -e "setTimeout(() => {}, 5000)"',
      workspaceRoot: workspace,
      timeoutMs: 200,
      approvalHandler: async () => true,
    });
    assert.strictEqual(res.denied, false);
    assert.ok(res.output.includes('[EXIT CODE]:'));
  });

  fs.rmSync(tmpBase, { recursive: true, force: true });

  console.log(`\n================================================================`);
  console.log(`  SECURITY TESTS: ${passed}/${passed + failed} PASSED`);
  console.log(`================================================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
