// Acquire VS Code API
const vscode = acquireVsCodeApi();

const chatContainer = document.getElementById('chat-container');
const userInput = document.getElementById('user-input');
const sendBtn = document.getElementById('send-btn');
const stopBtn = document.getElementById('stop-btn');
const newSessionBtn = document.getElementById('new-session-btn');
const statusIndicator = document.getElementById('status-indicator');

let currentAssistantMessageDiv = null;
let currentThinkBox = null;
let currentThinkContent = null;
let currentTextDiv = null;

// Send prompt
function submitPrompt() {
  const text = userInput.value.trim();
  if (!text) return;

  // Append user message to chat UI
  appendUserMessage(text);
  userInput.value = '';
  userInput.style.height = '60px';

  // Inform extension
  vscode.postMessage({
    type: 'send_prompt',
    prompt: text
  });

  setRunningState(true);
}

function appendUserMessage(text) {
  const msgDiv = document.createElement('div');
  msgDiv.className = 'message user';
  msgDiv.innerHTML = `
    <div class="message-label">You</div>
    <div class="message-text">${escapeHtml(text)}</div>
  `;
  chatContainer.appendChild(msgDiv);
  scrollToBottom();
}

function ensureAssistantContainer() {
  if (!currentAssistantMessageDiv) {
    currentAssistantMessageDiv = document.createElement('div');
    currentAssistantMessageDiv.className = 'message assistant';
    currentAssistantMessageDiv.innerHTML = `<div class="message-label">Antigravity</div>`;
    chatContainer.appendChild(currentAssistantMessageDiv);
  }
}

function setRunningState(isRunning) {
  if (isRunning) {
    sendBtn.style.display = 'none';
    stopBtn.style.display = 'block';
  } else {
    sendBtn.style.display = 'block';
    stopBtn.style.display = 'none';
    statusIndicator.innerHTML = '';
    currentAssistantMessageDiv = null;
    currentThinkBox = null;
    currentThinkContent = null;
    currentTextDiv = null;
  }
}

function scrollToBottom() {
  chatContainer.scrollTop = chatContainer.scrollHeight;
}

function escapeHtml(unsafe) {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Event Listeners
sendBtn.addEventListener('click', submitPrompt);
stopBtn.addEventListener('click', () => {
  vscode.postMessage({ type: 'cancel_task' });
  setRunningState(false);
});

newSessionBtn.addEventListener('click', () => {
  chatContainer.innerHTML = '';
  vscode.postMessage({ type: 'new_session' });
  setRunningState(false);
});

userInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    submitPrompt();
  }
});

// Handle incoming messages from extension backend
window.addEventListener('message', (event) => {
  const msg = event.data;

  switch (msg.type) {
    case 'thought_delta': {
      ensureAssistantContainer();
      if (!currentThinkBox) {
        currentThinkBox = document.createElement('details');
        currentThinkBox.className = 'think-box';
        currentThinkBox.open = true;
        currentThinkBox.innerHTML = `
          <summary>🧠 Thinking Process (DeepSeek-R1)</summary>
          <div class="think-content"></div>
        `;
        currentThinkContent = currentThinkBox.querySelector('.think-content');
        currentAssistantMessageDiv.appendChild(currentThinkBox);
      }
      currentThinkContent.textContent += msg.delta;
      scrollToBottom();
      break;
    }

    case 'content_delta': {
      ensureAssistantContainer();
      // Auto-collapse thinking box once regular content starts arriving
      if (currentThinkBox && currentThinkBox.open) {
        currentThinkBox.open = false;
      }

      if (!currentTextDiv) {
        currentTextDiv = document.createElement('div');
        currentTextDiv.className = 'message-text';
        currentAssistantMessageDiv.appendChild(currentTextDiv);
      }

      currentTextDiv.textContent += msg.delta;
      scrollToBottom();
      break;
    }

    case 'tool_requested': {
      ensureAssistantContainer();
      const toolCard = document.createElement('div');
      toolCard.className = 'tool-card';
      toolCard.id = msg.toolCallId;
      toolCard.innerHTML = `
        <div class="tool-header">
          <span class="tool-name">⚡ Tool: ${escapeHtml(msg.tool)}</span>
          <span class="tool-badge running" id="badge-${msg.toolCallId}">Awaiting Approval</span>
        </div>
        <div class="tool-body">${escapeHtml(JSON.stringify(msg.params, null, 2))}</div>
        <div class="tool-actions" id="actions-${msg.toolCallId}">
          <button class="btn-approve" onclick="approveTool('${msg.toolCallId}')">Approve</button>
          <button class="btn-reject" onclick="rejectTool('${msg.toolCallId}')">Reject</button>
        </div>
      `;
      currentAssistantMessageDiv.appendChild(toolCard);
      scrollToBottom();
      break;
    }

    case 'tool_executed': {
      const card = document.getElementById(msg.toolCallId);
      if (card) {
        const badge = document.getElementById(`badge-${msg.toolCallId}`);
        const actions = document.getElementById(`actions-${msg.toolCallId}`);
        if (actions) actions.style.display = 'none';

        if (msg.result === 'REJECTED_BY_USER') {
          if (badge) {
            badge.className = 'tool-badge rejected';
            badge.textContent = 'Rejected';
          }
        } else {
          if (badge) {
            badge.className = 'tool-badge success';
            badge.textContent = 'Completed';
          }
          const resultBody = document.createElement('div');
          resultBody.className = 'tool-body';
          resultBody.style.borderTop = '1px solid var(--border-color)';
          resultBody.textContent = `[Output]:\n${msg.result}`;
          card.appendChild(resultBody);
        }
      }
      scrollToBottom();
      break;
    }

    case 'status_change': {
      if (msg.status === 'idle') {
        setRunningState(false);
      } else if (msg.status === 'error') {
        setRunningState(false);
        const errDiv = document.createElement('div');
        errDiv.style.color = '#ef4444';
        errDiv.style.fontSize = '12px';
        errDiv.style.padding = '8px 0';
        errDiv.textContent = `❌ ${msg.message || 'An error occurred'}`;
        if (currentAssistantMessageDiv) {
          currentAssistantMessageDiv.appendChild(errDiv);
        } else {
          chatContainer.appendChild(errDiv);
        }
      } else {
        statusIndicator.innerHTML = `<div class="spinner"></div><span>${escapeHtml(msg.message || msg.status)}</span>`;
      }
      scrollToBottom();
      break;
    }
  }
});

// Tool approval handlers attached to window
window.approveTool = function(toolCallId) {
  const actions = document.getElementById(`actions-${toolCallId}`);
  if (actions) actions.style.display = 'none';
  const badge = document.getElementById(`badge-${toolCallId}`);
  if (badge) {
    badge.textContent = 'Executing...';
  }
  vscode.postMessage({
    type: 'tool_approval_response',
    toolCallId: toolCallId,
    approved: true
  });
};

window.rejectTool = function(toolCallId) {
  const actions = document.getElementById(`actions-${toolCallId}`);
  if (actions) actions.style.display = 'none';
  const badge = document.getElementById(`badge-${toolCallId}`);
  if (badge) {
    badge.className = 'tool-badge rejected';
    badge.textContent = 'Rejected';
  }
  vscode.postMessage({
    type: 'tool_approval_response',
    toolCallId: toolCallId,
    approved: false
  });
};
