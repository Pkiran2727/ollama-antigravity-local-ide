const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('antigravityApi', {
  getWorkspace: () => ipcRenderer.invoke('get-workspace'),
  setWorkspace: (path) => ipcRenderer.invoke('set-workspace', path),
  listFiles: (subDir) => ipcRenderer.invoke('list-files', subDir),
  readFile: (relPath, startLine, endLine) => ipcRenderer.invoke('read-file', relPath, startLine, endLine),
  writeFile: (relPath, content, overwrite) => ipcRenderer.invoke('write-file', relPath, content, overwrite),
  replaceContent: (relPath, target, replacement) => ipcRenderer.invoke('replace-content', relPath, target, replacement),
  runCommand: (command, timeout) => ipcRenderer.invoke('run-command', command, timeout),
  getOllamaConfig: () => ipcRenderer.invoke('ollama-get-config'),
  saveOllamaConfig: (payload) => ipcRenderer.invoke('ollama-save-config', payload),
  resetOllamaConfig: () => ipcRenderer.invoke('ollama-reset-config'),
  testOllamaConnection: (url) => ipcRenderer.invoke('ollama-test-connection', url),

  // Streaming Ollama
  streamOllama: (config, callbacks) => {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const onThought = (event, delta) => callbacks.onThought(delta);
    const onContent = (event, delta) => callbacks.onContent(delta);
    const onError = (event, error) => {
      cleanup();
      callbacks.onError(error);
    };
    const onDone = () => {
      cleanup();
      callbacks.onDone();
    };

    function cleanup() {
      ipcRenderer.removeListener(`ollama-thought-${requestId}`, onThought);
      ipcRenderer.removeListener(`ollama-content-${requestId}`, onContent);
      ipcRenderer.removeListener(`ollama-error-${requestId}`, onError);
      ipcRenderer.removeListener(`ollama-done-${requestId}`, onDone);
    }

    ipcRenderer.on(`ollama-thought-${requestId}`, onThought);
    ipcRenderer.on(`ollama-content-${requestId}`, onContent);
    ipcRenderer.on(`ollama-error-${requestId}`, onError);
    ipcRenderer.on(`ollama-done-${requestId}`, onDone);

    ipcRenderer.send('ollama-stream-request', { ...config, requestId });
    return requestId;
  },

  cancelOllamaStream: (requestId) => {
    if (typeof requestId === 'string' && requestId) {
      ipcRenderer.send('ollama-cancel-stream', requestId);
    }
  }
});
