const fs = require('fs');
const path = require('path');
const os = require('os');

const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
const NON_LOOPBACK_WARNING =
  'Your prompts and relevant application data may be sent to the configured Ollama server. Only connect to a server you trust.';

function getDefaultConfigPath() {
  return path.join(os.homedir(), '.antigravity', 'ollama-config.json');
}

function isLoopbackHostname(hostname) {
  const h = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

/**
 * Strips brackets from IPv6 hostnames (e.g. `[::1]` -> `::1`) so Node's
 * `http.request` / `https.request` `hostname` option does not fail with ENOTFOUND.
 */
function normalizeRequestHostname(hostname) {
  return (hostname || '').replace(/^\[|\]$/g, '');
}

/**
 * Computes model dropdown state without silently selecting the first model
 * when the previously selected model is missing or no model was selected.
 */
function resolveModelSelection(models, previousModel) {
  const list = Array.isArray(models) ? models.filter((m) => m && m.name) : [];
  if (list.length === 0) {
    return {
      selectedModel: '',
      missingModelWarning: previousModel
        ? `Selected model "${previousModel}" is unavailable because no models are installed on this server.`
        : null,
      placeholder: '-- No models installed --',
    };
  }

  const hasPrevious = Boolean(previousModel && list.some((m) => m.name === previousModel));
  if (hasPrevious) {
    return {
      selectedModel: previousModel,
      missingModelWarning: null,
      placeholder: '-- Select a model --',
    };
  }

  return {
    selectedModel: '',
    missingModelWarning: previousModel
      ? `Selected model "${previousModel}" is unavailable on this server. Please choose another model.`
      : null,
    placeholder: '-- Select a model --',
  };
}

/**
 * Validates and normalizes a user-provided Ollama server URL or IP:port.
 * Accepts http/https, IPv4, IPv6, hostnames, optional missing scheme.
 * Rejects credentials, query strings, fragments, unsupported protocols, invalid ports.
 * Strips trailing slashes and duplicate `/api` suffixes.
 */
function validateAndNormalizeOllamaUrl(rawInput) {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    return { valid: false, error: 'Invalid URL: Please enter an Ollama server URL or IP address.' };
  }

  let candidate = rawInput.trim();

  // Reject explicit non-http(s) protocols before prepending default scheme
  const schemeMatch = candidate.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//);
  if (schemeMatch) {
    const proto = schemeMatch[1].toLowerCase();
    if (proto !== 'http' && proto !== 'https') {
      return { valid: false, error: `Unsupported protocol "${proto}://". Use http:// or https://.` };
    }
  } else {
    // Reject scheme-like prefixes without // (e.g. javascript:, ftp:)
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:(?!\d+$)/.test(candidate) && !candidate.startsWith('[')) {
      return { valid: false, error: 'Invalid URL: Unsupported protocol or malformed address.' };
    }
    candidate = `http://${candidate}`;
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, error: 'Invalid URL: Could not parse server address.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: `Unsupported protocol "${parsed.protocol}". Use http: or https:.` };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Invalid URL: Embedded usernames and passwords are not allowed.' };
  }

  if (parsed.search || parsed.hash) {
    return { valid: false, error: 'Invalid URL: Query strings and URL fragments are not allowed.' };
  }

  if (!parsed.hostname) {
    return { valid: false, error: 'Invalid URL: Missing hostname or IP address.' };
  }

  const bareHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (bareHost === '0.0.0.0' || bareHost === '::') {
    return { valid: false, error: 'Invalid URL: Bind-all address (0.0.0.0 / ::) cannot be used as a client endpoint.' };
  }

  // Validate port explicitly if present in input
  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return { valid: false, error: 'Invalid URL: Port must be between 1 and 65535.' };
    }
  }

  // Strip trailing slashes and accidental `/api` path suffix
  let pathname = (parsed.pathname || '').replace(/\/+$/, '');
  if (pathname.toLowerCase() === '/api') {
    pathname = '';
  } else if (pathname.length > 0) {
    return { valid: false, error: 'Invalid URL: Unexpected path. Provide only the server base URL (e.g. http://127.0.0.1:11434).' };
  }

  const normalizedUrl = `${parsed.protocol}//${parsed.host}${pathname}`;
  const isLoopback = isLoopbackHostname(parsed.hostname);

  return {
    valid: true,
    normalizedUrl,
    isLoopback,
    warning: isLoopback ? null : NON_LOOPBACK_WARNING,
  };
}

function loadOllamaConfig(configPath = getDefaultConfigPath()) {
  let fileData = {};
  if (fs.existsSync(configPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (raw && typeof raw === 'object') {
        fileData = raw;
      }
    } catch {
      fileData = {};
    }
  }

  let baseUrl = DEFAULT_OLLAMA_BASE_URL;
  if (typeof fileData.ollamaBaseUrl === 'string' && fileData.ollamaBaseUrl.trim() && fileData.isUserConfigured !== false) {
    const check = validateAndNormalizeOllamaUrl(fileData.ollamaBaseUrl);
    if (check.valid) baseUrl = check.normalizedUrl;
  } else if (process.env.ANTIGRAVITY_OLLAMA_BASE_URL) {
    const envCheck = validateAndNormalizeOllamaUrl(process.env.ANTIGRAVITY_OLLAMA_BASE_URL);
    if (envCheck.valid) baseUrl = envCheck.normalizedUrl;
  }

  return {
    ...fileData,
    ollamaBaseUrl: baseUrl,
    selectedModel: typeof fileData.selectedModel === 'string' ? fileData.selectedModel : '',
  };
}

function saveOllamaConfig(patch, configPath = getDefaultConfigPath()) {
  const existing = fs.existsSync(configPath) ? (() => {
    try {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      return raw && typeof raw === 'object' ? raw : {};
    } catch {
      return {};
    }
  })() : {};

  let nextUrl = existing.ollamaBaseUrl || DEFAULT_OLLAMA_BASE_URL;
  if (patch && typeof patch.ollamaBaseUrl === 'string') {
    const check = validateAndNormalizeOllamaUrl(patch.ollamaBaseUrl);
    if (!check.valid) {
      throw new Error(check.error);
    }
    nextUrl = check.normalizedUrl;
  }

  const merged = {
    ...existing,
    ...(patch || {}),
    ollamaBaseUrl: nextUrl,
    isUserConfigured: patch && typeof patch.isUserConfigured === 'boolean' ? patch.isUserConfigured : true,
    updatedAt: new Date().toISOString(),
  };

  const dir = path.dirname(configPath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmpPath = `${configPath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(merged, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, configPath);
  return merged;
}

function resetOllamaConfig(configPath = getDefaultConfigPath()) {
  return saveOllamaConfig(
    {
      ollamaBaseUrl: DEFAULT_OLLAMA_BASE_URL,
      selectedModel: '',
    },
    configPath
  );
}

/**
 * Tests connection to an Ollama server and discovers installed models via GET /api/tags.
 */
async function testOllamaConnection(rawUrl, options = {}) {
  const validation = validateAndNormalizeOllamaUrl(rawUrl);
  if (!validation.valid) {
    return {
      ok: false,
      status: 'Invalid URL',
      message: validation.error,
      endpoint: rawUrl,
      models: [],
      modelCount: 0,
      isLoopback: false,
      warning: null,
    };
  }

  const timeoutMs = typeof options.timeoutMs === 'number' ? options.timeoutMs : 5000;
  const fetchFn = options.fetchFn || globalThis.fetch;
  const controller = new AbortController();
  const externalSignal = options.signal;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(`${validation.normalizedUrl}/api/tags`, {
      method: 'GET',
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        ok: false,
        status: res.status >= 500 ? 'Server unavailable' : 'Not connected',
        message: `Server responded with HTTP ${res.status}`,
        endpoint: validation.normalizedUrl,
        models: [],
        modelCount: 0,
        isLoopback: validation.isLoopback,
        warning: validation.warning,
      };
    }

    const data = await res.json();
    const models = Array.isArray(data?.models)
      ? data.models.map((m) => ({
          name: m.name || m.model,
          size: m.size || 0,
          details: m.details || {},
        })).filter((m) => m.name)
      : [];

    if (models.length === 0) {
      return {
        ok: true,
        status: 'No models installed',
        message: `Connected to ${validation.normalizedUrl}, but no models are installed.`,
        endpoint: validation.normalizedUrl,
        models: [],
        modelCount: 0,
        isLoopback: validation.isLoopback,
        warning: validation.warning,
      };
    }

    return {
      ok: true,
      status: 'Connected',
      message: `Connected to ${validation.normalizedUrl} (${models.length} model${models.length === 1 ? '' : 's'} discovered)`,
      endpoint: validation.normalizedUrl,
      models,
      modelCount: models.length,
      isLoopback: validation.isLoopback,
      warning: validation.warning,
    };
  } catch (err) {
    const isAbort = err && (err.name === 'AbortError' || /abort|timeout/i.test(err.message || ''));
    return {
      ok: false,
      status: isAbort ? 'Request timed out' : 'Server unavailable',
      message: isAbort
        ? `Connection to ${validation.normalizedUrl} timed out after ${timeoutMs}ms.`
        : `Unable to reach ${validation.normalizedUrl}. Ensure Ollama is running and reachable.`,
      endpoint: validation.normalizedUrl,
      models: [],
      modelCount: 0,
      isLoopback: validation.isLoopback,
      warning: validation.warning,
    };
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

module.exports = {
  DEFAULT_OLLAMA_BASE_URL,
  NON_LOOPBACK_WARNING,
  getDefaultConfigPath,
  isLoopbackHostname,
  normalizeRequestHostname,
  resolveModelSelection,
  validateAndNormalizeOllamaUrl,
  loadOllamaConfig,
  saveOllamaConfig,
  resetOllamaConfig,
  testOllamaConnection,
};
