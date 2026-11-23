/**
 * Complete End-to-End Visual Verification Test Harness
 * Starts local Cascade server, drives Chromium via Vision Subagent (port 5050),
 * tests every state, and captures high-res screenshot artifacts.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const ARTIFACT_DIR = '/home/ostilio/.gemini/antigravity-ide/brain/b7019570-7ca1-4743-8fff-7ff8360ca4e6';
const extDir = path.resolve(__dirname, 'extensions/antigravity-cascade');

// Load CSS and JS
const cssContent = fs.readFileSync(path.join(extDir, 'media', 'cascade.css'), 'utf8');
const jsContent = fs.readFileSync(path.join(extDir, 'media', 'cascade.js'), 'utf8');

// Extract HTML template from extension.js
const extCode = fs.readFileSync(path.join(extDir, 'extension.js'), 'utf8');
const sIdx = extCode.indexOf('<!DOCTYPE html>');
const eIdx = extCode.indexOf('</html>', sIdx);
let rawHtml = extCode.substring(sIdx, eIdx + 7)
  .replace('${cssUri}', '/cascade.css')
  .replace('${jsUri}', '/cascade.js')
  .replace('${iconUri}', 'https://raw.githubusercontent.com/microsoft/vscode-icons/master/icons/dark/symbol-misc.svg')
  .replace('${activeMode === \'chat\' ? \'active\' : \'\'}', 'active')
  .replace('${activeMode === \'agent\' ? \'active\' : \'\'}', '')
  .replace('${activeMode === \'canvas\' ? \'active\' : \'\'}', '')
  .replace('${currentModel}', 'deepseek-r1:14b')
  .replace('${reasoningLevel === \'low\' ? \'active\' : \'\'}', '')
  .replace('${reasoningLevel === \'medium\' ? \'active\' : \'\'}', 'active')
  .replace('${reasoningLevel === \'high\' ? \'active\' : \'\'}', '')
  .replace('${isAutocompleteEnabled ? \'selected\' : \'\'}', 'selected')
  .replace('${!isAutocompleteEnabled ? \'selected\' : \'\'}', '')
  .replace('${ollamaHost}', 'http://192.168.1.34:11434')
  .replace('${visionHost}', 'http://localhost:5050');

const mockShim = '<script>window.acquireVsCodeApi=()=>({postMessage:()=>{},getState:()=>({}),setState:()=>{}});</script>';
rawHtml = rawHtml.replace('</head>', mockShim + '</head>');

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(rawHtml);
  } else if (req.url === '/cascade.css') {
    res.writeHead(200, { 'Content-Type': 'text/css' });
    res.end(cssContent);
  } else if (req.url === '/cascade.js') {
    res.writeHead(200, { 'Content-Type': 'application/javascript' });
    res.end(jsContent);
  } else {
    res.writeHead(404);
    res.end();
  }
});

async function callVisionAgent(endpoint, body) {
  const res = await fetch(`http://localhost:5050${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Vision agent error ${res.status}: ${txt}`);
  }
  return await res.json();
}

function delay(ms) {
  return new Promise(r => setTimeout(r, ms));
}

server.listen(8765, '0.0.0.0', async () => {
  console.log('🚀 Visual test server listening on 0.0.0.0:8765');

  try {
    // 1. Navigate
    console.log('  1. Navigating to Cascade...');
    const nav = await callVisionAgent('/browser/navigate', { url: 'http://172.17.0.1:8765' });
    console.log('     Page title:', nav.title);
    await delay(1000);

    // 2. Chat View Screenshot
    console.log('  2. Capturing default Chat view...');
    const shot1 = await callVisionAgent('/browser/screenshot', {});
    fs.writeFileSync(path.join(ARTIFACT_DIR, 'test_ui_chat_view.png'), Buffer.from(shot1.screenshot_b64, 'base64'));

    // 3. Switch to Agent Mode
    console.log('  3. Switching to [🤖 Agent] Mode...');
    await callVisionAgent('/browser/action', {
      action: 'evaluate',
      text: "setAssistantMode('agent')"
    });
    await delay(500);
    const shot2 = await callVisionAgent('/browser/screenshot', {});
    fs.writeFileSync(path.join(ARTIFACT_DIR, 'test_ui_agent_view.png'), Buffer.from(shot2.screenshot_b64, 'base64'));

    // 4. Switch to Canvas Mode (Live Runner)
    console.log('  4. Switching to [🎨 Canvas] Mode (Live Runner)...');
    await callVisionAgent('/browser/action', {
      action: 'evaluate',
      text: "setAssistantMode('canvas'); switchCanvasTab('live');"
    });
    await delay(500);
    const shot3 = await callVisionAgent('/browser/screenshot', {});
    fs.writeFileSync(path.join(ARTIFACT_DIR, 'test_ui_canvas_live_view.png'), Buffer.from(shot3.screenshot_b64, 'base64'));

    // 5. Canvas Subtab: Architecture Diagram
    console.log('  5. Viewing Canvas Architecture Subtab...');
    await callVisionAgent('/browser/action', {
      action: 'evaluate',
      text: "switchCanvasTab('diagram')"
    });
    await delay(500);
    const shot4 = await callVisionAgent('/browser/screenshot', {});
    fs.writeFileSync(path.join(ARTIFACT_DIR, 'test_ui_canvas_architecture.png'), Buffer.from(shot4.screenshot_b64, 'base64'));

    // 6. Canvas Subtab: MCP & Skills Catalog Populated
    console.log('  6. Populating & Viewing MCP Servers & Skills Catalog...');
    await callVisionAgent('/browser/action', {
      action: 'evaluate',
      text: `
        window.dispatchEvent(new MessageEvent('message', {
          data: {
            type: 'mcpStatusUpdate',
            servers: [
              { name: 'sqlite-db', status: 'connected', toolCount: 2 },
              { name: 'filesystem', status: 'connected', toolCount: 2 }
            ],
            tools: [
              { name: 'mcp_sqlite-db_query_sqlite', server: 'sqlite-db', desc: 'Executes SQL query on local SQLite database' },
              { name: 'mcp_sqlite-db_list_tables', server: 'sqlite-db', desc: 'Lists all tables in database' },
              { name: 'mcp_filesystem_read_file', server: 'filesystem', desc: 'Reads content from local filesystem' },
              { name: 'mcp_filesystem_write_file', server: 'filesystem', desc: 'Writes content to local filesystem' }
            ],
            skills: [
              { name: 'accidental-data-loss-prevention', desc: 'Prevents destructive SQL or cloud deletions' },
              { name: 'bigquery-ai-ml', desc: 'Leverages BigQuery machine learning and GenAI capabilities' },
              { name: 'building-data-apps', desc: 'Build modern data apps and dashboards with React + Vite' }
            ],
            toolCount: 4,
            skillsCount: 34,
            rulesCount: 3
          }
        }));
        switchCanvasTab('mcp');
      `
    });
    await delay(600);
    const shot5 = await callVisionAgent('/browser/screenshot', {});
    fs.writeFileSync(path.join(ARTIFACT_DIR, 'test_ui_canvas_mcp_populated.png'), Buffer.from(shot5.screenshot_b64, 'base64'));

    // 7. Canvas Subtab: Codebase Index Populated
    console.log('  7. Populating & Viewing Codebase Index (Symbols)...');
    await callVisionAgent('/browser/action', {
      action: 'evaluate',
      text: `
        window.dispatchEvent(new MessageEvent('message', {
          data: {
            type: 'codebaseIndexed',
            count: 1625,
            files: [
              { name: 'codebaseIndexer.js', relPath: 'extensions/antigravity-cascade/codebaseIndexer.js', symbols: ['CodebaseIndexer', 'indexWorkspace', 'search'] },
              { name: 'diffManager.js', relPath: 'extensions/antigravity-cascade/diffManager.js', symbols: ['DiffManager', 'AntigravityDiffProvider', 'showDiffReview'] },
              { name: 'mcpClient.js', relPath: 'extensions/antigravity-cascade/mcpClient.js', symbols: ['McpClient', 'init', 'callTool', 'shutdown'] },
              { name: 'jsonRepair.js', relPath: 'extensions/antigravity-cascade/jsonRepair.js', symbols: ['repairToolCallJson', 'repairAndParseJson'] },
              { name: 'rulesLoader.js', relPath: 'extensions/antigravity-cascade/rulesLoader.js', symbols: ['RulesLoader', 'loadRules', 'formatRulesForPrompt'] },
              { name: 'skillsLoader.js', relPath: 'extensions/antigravity-cascade/skillsLoader.js', symbols: ['SkillsLoader', 'loadSkills', 'formatCatalogForPrompt'] }
            ]
          }
        }));
        switchCanvasTab('index');
      `
    });
    await delay(600);
    const shot6 = await callVisionAgent('/browser/screenshot', {});
    fs.writeFileSync(path.join(ARTIFACT_DIR, 'test_ui_canvas_codebase_index.png'), Buffer.from(shot6.screenshot_b64, 'base64'));

    // 8. Test Live Sandboxed HTML Execution in Canvas
    console.log('  8. Testing Live Interactive Sandboxed Execution in Canvas...');
    await callVisionAgent('/browser/action', {
      action: 'evaluate',
      text: `
        setAssistantMode('canvas');
        switchCanvasTab('live');
        const testHtml = '<!DOCTYPE html><html><body style="font-family:sans-serif;background:#0f172a;color:#38bdf8;padding:28px;text-align:center;"><h2 style="color:#60a5fa;">🚀 Antigravity Live Runner</h2><p style="color:#94a3b8;">Sandboxed interactive execution running inside Cascade.</p><button onclick="alert(\\'Live Action Clicked!\\')" style="background:#3b82f6;color:white;border:none;padding:10px 22px;border-radius:8px;font-weight:bold;cursor:pointer;font-size:14px;">Live Action Button</button></body></html>';
        const frame = document.getElementById('canvasRunnerFrame');
        const empty = document.getElementById('canvasEmptyPrompt');
        if (frame && empty) {
          frame.srcdoc = testHtml;
          frame.style.display = 'block';
          empty.style.display = 'none';
        }
      `
    });
    await delay(800);
    const shot7 = await callVisionAgent('/browser/screenshot', {});
    fs.writeFileSync(path.join(ARTIFACT_DIR, 'test_ui_canvas_live_rendered.png'), Buffer.from(shot7.screenshot_b64, 'base64'));

    // 9. Test Assistant Message with Codeblock containing [ 👁️ Diff ], [ 📋 Copy ], [ ⚡ Apply ], [ 🎨 Canvas ]
    console.log('  9. Testing Chat Bubble with Action Buttons (Diff, Copy, Apply, Canvas)...');
    await callVisionAgent('/browser/action', {
      action: 'evaluate',
      text: `
        setAssistantMode('chat');
        const chatCont = document.getElementById('chatContainer');
        const row = document.createElement('div');
        row.className = 'message-row assistant-row';
        const codeSample = '<!DOCTYPE html>\\\\n<html>\\\\n<body><h1>Hello from Antigravity Local</h1></body>\\\\n</html>';
        const b3 = String.fromCharCode(96).repeat(3);
        const mdText = 'Here is your interactive component with full Visual Diff, Copy, Apply, and Canvas runner support:\\n\\n' + b3 + 'html\\n' + codeSample + '\\n' + b3;
        row.innerHTML = '<div class="assistant-bubble markdown-body"><div class="msg-header"><span class="msg-model-tag">✨ deepseek-r1:14b [MED]</span></div><div class="msg-content-wrapper">' +
          renderMarkdown(mdText) +
          '</div></div>';
        chatCont.appendChild(row);
        chatCont.scrollTop = chatCont.scrollHeight;
      `
    });
    await delay(600);
    const shot8 = await callVisionAgent('/browser/screenshot', {});
    fs.writeFileSync(path.join(ARTIFACT_DIR, 'test_ui_chat_with_codeblock.png'), Buffer.from(shot8.screenshot_b64, 'base64'));

    console.log('\n🎉 ALL 8 VISUAL SCREENSHOT VERIFICATION TESTS COMPLETED SUCCESSFULLY! 🚀');
  } catch (err) {
    console.error('Visual test error:', err);
  } finally {
    server.close();
    console.log('Server closed.');
  }
});
