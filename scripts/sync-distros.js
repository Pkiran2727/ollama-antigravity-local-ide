#!/usr/bin/env node
/**
 * Synchronizes the authoritative Antigravity Cascade extension files from
 * `antigravity-source/extensions/antigravity-cascade/` into the pre-built
 * Linux and Windows distribution directories.
 */
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const sourceDir = path.join(rootDir, 'antigravity-source', 'extensions', 'antigravity-cascade');

const distroTargets = [
  {
    name: 'linux',
    dir: path.join(rootDir, 'ollama-antigravity-linux', 'resources', 'app', 'extensions', 'antigravity-cascade'),
  },
  {
    name: 'windows',
    dir: path.join(rootDir, 'ollama-antigravity-windows', 'resources', 'app', 'extensions', 'antigravity-cascade'),
  },
];

const filesToSync = [
  'extension.js',
  'codebaseIndexer.js',
  'diffManager.js',
  'jsonRepair.js',
  'mcpClient.js',
  'ollamaConfig.js',
  'pluginManager.js',
  'rulesLoader.js',
  'skillsLoader.js',
  'package.json',
  path.join('media', 'cascade.js'),
  path.join('media', 'cascade.css'),
];

if (!fs.existsSync(sourceDir)) {
  console.error(`Error: Authoritative source directory not found: ${sourceDir}`);
  process.exit(1);
}

let syncedCount = 0;

for (const target of distroTargets) {
  if (!fs.existsSync(target.dir)) {
    console.warn(`Warning: Skipping ${target.name} distro (directory not found): ${target.dir}`);
    continue;
  }

  for (const relFile of filesToSync) {
    const srcPath = path.join(sourceDir, relFile);
    const destPath = path.join(target.dir, relFile);

    if (!fs.existsSync(srcPath)) {
      console.error(`Error: Missing authoritative source file: ${srcPath}`);
      process.exit(1);
    }

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(srcPath, destPath);
    syncedCount++;
  }
  console.log(`Synced ${filesToSync.length} files -> ${target.name} (${target.dir})`);
}

console.log(`Done. Total files synchronized: ${syncedCount}`);
