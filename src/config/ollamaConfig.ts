import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

export const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
export const NON_LOOPBACK_WARNING =
  'Your prompts and relevant application data may be sent to the configured Ollama server. Only connect to a server you trust.';

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  isLoopback?: boolean;
  warning?: string | null;
  error?: string;
}

export interface OllamaUserConfig {
  ollamaBaseUrl: string;
  selectedModel: string;
  updatedAt?: string;
  [key: string]: any;
}

export function getDefaultConfigPath(): string {
  return path.join(os.homedir(), '.antigravity', 'ollama-config.json');
}

export function isLoopbackHostname(hostname: string): boolean {
  const h = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

export function validateAndNormalizeOllamaUrl(rawInput: string): UrlValidationResult {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    return { valid: false, error: 'Invalid URL: Please enter an Ollama server URL or IP address.' };
  }

  let candidate = rawInput.trim();
  const schemeMatch = candidate.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//);
  if (schemeMatch) {
    const proto = schemeMatch[1].toLowerCase();
    if (proto !== 'http' && proto !== 'https') {
      return { valid: false, error: `Unsupported protocol "${proto}://". Use http:// or https://.` };
    }
  } else {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:(?!\d+$)/.test(candidate) && !candidate.startsWith('[')) {
      return { valid: false, error: 'Invalid URL: Unsupported protocol or malformed address.' };
    }
    candidate = `http://${candidate}`;
  }

  let parsed: URL;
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
  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return { valid: false, error: 'Invalid URL: Port must be between 1 and 65535.' };
    }
  }

  let pathname = (parsed.pathname || '').replace(/\/+$/, '');
  if (pathname.toLowerCase() === '/api') {
    pathname = '';
  } else if (pathname.length > 0) {
    return { valid: false, error: 'Invalid URL: Unexpected path. Provide only the server base URL.' };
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

export function loadOllamaConfig(configPath: string = getDefaultConfigPath()): OllamaUserConfig {
  let fileData: Record<string, any> = {};
  if (fs.existsSync(configPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (raw && typeof raw === 'object') fileData = raw;
    } catch {
      fileData = {};
    }
  }

  let baseUrl = DEFAULT_OLLAMA_BASE_URL;
  if (typeof fileData.ollamaBaseUrl === 'string' && fileData.ollamaBaseUrl.trim() && fileData.isUserConfigured !== false) {
    const check = validateAndNormalizeOllamaUrl(fileData.ollamaBaseUrl);
    if (check.valid && check.normalizedUrl) baseUrl = check.normalizedUrl;
  } else if (process.env.ANTIGRAVITY_OLLAMA_BASE_URL) {
    const envCheck = validateAndNormalizeOllamaUrl(process.env.ANTIGRAVITY_OLLAMA_BASE_URL);
    if (envCheck.valid && envCheck.normalizedUrl) baseUrl = envCheck.normalizedUrl;
  }

  return {
    ...fileData,
    ollamaBaseUrl: baseUrl,
    selectedModel: typeof fileData.selectedModel === 'string' ? fileData.selectedModel : '',
  };
}
