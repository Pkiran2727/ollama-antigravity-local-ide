import * as http from 'http';
import * as https from 'https';
import { URL } from 'url';
import { loadOllamaConfig, validateAndNormalizeOllamaUrl, DEFAULT_OLLAMA_BASE_URL } from './config/ollamaConfig';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
}

export interface StreamCallbacks {
  onThought?: (delta: string) => void;
  onContent?: (delta: string) => void;
  onError?: (err: Error) => void;
  onDone?: (fullContent: string, fullThought: string) => void;
}

export class OllamaClient {
  private hostUrl: string;
  private model: string;
  private contextWindow: number;

  constructor(hostUrl?: string, model?: string, contextWindow = 32768) {
    const persisted = loadOllamaConfig();
    const rawHost = hostUrl || persisted.ollamaBaseUrl || DEFAULT_OLLAMA_BASE_URL;
    const check = validateAndNormalizeOllamaUrl(rawHost);
    this.hostUrl = check.valid && check.normalizedUrl ? check.normalizedUrl : DEFAULT_OLLAMA_BASE_URL;
    this.model = model || persisted.selectedModel || '';
    this.contextWindow = contextWindow;
  }

  public updateConfig(hostUrl: string, model: string, contextWindow: number) {
    const check = validateAndNormalizeOllamaUrl(hostUrl);
    if (!check.valid || !check.normalizedUrl) {
      throw new Error(check.error || 'Invalid Ollama server URL');
    }
    this.hostUrl = check.normalizedUrl;
    this.model = model;
    this.contextWindow = contextWindow;
  }

  public getModel(): string {
    return this.model;
  }

  public getHost(): string {
    return this.hostUrl;
  }

  /**
   * Stream chat completion with DeepSeek-R1 <think> tags separation.
   */
  public streamChat(
    messages: ChatMessage[],
    callbacks: StreamCallbacks,
    abortSignal?: AbortSignal
  ): Promise<{ content: string; thought: string }> {
    return new Promise((resolve, reject) => {
      const endpoint = `${this.hostUrl}/api/chat`;
      const url = new URL(endpoint);

      const requestPayload = JSON.stringify({
        model: this.model,
        messages: messages,
        stream: true,
        options: {
          num_ctx: this.contextWindow,
          temperature: 0.2
        }
      });

      const isHttps = url.protocol === 'https:';
      const transport = isHttps ? https : http;

      const req = transport.request(
        {
          hostname: url.hostname,
          port: url.port || (isHttps ? 443 : 80),
          path: url.pathname + url.search,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(requestPayload)
          }
        },
        (res) => {
          if (res.statusCode && res.statusCode >= 400) {
            let errorBody = '';
            res.on('data', (c) => (errorBody += c));
            res.on('end', () => {
              const err = new Error(`Ollama HTTP Error ${res.statusCode}: ${errorBody}`);
              callbacks.onError?.(err);
              reject(err);
            });
            return;
          }

          let fullContent = '';
          let fullThought = '';
          let isThinking = false;
          let buffer = '';

          res.on('data', (chunk: Buffer) => {
            buffer += chunk.toString('utf-8');
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed) {
                continue;
              }

              try {
                const parsed = JSON.parse(trimmed);
                const token: string = parsed.message?.content || '';

                if (!token) {
                  continue;
                }

                // Process DeepSeek-R1 <think> and </think> delimiters
                let remaining = token;
                while (remaining.length > 0) {
                  if (!isThinking) {
                    const thinkStartIdx = remaining.indexOf('<think>');
                    if (thinkStartIdx !== -1) {
                      const before = remaining.substring(0, thinkStartIdx);
                      if (before) {
                        fullContent += before;
                        callbacks.onContent?.(before);
                      }
                      isThinking = true;
                      remaining = remaining.substring(thinkStartIdx + 7);
                    } else {
                      fullContent += remaining;
                      callbacks.onContent?.(remaining);
                      remaining = '';
                    }
                  } else {
                    const thinkEndIdx = remaining.indexOf('</think>');
                    if (thinkEndIdx !== -1) {
                      const thoughtChunk = remaining.substring(0, thinkEndIdx);
                      if (thoughtChunk) {
                        fullThought += thoughtChunk;
                        callbacks.onThought?.(thoughtChunk);
                      }
                      isThinking = false;
                      remaining = remaining.substring(thinkEndIdx + 8);
                    } else {
                      fullThought += remaining;
                      callbacks.onThought?.(remaining);
                      remaining = '';
                    }
                  }
                }
              } catch {
                // Incomplete JSON or malformed line; safely skip
              }
            }
          });

          res.on('end', () => {
            callbacks.onDone?.(fullContent, fullThought);
            resolve({ content: fullContent, thought: fullThought });
          });

          res.on('error', (err) => {
            callbacks.onError?.(err);
            reject(err);
          });
        }
      );

      if (abortSignal) {
        abortSignal.addEventListener('abort', () => {
          req.destroy();
          const abortErr = new Error('Request cancelled by user');
          callbacks.onError?.(abortErr);
          reject(abortErr);
        });
      }

      req.on('error', (err) => {
        callbacks.onError?.(err);
        reject(err);
      });

      req.write(requestPayload);
      req.end();
    });
  }
}
