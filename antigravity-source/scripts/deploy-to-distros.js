const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '../..');
const SOURCE_DIR = path.resolve(__dirname, '..');
const EXT_SRC = path.join(SOURCE_DIR, 'extensions', 'antigravity-cascade');
const SETTINGS_SRC = path.join(SOURCE_DIR, 'config', 'settings.json');

const TARGETS = [
  {
    name: 'Linux',
    appDir: path.join(ROOT_DIR, 'ollama-antigravity-linux'),
    resApp: path.join(ROOT_DIR, 'ollama-antigravity-linux', 'resources', 'app'),
    dataDir: path.join(ROOT_DIR, 'ollama-antigravity-linux', 'data')
  },
  {
    name: 'Windows',
    appDir: path.join(ROOT_DIR, 'ollama-antigravity-windows'),
    resApp: path.join(ROOT_DIR, 'ollama-antigravity-windows', 'resources', 'app'),
    dataDir: path.join(ROOT_DIR, 'ollama-antigravity-windows', 'data')
  }
];

function copyFolderRecursiveSync(source, target) {
  if (!fs.existsSync(target)) {
    fs.mkdirSync(target, { recursive: true });
  }

  const files = fs.readdirSync(source);
  for (const file of files) {
    const curSource = path.join(source, file);
    const curTarget = path.join(target, file);
    if (fs.lstatSync(curSource).isDirectory()) {
      copyFolderRecursiveSync(curSource, curTarget);
    } else {
      fs.copyFileSync(curSource, curTarget);
    }
  }
}

console.log('🚀 Deploying Ollama Antigravity IDE built-in components...');

for (const target of TARGETS) {
  console.log(`\n📦 Configuring [${target.name}] Distribution...`);

  if (!fs.existsSync(target.appDir)) {
    console.log(`⚠️  Warning: ${target.appDir} does not exist. Skipping.`);
    continue;
  }

  // 1. Copy Built-in Extension
  const targetExtDir = path.join(target.resApp, 'extensions', 'antigravity-cascade');
  if (fs.existsSync(targetExtDir)) {
    fs.rmSync(targetExtDir, { recursive: true, force: true });
  }
  copyFolderRecursiveSync(EXT_SRC, targetExtDir);
  console.log(`  ✅ Installed builtin extension: ${targetExtDir}`);

  // 2. Patch product.json
  const productPath = path.join(target.resApp, 'product.json');
  if (fs.existsSync(productPath)) {
    try {
      const prod = JSON.parse(fs.readFileSync(productPath, 'utf8'));
      prod.nameShort = 'Ollama Antigravity';
      prod.nameLong = 'Ollama Antigravity IDE';
      prod.applicationName = 'antigravity-local';
      prod.dataFolderName = '.ollama-antigravity';
      prod.win32DirName = 'Ollama Antigravity IDE';
      prod.win32NameVersion = 'Ollama Antigravity IDE';
      prod.win32AppUserModelId = 'Antigravity.OllamaIDE';
      fs.writeFileSync(productPath, JSON.stringify(prod, null, 2), 'utf8');
      console.log(`  ✅ Patched product.json branding to "Ollama Antigravity"`);
    } catch (e) {
      console.error(`  ❌ Failed to patch product.json: ${e.message}`);
    }
  }

  // 3. Setup Portable Data Directory (data/user-data/User/settings.json)
  const userDir = path.join(target.dataDir, 'user-data', 'User');
  fs.mkdirSync(userDir, { recursive: true });
  const settingsDest = path.join(userDir, 'settings.json');
  fs.copyFileSync(SETTINGS_SRC, settingsDest);
  console.log(`  ✅ Installed portable settings: ${settingsDest}`);

  // 4. Create state.vscdb with right-sidebar (Auxiliary Bar) layout
  const globalStorage = path.join(userDir, 'globalStorage');
  fs.mkdirSync(globalStorage, { recursive: true });
  const dbPath = path.join(globalStorage, 'state.vscdb');
  
  const pyCode = `
import sqlite3, json
db = '${dbPath}'
conn = sqlite3.connect(db)
cur = conn.cursor()
cur.execute('CREATE TABLE IF NOT EXISTS ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value TEXT)')

container_id = 'workbench.view.extension.antigravity-cascade-container'
customizations = json.dumps({'viewContainerLocations': {container_id: 2}, 'viewLocations': {}, 'viewContainerBadgeEnablementStates': {}})
pinned_aux = json.dumps([{'id': container_id, 'pinned': True, 'visible': True, 'order': 0}])
placeholder_aux = json.dumps([{'id': container_id, 'isBuiltin': False}])

cur.execute('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)', ('views.customizations', customizations))
cur.execute('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)', ('workbench.auxiliarybar.pinnedPanels', pinned_aux))
cur.execute('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)', ('workbench.auxiliarybar.placeholderPanels', placeholder_aux))
cur.execute('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)', ('workbench.auxiliarybar.activePanelId', container_id))
cur.execute('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)', ('workbench.auxiliarybar.activepanelid', container_id))
cur.execute('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)', ('workbench.auxiliaryBar.size', '420'))
cur.execute('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)', ('workbench.auxiliaryBar.empty', 'false'))
cur.execute('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)', ('workbench.auxiliarybar.hidden', 'false'))

cur.execute('SELECT value FROM ItemTable WHERE key = \"workbench.activity.pinnedViewlets2\"')
row = cur.fetchone()
if row:
    viewlets = json.loads(row[0])
    viewlets = [v for v in viewlets if v.get('id') != container_id]
    cur.execute('UPDATE ItemTable SET value = ? WHERE key = \"workbench.activity.pinnedViewlets2\"', (json.dumps(viewlets),))

conn.commit()
conn.close()
`;
  try {
    const { execSync } = require('child_process');
    execSync(`python3 -c "${pyCode.replace(/"/g, '\\"')}"`);
    console.log(`  ✅ Configured right-sidebar Auxiliary Bar in ${dbPath}`);
  } catch (e) {
    console.error(`  ⚠️ Warning: SQLite configuration failed: ${e.message}`);
  }
  
  // 5. Windows specific files
  if (target.name === 'Windows') {
    // Copy VSCodium.exe to Antigravity.exe
    const codiumExe = path.join(target.appDir, 'VSCodium.exe');
    const antigravityExe = path.join(target.appDir, 'Antigravity.exe');
    if (fs.existsSync(codiumExe)) {
      fs.copyFileSync(codiumExe, antigravityExe);
      console.log(`  ✅ Created Antigravity.exe executable`);
    }

    // Create run.bat
    const batContent = `@echo off\r\nREM Start Ollama Antigravity IDE in Portable Mode\r\nstart "" "%~dp0Antigravity.exe" %*\r\n`;
    fs.writeFileSync(path.join(target.appDir, 'run.bat'), batContent, 'utf8');
    fs.writeFileSync(path.join(ROOT_DIR, 'run-windows.bat'), `@echo off\r\nstart "" "%~dp0ollama-antigravity-windows\\run.bat" %*\r\n`, 'utf8');
    console.log(`  ✅ Created Windows launchers (run.bat)`);
  }

  // 6. Linux specific files
  if (target.name === 'Linux') {
    const runnerScript = `#!/usr/bin/env bash
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
export ELECTRON_ENABLE_LOGGING=false
"\$SCRIPT_DIR/ollama-antigravity-linux/codium" "$@"
`;
    fs.writeFileSync(path.join(ROOT_DIR, 'run-linux.sh'), runnerScript, { mode: 0o755 });
    
    // Root antigravity-local launcher
    const rootLauncher = `#!/usr/bin/env bash
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
export ELECTRON_ENABLE_LOGGING=false
exec "\$SCRIPT_DIR/ollama-antigravity-linux/codium" "$@"
`;
    fs.writeFileSync(path.join(ROOT_DIR, 'antigravity-local'), rootLauncher, { mode: 0o755 });

    // bin/antigravity-local launcher
    const binDir = path.join(ROOT_DIR, 'bin');
    if (!fs.existsSync(binDir)) fs.mkdirSync(binDir, { recursive: true });
    const binLauncher = `#!/usr/bin/env bash
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")/.." && pwd)"
export ELECTRON_ENABLE_LOGGING=false
exec "\$SCRIPT_DIR/ollama-antigravity-linux/codium" "$@"
`;
    fs.writeFileSync(path.join(binDir, 'antigravity-local'), binLauncher, { mode: 0o755 });

    // Also inside linux folder
    const innerRunner = `#!/usr/bin/env bash
DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
exec "$DIR/codium" "$@"
`;
    fs.writeFileSync(path.join(target.appDir, 'antigravity-local'), innerRunner, { mode: 0o755 });
    console.log(`  ✅ Created unified Linux launchers (run-linux.sh, antigravity-local, bin/antigravity-local)`);
  }
}

console.log('\n✨ Deployment complete! All distributions configured.\n');
