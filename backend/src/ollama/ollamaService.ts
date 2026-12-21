import { setTimeout as setNodeTimeout } from 'node:timers';

export type OllamaConfig = {
  /** Must be loopback-only (e.g., http://127.0.0.1:11434). */
  baseUrl: string;
  /** Model name to check availability for and (later) to generate with. */
  model: string;
  /** Request timeout (ms). */
  requestTimeoutMs: number;
  /** Default max tokens for generate. */
  defaultNumPredict: number;
  /** Default temperature for generate. */
  temperature: number;
};

export type OllamaTagsResponse = {
  models?: Array<{ name: string }>;
};

export type OllamaGenerateResponse = {
  response?: string;
  done_reason?: string;
  // Ollama may include token counts; kept generic.
  eval_count?: number;
  prompt_eval_count?: number;
  // stream:false response should still be JSON.
};

export type OllamaConnectionStatus =
  | 'available'
  | 'unavailable'
  | 'timeout'
  | 'invalid_base_url'
  | 'malformed_response'
  | 'model_missing'
  | 'redirect_detected'
  | 'error';

export type OllamaStatus = {
  ollamaAvailability: boolean;
  configuredModel: string;
  modelAvailable: boolean;
  connectionStatus: OllamaConnectionStatus;
  error?: string;
};

const DEFAULT_BASE_URL = 'http://127.0.0.1:11434';
const DEFAULT_MODEL = 'qwen2.5-coder:1.5b';

function getEnv(name: string): string | undefined {
  const v = process.env[name];
  if (!v) return undefined;
  return v;
}

export function getOllamaConfigFromEnv(): OllamaConfig {
  const baseUrl = getEnv('OLLAMA_BASE_URL') ?? DEFAULT_BASE_URL;
  const model = getEnv('OLLAMA_MODEL') ?? DEFAULT_MODEL;

  const requestTimeoutMs = (() => {
    const raw = getEnv('OLLAMA_REQUEST_TIMEOUT_MS');
    const n = raw ? Number(raw) : 180_000;
    if (!Number.isFinite(n) || n <= 0) return 180_000;
    return n;
  })();

  const defaultNumPredict = (() => {
    const raw = getEnv('OLLAMA_DEFAULT_NUM_PREDICT');
    const n = raw ? Number(raw) : 768;
    if (!Number.isFinite(n) || n <= 0) return 768;
    return n;
  })();

  const temperature = (() => {
    const raw = getEnv('OLLAMA_TEMPERATURE');
    const n = raw ? Number(raw) : 0.2;
    if (!Number.isFinite(n) || n <= 0) return 0.2;
    return n;
  })();

  // Validate baseUrl loopback-only.
  const url = new URL(baseUrl);
  const hostname = url.hostname;

  const isLoopback = hostname === '127.0.0.1' || hostname === 'localhost';
  if (!isLoopback) {
    // We keep this as part of the service status rather than throwing.
    return {
      baseUrl,
      model,
      requestTimeoutMs,
      defaultNumPredict,
      temperature
    };
  }

  // Prevent arbitrary paths (keep host+port only).
  const pathname = url.pathname;
  if ([...pathname].some(char => char !== '/')) {
    return {
      baseUrl,
      model,
      requestTimeoutMs,
      defaultNumPredict,
      temperature
    };
  }

  return {
    baseUrl,
    model,
    requestTimeoutMs,
    defaultNumPredict,
    temperature
  };
}

function isLoopbackUrl(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl);
    const hostname = url.hostname;
    return hostname === '127.0.0.1' || hostname === 'localhost';
  } catch {
    return false;
  }
}

function validateNoRedirect(status: number, headers: Headers): void {
  // With redirect:'manual', fetch will not follow, but we can still receive 3xx.
  if (status >= 300 && status < 400) {
    const location = headers.get('location');
    if (location) {
      throw new Error('redirect_detected');
    }
  }
}

function withTimeout(signal: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
  const timeout = setNodeTimeout(() => controller.abort(new Error('timeout')), timeoutMs);

  const onAbort = () => controller.abort(new Error('aborted'));
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeout);
      controller.abort(signal.reason);
    } else {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    abort: () => controller.abort(new Error('aborted')),
    cleanup: () => {
      clearTimeout(timeout);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  };
}

export class OllamaService {
  private readonly config: OllamaConfig;

  constructor(config: OllamaConfig) {
    this.config = config;
  }

  getConfiguredModel() {
    return this.config.model;
  }

  async checkStatus(): Promise<OllamaStatus> {
    const configuredModel = this.config.model;

    if (!isLoopbackUrl(this.config.baseUrl)) {
      return {
        ollamaAvailability: false,
        configuredModel,
        modelAvailable: false,
        connectionStatus: 'invalid_base_url',
        error: 'OLLAMA_BASE_URL must be a loopback URL (127.0.0.1 or localhost).'
      };
    }

    const controller = withTimeout(undefined, this.config.requestTimeoutMs);
    try {
      const url = new URL('/api/tags', this.config.baseUrl).toString();

      const res = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        redirect: 'manual'
      });

      validateNoRedirect(res.status, res.headers);

      if (!res.ok) {
        return {
          ollamaAvailability: false,
          configuredModel,
          modelAvailable: false,
          connectionStatus: 'unavailable',
          error: `HTTP ${res.status}`
        };
      }

      const data = (await res.json().catch(() => null)) as OllamaTagsResponse | null;

      if (!data || !Array.isArray(data.models)) {
        return {
          ollamaAvailability: true,
          configuredModel,
          modelAvailable: false,
          connectionStatus: 'malformed_response',
          error: 'Malformed /api/tags response (missing models[]).'
        };
      }

      const names = data.models.map((m) => m.name).filter(Boolean);
      const modelAvailable = names.includes(configuredModel);

      return {
        ollamaAvailability: true,
        configuredModel,
        modelAvailable,
        connectionStatus: modelAvailable ? 'available' : 'model_missing'
      };
    } catch (e) {
      if (e instanceof Error && e.message === 'timeout') {
        return {
          ollamaAvailability: false,
          configuredModel,
          modelAvailable: false,
          connectionStatus: 'timeout',
          error: 'Request to Ollama timed out.'
        };
      }

      if (e instanceof Error && e.message === 'redirect_detected') {
        return {
          ollamaAvailability: false,
          configuredModel,
          modelAvailable: false,
          connectionStatus: 'redirect_detected',
          error: 'Redirects are not allowed.'
        };
      }

      return {
        ollamaAvailability: false,
        configuredModel,
        modelAvailable: false,
        connectionStatus: 'unavailable',
        error: e instanceof Error ? e.message : 'Unknown error'
      };
    } finally {
      controller.cleanup();
    }
  }

  /**
   * Internal (not exposed publicly yet): generate text via Ollama.
   * - stream:false
   * - temperature fixed at 0.2 by default
   * - num_predict configurable, default 768
   * - validates response + detects truncation/empty output
   */
  async generateText(
    prompt: string,
    opts?: {
      model?: string;
      numPredict?: number;
      signal?: AbortSignal;
      // Optional Ollama response format (when supported by the running Ollama backend).
      // Example: format: 'json'
      format?: string;
    }
  ): Promise<{ text: string; truncated: boolean; doneReason?: string }> {
    if (!isLoopbackUrl(this.config.baseUrl)) {
      throw new Error('invalid_base_url');
    }

    const model = opts?.model ?? this.config.model;
    const numPredict = opts?.numPredict ?? this.config.defaultNumPredict;
    const format = opts?.format;

    const timeoutWrap = withTimeout(opts?.signal, this.config.requestTimeoutMs);

    try {
      const url = new URL('/api/generate', this.config.baseUrl).toString();

      const res = await fetch(url, {
        method: 'POST',
        signal: timeoutWrap.signal,
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          prompt,
          stream: false,
          temperature: this.config.temperature,
          ...(format ? { format } : {}),
          options: {
            num_predict: numPredict
          }
        })
      });

      validateNoRedirect(res.status, res.headers);

      if (!res.ok) {
        throw new Error(`Ollama generate failed (HTTP ${res.status})`);
      }

      const data = (await res.json().catch(() => null)) as OllamaGenerateResponse | null;
      if (!data) {
        throw new Error('Malformed Ollama response');
      }

      const text = typeof data.response === 'string' ? data.response : '';
      const doneReason = data.done_reason;

      const truncated = doneReason === 'length';

      if (!text.trim()) {
        throw new Error('Empty Ollama response');
      }

      return { text, truncated, doneReason };
    } finally {
      timeoutWrap.cleanup();
    }
  }
}
