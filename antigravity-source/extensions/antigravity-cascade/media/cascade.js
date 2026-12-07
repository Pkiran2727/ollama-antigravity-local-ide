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
  closePluginsView();
  toggleSidebarDrawer(false);
  toggleHistoryDrawer(false);
  if (currentAssistantMode === 'canvas') {
    setAssistantMode('chat');
  }
  if (chatContainer) {
    chatContainer.innerHTML = `
      <div class="ag-welcome-screen" id="welcomeScreen">
        <div class="ag-welcome-glyph">A</div>
        <h2 class="ag-welcome-title">Hey Developer, what should we build today?</h2>
      </div>`;
  }
  const titleEl = document.getElementById('activeConvTitle');
  if (titleEl) titleEl.textContent = 'New Conversation';
  if (sendBtn) sendBtn.disabled = false;
  clearVisionPreview();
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
  const welcome = document.getElementById('welcomeScreen');
  if (welcome) welcome.style.display = 'none';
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
      if (msg.workspaceName) {
        const wsEl = document.getElementById('wsNameChip');
        if (wsEl) wsEl.textContent = msg.workspaceName;
      }
      if (msg.gitBranch) {
        const brEl = document.getElementById('gitBranchChip');
        if (brEl) brEl.textContent = msg.gitBranch;
      }
      if (Array.isArray(msg.skills)) {
        installedSkillsCache = msg.skills;
      }
      if (typeof msg.rulesCount === 'number') {
        installedRulesCount = msg.rulesCount;
      }
      if (Array.isArray(msg.installedPlugins)) {
        installedPluginsCache = msg.installedPlugins;
      }
      if (msg.pluginAuth && typeof msg.pluginAuth === 'object') {
        pluginAuthCache = msg.pluginAuth;
      }
      if (Array.isArray(msg.pluginCatalog)) {
        pluginCatalogCache = msg.pluginCatalog;
      }
      if (Array.isArray(msg.mcpTools)) {
        mcpToolsCache = msg.mcpTools;
      }
      if (document.getElementById('plugins-view')?.style.display === 'flex') {
        renderPluginsList(document.getElementById('plugins-search')?.value || '');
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
      chatContainer.innerHTML = `
        <div class="ag-welcome-screen" id="welcomeScreen">
          <div class="ag-welcome-glyph">A</div>
          <h2 class="ag-welcome-title">Hey Developer, what should we build today?</h2>
        </div>`;
      const titleEl = document.getElementById('activeConvTitle');
      if (titleEl) titleEl.textContent = 'New Conversation';
      sendBtn.disabled = false;
      clearVisionPreview();
      break;

    case 'conversationsList':
      savedConversationsCache = msg.conversations || [];
      activeConversationIdCache = msg.activeId || null;
      renderConversationsList(document.getElementById('history-search')?.value || '');
      renderSidebarConversations();
      break;

    case 'conversationLoaded':
      if (msg.conversation) {
        chatContainer.innerHTML = '';
        const titleEl2 = document.getElementById('activeConvTitle');
        if (titleEl2) titleEl2.textContent = msg.conversation.title || 'Conversation';
        for (const m of msg.conversation.messages || []) {
          if (m.role === 'user') {
            appendUserMessage(m.content);
          } else if (m.role === 'assistant') {
            startAssistantResponse(modelNameSpan?.textContent || 'Assistant');
            handleIncomingChunk(m.content);
          }
        }
        toggleHistoryDrawer(false);
        toggleSidebarDrawer(false);
        chatContainer.scrollTop = chatContainer.scrollHeight;
      }
      break;
  }
});

let savedConversationsCache = [];
let activeConversationIdCache = null;
let filteredConversationsCache = [];
let selectedHistoryIndex = 0;
let installedSkillsCache = [];
let installedRulesCount = 0;
let installedPluginsCache = ['filesystem', 'chromium-vision', 'ollama-local'];
let pluginAuthCache = {};
let mcpToolsCache = [];
let activePluginsTab = 'marketplace';

let pluginCatalogCache = [
  { id: 'canva', name: 'Canva', category: 'Design, Creative & Media', icon: '🎨', desc: 'Create, edit, resize, and export Canva designs via Canva MCP.', authType: 'oauth_browser' },
  { id: 'firebase', name: 'Firebase', category: 'Build with Google', icon: '🔥', desc: 'Prototype, build & run apps with Firestore, Auth, Hosting & Cloud Functions.', authType: 'cli_or_token' },
  { id: 'google-dev-docs', name: 'Google Developer Knowledge', category: 'Build with Google', icon: '📚', desc: 'Search official documentation across Google Cloud, Gemini, Android, and Web.', authType: 'none' },
  { id: 'gdrive', name: 'Google Drive', category: 'Google Workspace', icon: '📁', desc: 'Search, read, export, and manage Google Drive files and folders.', authType: 'oauth_browser' },
  { id: 'gmail', name: 'Gmail', category: 'Google Workspace', icon: '✉️', desc: 'Read, search, draft, and send emails directly from your workspace.', authType: 'oauth_browser' },
  { id: 'gcalendar', name: 'Google Calendar', category: 'Google Workspace', icon: '📅', desc: 'Check availability, schedule events, and manage invites.', authType: 'oauth_browser' },
  { id: 'github', name: 'GitHub MCP', category: 'Developer & Data Tools', icon: '🐙', desc: 'Inspect PRs, issues, branches, and repository code via GitHub MCP.', authType: 'token' },
  { id: 'postgres', name: 'PostgreSQL / SQL', category: 'Developer & Data Tools', icon: '🐘', desc: 'Query schemas, inspect tables, and run read-only SQL diagnostics.', authType: 'token' },
  { id: 'docker', name: 'Docker & Containers', category: 'Developer & Data Tools', icon: '🐳', desc: 'Manage containers, compose stacks, and inspect service logs.', authType: 'none' },
  { id: 'chromium-vision', name: 'Chromium Vision', category: 'Developer & Data Tools', icon: '🌐', desc: 'Local Playwright headless browser inspection, screenshots, and DOM checks.', authType: 'none', builtin: true },
  { id: 'filesystem', name: 'Workspace Filesystem', category: 'Developer & Data Tools', icon: '🗂️', desc: 'Workspace-contained file read, write, edit, and grep search.', authType: 'none', builtin: true },
  { id: 'ollama-local', name: 'Ollama Local Engine', category: 'Developer & Data Tools', icon: '⚡', desc: 'Local LLM inference, FIM ghost autocomplete, and reasoning budgets.', authType: 'none', builtin: true },
];

function openSettingsTab() {
  vscode.postMessage({ command: 'openSettings' });
}

function toggleSidebarDrawer(forceState) {
  const backdrop = document.getElementById('sidebar-backdrop');
  if (!backdrop) return;
  const shouldShow = typeof forceState === 'boolean' ? forceState : backdrop.style.display === 'none';
  backdrop.style.display = shouldShow ? 'block' : 'none';
  if (shouldShow) {
    vscode.postMessage({ command: 'listConversations' });
  }
}

function renderSidebarConversations() {
  const listEl = document.getElementById('sidebar-conversations-list');
  if (!listEl) return;
  if (savedConversationsCache.length === 0) {
    listEl.innerHTML = '<div class="history-empty">No conversations yet.</div>';
    return;
  }
  listEl.innerHTML = savedConversationsCache
    .map((c) => {
      const isActive = c.id === activeConversationIdCache ? ' active' : '';
      const shortTime = formatRelativeTime(c.updatedAt).replace(' ago', '');
      return `
        <div class="sidebar-conv-item${isActive}" onclick="loadConversation('${escapeHtml(c.id)}')">
          <span class="sidebar-conv-title">${c.pinned ? '📌 ' : ''}${escapeHtml(c.title || 'New Conversation')}</span>
          <span class="sidebar-conv-time">${shortTime}</span>
          <button class="sidebar-conv-more" onclick="event.stopPropagation(); deleteConversation('${escapeHtml(c.id)}')" title="Delete">✕</button>
        </div>
      `;
    })
    .join('');
}

function openPluginsView() {
  const view = document.getElementById('plugins-view');
  if (!view) return;
  view.style.display = 'flex';
  renderPluginsList(document.getElementById('plugins-search')?.value || '');
}

function switchPluginsTab(tab) {
  activePluginsTab = tab;
  const mpBtn = document.getElementById('pluginsTabMarketplace');
  const inBtn = document.getElementById('pluginsTabInstalled');
  if (mpBtn) mpBtn.classList.toggle('active', tab === 'marketplace');
  if (inBtn) inBtn.classList.toggle('active', tab === 'installed');
  renderPluginsList(document.getElementById('plugins-search')?.value || '');
}

function installPlugin(id) {
  vscode.postMessage({ command: 'installPlugin', id });
}

function signInPlugin(id) {
  vscode.postMessage({ command: 'signInPlugin', id });
}

function uninstallPlugin(id) {
  vscode.postMessage({ command: 'uninstallPlugin', id });
}

function renderPluginActions(p) {
  const isInst = installedPluginsCache.includes(p.id);
  const authState = pluginAuthCache[p.id];
  if (!isInst) {
    return `<button class="plugin-install-btn" onclick="installPlugin('${p.id}')">+ Install</button>`;
  }
  const needsAuth = p.authType && p.authType !== 'none' && authState !== 'connected';
  const authBtn = needsAuth
    ? `<button class="plugin-install-btn" onclick="signInPlugin('${p.id}')">Sign In</button>`
    : (p.authType && p.authType !== 'none' ? `<button class="plugin-install-btn installed" onclick="signInPlugin('${p.id}')" title="Re-authenticate">✓ Connected</button>` : `<span class="plugin-badge installed">✓ Installed</span>`);
  const uninstBtn = p.builtin ? '' : `<button class="plugin-install-btn" style="opacity:0.75;" onclick="uninstallPlugin('${p.id}')" title="Uninstall">✕</button>`;
  return `<div style="display:flex;gap:4px;align-items:center;">${authBtn}${uninstBtn}</div>`;
}

function renderPluginsList(query) {
  const listEl = document.getElementById('plugins-list');
  if (!listEl) return;
  const q = (query || '').trim().toLowerCase();

  if (activePluginsTab === 'installed') {
    const installedItems = pluginCatalogCache.filter(
      (p) => installedPluginsCache.includes(p.id) && (!q || p.name.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q))
    );
    const skillsHtml = installedSkillsCache
      .filter((s) => !q || s.toLowerCase().includes(q))
      .map((s) => `<div class="plugin-card"><div class="plugin-card-top"><span class="plugin-name">🧩 ${escapeHtml(s)}</span><span class="plugin-badge installed">Active Skill</span></div><div class="plugin-meta">Loaded from local skills directory</div></div>`)
      .join('');
    const mcpHtml = mcpToolsCache
      .filter((t) => !q || t.toLowerCase().includes(q))
      .map((t) => `<div class="plugin-card"><div class="plugin-card-top"><span class="plugin-name">🔌 ${escapeHtml(t)}</span><span class="plugin-badge installed">MCP Tool</span></div></div>`)
      .join('');

    listEl.innerHTML = `
      <div class="plugin-section-title">Installed Plugins (${installedItems.length})</div>
      ${installedItems.map((p) => `
        <div class="plugin-card">
          <div class="plugin-card-top">
            <span class="plugin-name">${p.icon} ${escapeHtml(p.name)}</span>
            ${renderPluginActions(p)}
          </div>
          <div class="plugin-meta">${escapeHtml(p.desc)}</div>
        </div>
      `).join('') || '<div class="history-empty">No matching installed plugins.</div>'}
      <div class="plugin-section-title" style="margin-top:12px;">Skills &amp; Rules (${installedSkillsCache.length} skills · ${installedRulesCount} rules)</div>
      ${skillsHtml || '<div class="history-empty">No matching skills.</div>'}
      ${mcpHtml ? `<div class="plugin-section-title" style="margin-top:12px;">MCP Tools (${mcpToolsCache.length})</div>${mcpHtml}` : ''}
    `;
    return;
  }

  const featured = pluginCatalogCache[0];
  const categories = [...new Set(pluginCatalogCache.map((p) => p.category))];
  let html = '';
  if (!q && featured) {
    html += `
      <div class="plugin-featured-card">
        <div class="plugin-featured-badge">Featured</div>
        <div class="plugin-featured-title">${featured.icon} ${escapeHtml(featured.name)}</div>
        <div class="plugin-meta">${escapeHtml(featured.desc)}</div>
        <div style="margin-top:10px;">
          ${renderPluginActions(featured)}
        </div>
      </div>
    `;
  }

  for (const cat of categories) {
    const items = pluginCatalogCache.filter(
      (p) => p.category === cat && (!q || p.name.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q) || cat.toLowerCase().includes(q))
    );
    if (items.length === 0) continue;
    html += `<div class="plugin-section-title" style="margin-top:10px;">${escapeHtml(cat)}</div>`;
    for (const p of items) {
      html += `
        <div class="plugin-card">
          <div class="plugin-card-top">
            <span class="plugin-name">${p.icon} ${escapeHtml(p.name)}</span>
            ${renderPluginActions(p)}
          </div>
          <div class="plugin-meta">${escapeHtml(p.desc)}</div>
        </div>
      `;
    }
  }
  listEl.innerHTML = html || '<div class="history-empty">No matching plugins found.</div>';
}

function closePluginsView() {
  const view = document.getElementById('plugins-view');
  if (view) view.style.display = 'none';
}

function toggleHistoryDrawer(forceState) {
  const drawer = document.getElementById('history-drawer');
  if (!drawer) return;
  const shouldShow = typeof forceState === 'boolean' ? forceState : drawer.style.display === 'none';
  drawer.style.display = shouldShow ? 'flex' : 'none';
  if (shouldShow) {
    selectedHistoryIndex = 0;
    vscode.postMessage({ command: 'listConversations' });
    const searchInput = document.getElementById('history-search');
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
  }
}

function filterConversations(query) {
  selectedHistoryIndex = 0;
  renderConversationsList(query || '');
}

function handleHistoryKeydown(event) {
  if (event.key === 'Escape') {
    event.preventDefault();
    toggleHistoryDrawer(false);
    return;
  }
  if (filteredConversationsCache.length === 0) return;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    selectedHistoryIndex = (selectedHistoryIndex + 1) % filteredConversationsCache.length;
    updateHistorySelection();
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    selectedHistoryIndex = (selectedHistoryIndex - 1 + filteredConversationsCache.length) % filteredConversationsCache.length;
    updateHistorySelection();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    const target = filteredConversationsCache[selectedHistoryIndex];
    if (target) loadConversation(target.id);
  }
}

function updateHistorySelection() {
  const items = document.querySelectorAll('#history-list .history-item');
  items.forEach((el, idx) => {
    el.classList.toggle('selected', idx === selectedHistoryIndex);
    if (idx === selectedHistoryIndex) {
      el.scrollIntoView({ block: 'nearest' });
    }
  });
}

function formatRelativeTime(ts) {
  const diffMs = Date.now() - ts;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function getTimeBucket(conv) {
  if (conv.pinned) return '📌 Pinned';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;
  const sevenDaysAgo = startOfToday - 7 * 86400000;
  if (conv.updatedAt >= startOfToday) return 'Today';
  if (conv.updatedAt >= startOfYesterday) return 'Yesterday';
  if (conv.updatedAt >= sevenDaysAgo) return 'Previous 7 Days';
  return 'Older';
}

function highlightMatch(text, query) {
  const safe = escapeHtml(text || '');
  if (!query) return safe;
  const escapedQ = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return safe.replace(new RegExp(`(${escapedQ})`, 'gi'), '<mark class="history-mark">$1</mark>');
}

function getSearchSnippet(searchableText, query) {
  if (!query || !searchableText) return '';
  const lower = searchableText.toLowerCase();
  const idx = lower.indexOf(query.toLowerCase());
  if (idx === -1) return '';
  const start = Math.max(0, idx - 32);
  const end = Math.min(searchableText.length, idx + query.length + 68);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < searchableText.length ? '...' : '';
  return prefix + searchableText.slice(start, end).replace(/\s+/g, ' ') + suffix;
}

function renderConversationsList(query) {
  const listEl = document.getElementById('history-list');
  if (!listEl) return;
  const q = query.trim();
  const qLower = q.toLowerCase();
  const filtered = savedConversationsCache.filter((c) => {
    if (!qLower) return true;
    return (
      (c.title || '').toLowerCase().includes(qLower) ||
      (c.workspaceName || '').toLowerCase().includes(qLower) ||
      (c.searchableText || '').toLowerCase().includes(qLower)
    );
  });

  filteredConversationsCache = filtered;
  if (selectedHistoryIndex >= filtered.length) selectedHistoryIndex = 0;

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="history-empty">${q ? 'No matching conversations found.' : 'No saved conversations yet. Start chatting!'}</div>`;
    return;
  }

  const groups = {};
  const bucketOrder = ['📌 Pinned', 'Today', 'Yesterday', 'Previous 7 Days', 'Older'];
  for (const c of filtered) {
    const bucket = getTimeBucket(c);
    if (!groups[bucket]) groups[bucket] = [];
    groups[bucket].push(c);
  }

  let flatIndex = 0;
  let html = '';
  for (const bucket of bucketOrder) {
    const items = groups[bucket];
    if (!items || items.length === 0) continue;
    html += `<div class="history-group-label">${bucket}</div>`;
    for (const c of items) {
      const isActive = c.id === activeConversationIdCache ? ' active' : '';
      const isSelected = flatIndex === selectedHistoryIndex ? ' selected' : '';
      const snippet = getSearchSnippet(c.searchableText, q);
      const pinTitle = c.pinned ? 'Unpin' : 'Pin';
      html += `
        <div class="history-item${isActive}${isSelected}" data-idx="${flatIndex}" onclick="loadConversation('${escapeHtml(c.id)}')">
          <div class="history-item-main">
            <div class="history-item-title">${highlightMatch(c.title || 'New Conversation', q)}</div>
            ${snippet ? `<div class="history-item-snippet">${highlightMatch(snippet, q)}</div>` : ''}
            <div class="history-item-meta">
              <span class="history-ws-badge">📁 ${escapeHtml(c.workspaceName || 'Workspace')}</span>
              <span>${formatRelativeTime(c.updatedAt)}</span>
              <span>· ${c.messageCount} msgs</span>
            </div>
          </div>
          <div class="history-item-actions" onclick="event.stopPropagation()">
            <button class="history-action-btn${c.pinned ? ' pinned' : ''}" onclick="togglePinConversation('${escapeHtml(c.id)}')" title="${pinTitle}">📌</button>
            <button class="history-action-btn" onclick="renameConversationPrompt('${escapeHtml(c.id)}', '${escapeHtml(c.title || '')}')" title="Rename">✎</button>
            <button class="history-action-btn delete" onclick="deleteConversation('${escapeHtml(c.id)}')" title="Delete">✕</button>
          </div>
        </div>
      `;
      flatIndex++;
    }
  }
  listEl.innerHTML = html;
}

function loadConversation(id) {
  vscode.postMessage({ command: 'loadConversation', id });
}

function togglePinConversation(id) {
  vscode.postMessage({ command: 'togglePinConversation', id });
}

function renameConversationPrompt(id, currentTitle) {
  const nextTitle = window.prompt('Rename conversation:', currentTitle);
  if (nextTitle && nextTitle.trim()) {
    vscode.postMessage({ command: 'renameConversation', id, title: nextTitle.trim() });
  }
}

function deleteConversation(id) {
  vscode.postMessage({ command: 'deleteConversation', id });
}
