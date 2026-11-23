const vscode = acquireVsCodeApi();

const chatContainer = document.getElementById('chatContainer');
const chatInput = document.getElementById('chatInput');
const sendBtn = document.getElementById('sendBtn');
const modelNameSpan = document.getElementById('modelName');
const contextBadge = document.getElementById('contextBadge');
const settingsDrawer = document.getElementById('settingsDrawer');
const visionPreviewBar = document.getElementById('visionPreviewBar');
const visionThumb = document.getElementById('visionThumb');
const visionThumbTitle = document.getElementById('visionThumbTitle');
const visionThumbUrl = document.getElementById('visionThumbUrl');

// Canvas & Index DOM Elements
const canvasContainer = document.getElementById('canvasContainer');
const canvasRunnerFrame = document.getElementById('canvasRunnerFrame');
const canvasEmptyPrompt = document.getElementById('canvasEmptyPrompt');
const canvasIndexCount = document.getElementById('canvasIndexCount');
const canvasMcpCount = document.getElementById('canvasMcpCount');
const indexItemsContainer = document.getElementById('indexItemsContainer');
const mcpRulesCount = document.getElementById('mcpRulesCount');
const mcpSkillsCount = document.getElementById('mcpSkillsCount');
const mcpSummaryLabel = document.getElementById('mcpSummaryLabel');
const mcpServerDot = document.getElementById('mcpServerDot');
const mcpCanvasContainer = document.getElementById('mcpCanvasContainer');
const cascadeFooter = document.querySelector('.cascade-footer');

// Settings Form Elements
const cfgReasoningLevel = document.getElementById('cfgReasoningLevel');
const cfgContextWindow = document.getElementById('cfgContextWindow');
const cfgTemperature = document.getElementById('cfgTemperature');
const cfgOllamaHost = document.getElementById('cfgOllamaHost');
const cfgVisionHost = document.getElementById('cfgVisionHost');
const cfgEnableAutocomplete = document.getElementById('cfgEnableAutocomplete');
const tempValLabel = document.getElementById('tempValLabel');

let currentAssistantRow = null;
let currentRawContent = '';
let currentThoughtContent = '';
let isThinking = false;
let attachedVisionB64 = null;
let activeReasoningLevel = 'medium';
let currentAssistantMode = 'chat';

// Initialize
window.addEventListener('DOMContentLoaded', () => {
  chatInput.focus();
  vscode.postMessage({ command: 'getInitState' });
});

// Auto-expand textarea
chatInput.addEventListener('input', () => {
  chatInput.style.height = 'auto';
  chatInput.style.height = Math.min(chatInput.scrollHeight, 140) + 'px';
});

// Keydown handler
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleSend();
  }
});

sendBtn.addEventListener('click', handleSend);

function handleSend() {
  const text = chatInput.value.trim();
  if (!text && !attachedVisionB64) return;

  const msgToSend = text || 'Please inspect the attached web page screenshot.';
  chatInput.value = '';
  chatInput.style.height = 'auto';
  sendBtn.disabled = true;

  // Append User Bubble
  appendUserMessage(msgToSend, attachedVisionB64);

  // Send to Extension
  vscode.postMessage({
    command: 'chat',
    text: msgToSend,
    attachedImage: attachedVisionB64
  });

  // Clear attached vision preview after sending
  clearVisionPreview();
}

function selectModel() {
  vscode.postMessage({ command: 'selectModel' });
}

function newChat() {
  vscode.postMessage({ command: 'newChat' });
}

function setReasoning(level) {
  activeReasoningLevel = level;
  updateReasoningPills(level);
  vscode.postMessage({
    command: 'setReasoningLevel',
    level: level
  });
}

function updateReasoningPills(level) {
  document.querySelectorAll('.pill-btn').forEach((btn) => {
    btn.classList.remove('active');
  });
  if (level === 'low') {
    document.querySelector('.pill-btn:nth-child(1)')?.classList.add('active');
  } else if (level === 'medium') {
    document.querySelector('.pill-btn:nth-child(2)')?.classList.add('active');
  } else if (level === 'high') {
    document.querySelector('.pill-btn:nth-child(3)')?.classList.add('active');
  }
}

function toggleSettingsDrawer() {
  if (settingsDrawer.style.display === 'none' || !settingsDrawer.style.display) {
    settingsDrawer.style.display = 'flex';
  } else {
    settingsDrawer.style.display = 'none';
  }
}

function setAssistantMode(mode) {
  currentAssistantMode = mode;
  updateModePills(mode);

  if (mode === 'canvas') {
    if (chatContainer) chatContainer.style.display = 'none';
    if (cascadeFooter) cascadeFooter.style.display = 'none';
    if (canvasContainer) canvasContainer.style.display = 'flex';
  } else {
    if (canvasContainer) canvasContainer.style.display = 'none';
    if (chatContainer) chatContainer.style.display = 'flex';
    if (cascadeFooter) cascadeFooter.style.display = 'block';
  }

  vscode.postMessage({
    command: 'setMode',
    mode: mode
  });
}

function updateModePills(mode) {
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.classList.remove('active');
  });
  if (mode === 'chat') {
    document.querySelector('.mode-btn:nth-child(1)')?.classList.add('active');
  } else if (mode === 'agent') {
    document.querySelector('.mode-btn:nth-child(2)')?.classList.add('active');
  } else if (mode === 'canvas') {
    document.querySelector('.mode-btn:nth-child(3)')?.classList.add('active');
  }
}

function switchCanvasTab(tab) {
  ['Live', 'Diagram', 'Index', 'Mcp'].forEach((t) => {
    const el = document.getElementById(`canvasView${t}`);
    const btn = document.getElementById(`tabBtn${t}`);
    if (el) el.style.display = 'none';
    if (btn) btn.classList.remove('active');
  });

  if (tab === 'live') {
    document.getElementById('canvasViewLive').style.display = 'flex';
    document.getElementById('tabBtnLive').classList.add('active');
  } else if (tab === 'diagram') {
    document.getElementById('canvasViewDiagram').style.display = 'flex';
    document.getElementById('tabBtnDiagram').classList.add('active');
  } else if (tab === 'index') {
    document.getElementById('canvasViewIndex').style.display = 'flex';
    document.getElementById('tabBtnIndex').classList.add('active');
  } else if (tab === 'mcp') {
    document.getElementById('canvasViewMcp').style.display = 'flex';
    document.getElementById('tabBtnMcp').classList.add('active');
  }
}

function reloadMcpServers() {
  vscode.postMessage({ command: 'reloadMcp' });
}

function refreshCanvasRunner() {
  if (canvasRunnerFrame && canvasRunnerFrame.srcdoc) {
    const doc = canvasRunnerFrame.srcdoc;
    canvasRunnerFrame.srcdoc = '';
    setTimeout(() => {
      canvasRunnerFrame.srcdoc = doc;
    }, 50);
  }
}

function triggerReindex() {
  vscode.postMessage({ command: 'reindexCodebase' });
}

function reviewSnippetDiff(btn, index) {
  const codeElem = document.getElementById(`code-snippet-${index}`);
  if (!codeElem) return;
  const text = codeElem.innerText;
  vscode.postMessage({ command: 'reviewDiff', text: text });
  btn.textContent = '👁️ Opening Diff...';
  setTimeout(() => (btn.textContent = '👁️ Diff'), 2000);
}

function openSnippetInCanvas(index) {
  const codeElem = document.getElementById(`code-snippet-${index}`);
  if (!codeElem) return;
  const text = codeElem.innerText;

  if (canvasRunnerFrame && canvasEmptyPrompt) {
    canvasRunnerFrame.srcdoc = text;
    canvasRunnerFrame.style.display = 'block';
    canvasEmptyPrompt.style.display = 'none';
  }
  setAssistantMode('canvas');
  switchCanvasTab('live');
}

function saveSettingsForm() {
  const settings = {
    reasoningLevel: cfgReasoningLevel.value,
    contextWindow: parseInt(cfgContextWindow.value, 10),
    temperature: parseFloat(cfgTemperature.value),
    ollamaHost: cfgOllamaHost.value.trim(),
    visionHost: cfgVisionHost.value.trim(),
    enableAutocomplete: cfgEnableAutocomplete ? cfgEnableAutocomplete.value === 'true' : true
  };

  activeReasoningLevel = settings.reasoningLevel;
  updateReasoningPills(settings.reasoningLevel);

  vscode.postMessage({
    command: 'saveSettings',
    settings: settings
  });

  toggleSettingsDrawer();
}

function promptVision() {
  vscode.postMessage({ command: 'visionInspect' });
}

function clearVisionPreview() {
  attachedVisionB64 = null;
  visionPreviewBar.style.display = 'none';
  visionThumb.src = '';
}

function appendUserMessage(text, imgB64) {
  const row = document.createElement('div');
  row.className = 'message-row user-row';

  const bubble = document.createElement('div');
  bubble.className = 'user-bubble';
  bubble.textContent = text;

  if (imgB64) {
    const imgWrap = document.createElement('div');
    imgWrap.style.marginTop = '8px';
    const img = document.createElement('img');
    img.src = `data:image/png;base64,${imgB64}`;
    img.style.maxWidth = '100%';
    img.style.maxHeight = '140px';
    img.style.borderRadius = '6px';
    img.style.display = 'block';
    imgWrap.appendChild(img);
    bubble.appendChild(imgWrap);
  }

  row.appendChild(bubble);
  chatContainer.appendChild(row);
  scrollToBottom();
}

function appendVisionCard(data) {
  const card = document.createElement('div');
  card.className = 'vision-chat-card';

  const title = escapeHtml(data.title || 'Webpage');
  const url = escapeHtml(data.url || '');
  const headings = (data.dom?.h1 || []).map(h => `<span class="dom-tag">${escapeHtml(h)}</span>`).join(' ');

  card.innerHTML = `
    <div class="vision-card-header">
      <span>🌐 Chromium Vision Subagent</span>
      <span style="font-size:10px;opacity:0.8;">${url}</span>
    </div>
    <div class="vision-card-img-wrap">
      <img src="data:image/png;base64,${data.screenshot_b64}" class="vision-card-img" alt="Chromium Screenshot" />
    </div>
    <div class="vision-dom-summary">
      <strong>Title:</strong> ${title}<br/>
      ${headings ? `<strong>Headings:</strong> ${headings}<br/>` : ''}
      <strong>Buttons:</strong> ${(data.dom?.buttons || []).length} found | <strong>Inputs:</strong> ${(data.dom?.inputs || []).length} found
    </div>
  `;

  chatContainer.appendChild(card);
  scrollToBottom();
}

function startAssistantResponse(model) {
  currentRawContent = '';
  currentThoughtContent = '';
  isThinking = false;

  const row = document.createElement('div');
  row.className = 'message-row assistant-row';

  const bubble = document.createElement('div');
  bubble.className = 'assistant-bubble markdown-body';

  const levelTag = activeReasoningLevel.toUpperCase();
  bubble.innerHTML = `
    <div class="msg-header">
      <span class="msg-model-tag">✨ ${escapeHtml(model)} [${levelTag}]</span>
    </div>
    <div class="msg-thought-wrapper"></div>
    <div class="msg-content-wrapper"><span style="color:#71717a;">Thinking...</span></div>
  `;

  row.appendChild(bubble);
  chatContainer.appendChild(row);
  currentAssistantRow = row;
  scrollToBottom();
}

function handleIncomingChunk(token) {
  if (!currentAssistantRow) return;

  let remaining = token;
  const thoughtWrapper = currentAssistantRow.querySelector('.msg-thought-wrapper');
  const contentWrapper = currentAssistantRow.querySelector('.msg-content-wrapper');

  while (remaining.length > 0) {
    if (!isThinking) {
      const thinkStart = remaining.indexOf('<think>');
      if (thinkStart !== -1) {
        currentRawContent += remaining.substring(0, thinkStart);
        isThinking = true;
        remaining = remaining.substring(thinkStart + 7);
      } else {
        currentRawContent += remaining;
        remaining = '';
      }
    } else {
      const thinkEnd = remaining.indexOf('</think>');
      if (thinkEnd !== -1) {
        currentThoughtContent += remaining.substring(0, thinkEnd);
        isThinking = false;
        remaining = remaining.substring(thinkEnd + 8);
      } else {
        currentThoughtContent += remaining;
        remaining = '';
      }
    }
  }

  // Update Thought block
  if (currentThoughtContent) {
    if (!thoughtWrapper.querySelector('.thought-container')) {
      thoughtWrapper.innerHTML = `
        <details class="thought-container" open>
          <summary class="thought-summary">
            <span>🧠 DeepSeek Reasoning</span>
            <span style="font-size:10px;opacity:0.7;">▼</span>
          </summary>
          <div class="thought-content"></div>
        </details>
      `;
    }
    const tContent = thoughtWrapper.querySelector('.thought-content');
    if (tContent) tContent.textContent = currentThoughtContent.trim();
  }

  // Update Main content
  if (currentRawContent) {
    contentWrapper.innerHTML = renderMarkdown(currentRawContent);
  }

  scrollToBottom();
}

function scrollToBottom() {
  chatContainer.scrollTop = chatContainer.scrollHeight;
}

// Markdown parser
function renderMarkdown(md) {
  if (!md) return '';

  const codeBlocks = [];
  let processed = md.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (match, lang, code) => {
    const id = `__CODE_BLOCK_${codeBlocks.length}__`;
    codeBlocks.push({ lang: lang || 'code', code: code.trim() });
    return id;
  });

  processed = escapeHtml(processed);

  processed = processed.replace(/^### (.*$)/gim, '<h3>$1</h3>');
  processed = processed.replace(/^## (.*$)/gim, '<h2>$1</h2>');
  processed = processed.replace(/^# (.*$)/gim, '<h1>$1</h1>');

  processed = processed.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  processed = processed.replace(/\*(.*?)\*/g, '<em>$1</em>');

  processed = processed.replace(/`([^`]+)`/g, '<code>$1</code>');

  processed = processed.replace(/^\s*[-*]\s+(.*)$/gim, '<li>$1</li>');
  processed = processed.replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>');

  processed = processed.replace(/\n\n/g, '<p></p>');
  processed = processed.replace(/\n/g, '<br/>');

  codeBlocks.forEach((item, index) => {
    const rawEscaped = escapeHtml(item.code);
    const isHtml = item.lang === 'html' || item.code.includes('<!DOCTYPE') || item.code.includes('<html') || item.code.includes('<div') || item.code.includes('<body');
    const codeHtml = `
      <div class="code-block-wrapper">
        <div class="code-header">
          <span class="code-lang">${escapeHtml(item.lang)}</span>
          <div class="code-actions">
            <button class="code-btn" onclick="copySnippet(this, ${index})">📋 Copy</button>
            <button class="code-btn code-btn-diff" onclick="reviewSnippetDiff(this, ${index})" title="Review Diff side-by-side with active editor">👁️ Diff</button>
            <button class="code-btn code-btn-apply" onclick="applySnippet(this, ${index})" title="Apply directly to active editor">⚡ Apply</button>
            ${isHtml ? `<button class="code-btn code-btn-canvas" onclick="openSnippetInCanvas(${index})" title="Open live preview in Visual Canvas">🎨 Canvas</button>` : ''}
          </div>
        </div>
        <pre><code class="language-${escapeHtml(item.lang)}" id="code-snippet-${index}">${rawEscaped}</code></pre>
      </div>
    `;
    processed = processed.replace(`__CODE_BLOCK_${index}__`, codeHtml);
  });

  return processed;
}

function escapeHtml(str) {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function copySnippet(btn, index) {
  const codeElem = document.getElementById(`code-snippet-${index}`);
  if (!codeElem) return;
  const text = codeElem.innerText;
  vscode.postMessage({ command: 'copyCode', text: text });
  btn.textContent = '✅ Copied!';
  setTimeout(() => (btn.textContent = '📋 Copy'), 2000);
}

function applySnippet(btn, index) {
  const codeElem = document.getElementById(`code-snippet-${index}`);
  if (!codeElem) return;
  const text = codeElem.innerText;
  vscode.postMessage({ command: 'applyCode', text: text });
  btn.textContent = '⚡ Inserted!';
  setTimeout(() => (btn.textContent = '⚡ Apply to Editor'), 2000);
}

// Receive messages from extension
window.addEventListener('message', (event) => {
  const msg = event.data;

  switch (msg.type) {
    case 'initState':
      if (msg.model) modelNameSpan.textContent = msg.model;
      if (msg.reasoningLevel) {
        activeReasoningLevel = msg.reasoningLevel;
        updateReasoningPills(msg.reasoningLevel);
        if (cfgReasoningLevel) cfgReasoningLevel.value = msg.reasoningLevel;
      }
      if (msg.contextWindow && cfgContextWindow) {
        cfgContextWindow.value = msg.contextWindow.toString();
      }
      if (msg.temperature !== undefined && cfgTemperature) {
        cfgTemperature.value = msg.temperature;
        if (tempValLabel) tempValLabel.textContent = msg.temperature;
      }
      if (msg.host && cfgOllamaHost) {
        cfgOllamaHost.value = msg.host;
      }
      if (msg.visionHost && cfgVisionHost) {
        cfgVisionHost.value = msg.visionHost;
      }
      if (msg.enableAutocomplete !== undefined && cfgEnableAutocomplete) {
        cfgEnableAutocomplete.value = msg.enableAutocomplete ? 'true' : 'false';
      }
      if (msg.activeMode) {
        currentAssistantMode = msg.activeMode;
        updateModePills(msg.activeMode);
        if (msg.activeMode === 'canvas') {
          if (chatContainer) chatContainer.style.display = 'none';
          if (cascadeFooter) cascadeFooter.style.display = 'none';
          if (canvasContainer) canvasContainer.style.display = 'flex';
        }
      }
      break;

    case 'codebaseIndexed':
      if (canvasIndexCount) canvasIndexCount.textContent = msg.count || 0;
      if (indexItemsContainer && msg.files) {
        if (msg.files.length === 0) {
          indexItemsContainer.innerHTML = '<div style="padding:12px;color:var(--text-muted);font-size:11px;">No source files found in workspace.</div>';
        } else {
          indexItemsContainer.innerHTML = msg.files.map((f) => `
            <div class="index-file-item">
              <div class="index-file-name">📄 <strong>${escapeHtml(f.name)}</strong> <span class="index-file-path">${escapeHtml(f.relPath)}</span></div>
              ${f.symbols && f.symbols.length ? `<div class="index-file-symbols">${f.symbols.map((s) => `<span class="symbol-tag">${escapeHtml(s)}</span>`).join('')}</div>` : ''}
            </div>
          `).join('');
        }
      }
      break;

    case 'mcpStatusUpdate':
      if (mcpRulesCount) mcpRulesCount.textContent = msg.rulesCount || 0;
      if (mcpSkillsCount) mcpSkillsCount.textContent = msg.skillsCount || 0;
      if (canvasMcpCount) canvasMcpCount.textContent = (msg.toolCount || 0) + (msg.skillsCount || 0);
      if (mcpSummaryLabel) {
        mcpSummaryLabel.textContent = `${msg.toolCount || 0} tools (${(msg.servers || []).length} servers)`;
      }
      if (mcpServerDot) {
        mcpServerDot.className = (msg.toolCount || 0) > 0 ? 'mcp-dot active' : 'mcp-dot';
      }

      if (mcpCanvasContainer) {
        let html = '';

        // 1. MCP Servers Section
        html += `<div style="font-size:12px; font-weight:700; color:#60a5fa; margin-bottom:6px;">🔌 Connected MCP Servers (${(msg.servers || []).length}):</div>`;
        if (msg.servers && msg.servers.length) {
          html += msg.servers.map((s) => `
            <div class="index-file-item" style="border-left: 3px solid #3b82f6;">
              <div class="index-file-name">⚙️ <strong>${escapeHtml(s.name)}</strong> <span class="index-file-path" style="color:#10b981;">● ${escapeHtml(s.status)}</span></div>
              <div style="font-size:10px; color:var(--text-muted);">${s.toolCount} dynamic tool(s) registered</div>
            </div>
          `).join('');
        } else {
          html += `<div class="index-file-item" style="color:var(--text-muted); font-size:11px;">No external MCP servers running. Configure in mcp_config.json</div>`;
        }

        // 2. Discovered Tools Section
        if (msg.tools && msg.tools.length) {
          html += `<div style="font-size:12px; font-weight:700; color:#34d399; margin-top:12px; margin-bottom:6px;">🛠️ Discovered Dynamic Tools (${msg.tools.length}):</div>`;
          html += msg.tools.map((t) => `
            <div class="index-file-item" style="padding:6px 10px;">
              <div class="index-file-name"><span class="symbol-tag">${escapeHtml(t.name)}</span> <span class="index-file-path">from ${escapeHtml(t.server)}</span></div>
              <div style="font-size:10.5px; color:var(--text-muted); margin-top:3px;">${escapeHtml(t.desc)}</div>
            </div>
          `).join('');
        }

        // 3. Active Skills Runbooks Section
        if (msg.skills && msg.skills.length) {
          html += `<div style="font-size:12px; font-weight:700; color:#f59e0b; margin-top:12px; margin-bottom:6px;">📚 Skills Runbooks (${msg.skills.length}):</div>`;
          html += msg.skills.map((sk) => `
            <div class="index-file-item" style="border-left: 3px solid #f59e0b;">
              <div class="index-file-name">📖 <strong>${escapeHtml(sk.name)}</strong></div>
              <div style="font-size:10.5px; color:var(--text-muted); margin-top:3px;">${escapeHtml(sk.desc)}</div>
            </div>
          `).join('');
        }

        mcpCanvasContainer.innerHTML = html;
      }
      break;

    case 'toggleSettingsDrawer':
      toggleSettingsDrawer();
      break;

    case 'modelChanged':
      modelNameSpan.textContent = msg.model || 'deepseek-r1:14b';
      break;

    case 'contextUpdate':
      if (msg.file) {
        contextBadge.style.display = 'flex';
        contextBadge.querySelector('.context-file').textContent = msg.file;
      } else {
        contextBadge.style.display = 'none';
      }
      break;

    case 'visionStatus':
      if (msg.status === 'inspecting') {
        const notif = document.createElement('div');
        notif.style.color = '#93c5fd';
        notif.style.fontSize = '11px';
        notif.style.padding = '6px';
        notif.textContent = `🌐 ${msg.message}`;
        chatContainer.appendChild(notif);
        scrollToBottom();
      }
      break;

    case 'visionResult':
      appendVisionCard(msg);
      // Also attach to next message input preview
      attachedVisionB64 = msg.screenshot_b64;
      visionThumb.src = `data:image/png;base64,${msg.screenshot_b64}`;
      visionThumbTitle.textContent = msg.title || 'Webpage';
      visionThumbUrl.textContent = msg.url || '';
      visionPreviewBar.style.display = 'flex';
      break;

    case 'startAssistant':
      startAssistantResponse(msg.model);
      break;

    case 'chunk':
      handleIncomingChunk(msg.text);
      break;

    case 'done':
      sendBtn.disabled = false;
      chatInput.focus();
      break;

    case 'error':
      sendBtn.disabled = false;
      if (currentAssistantRow) {
        const c = currentAssistantRow.querySelector('.msg-content-wrapper');
        c.innerHTML += `<div style="color:#ef4444;margin-top:10px;font-weight:600;">❌ Error: ${escapeHtml(msg.error)}</div>`;
      }
      break;

    case 'clearChat':
      chatContainer.innerHTML = '';
      sendBtn.disabled = false;
      clearVisionPreview();
      break;
  }
});
