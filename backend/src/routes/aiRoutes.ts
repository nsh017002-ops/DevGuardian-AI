import { Router } from 'express';

import { OllamaService, getOllamaConfigFromEnv } from '../ollama/ollamaService';
import { generateAiSuggestions, AiSuggestionsError } from '../ai/aiSuggestionService';

export const aiRouter = Router();

const MAX_SOURCE_CHARS = 200_000;

function isLoopbackRequest(req: any): boolean {
  const addr: string | undefined = req?.socket?.remoteAddress;
  if (!addr) return false;

  // IPv4-mapped IPv6: ::ffff:127.0.0.1
  if (addr.startsWith('::ffff:')) {
    const v4 = addr.replace('::ffff:', '');
    return v4 === '127.0.0.1';
  }

  return addr === '127.0.0.1' || addr === '::1';
}

let inFlightSuggestions = 0;
const maxConcurrentSuggestions = Number(process.env.AI_SUGGESTIONS_MAX_CONCURRENCY ?? '2');

aiRouter.get('/ai/status', async (_req, res) => {
  const config = getOllamaConfigFromEnv();
  const service = new OllamaService(config);

  const status = await service.checkStatus();

  res.status(200).json({
    status: 'ok',
    ...status
  });
});

type AiSuggestionRequestBody = {
  sourceCode: string;
  filename: string;
  language: 'typescript' | 'javascript';
};

function isSupportedLanguage(v: unknown): v is 'typescript' | 'javascript' {
  return v === 'typescript' || v === 'javascript';
}

aiRouter.post('/ai/suggestions', async (req, res) => {
  if (!isLoopbackRequest(req)) {
    return res.status(403).json({ error: 'AI suggestions are restricted to local use.' });
  }

  const body = req.body as Partial<AiSuggestionRequestBody> | undefined;
  if (!body) return res.status(400).json({ error: 'Missing request body' });

  const { sourceCode, filename, language } = body;

  if (typeof sourceCode !== 'string') return res.status(400).json({ error: 'sourceCode must be a string' });
  if (typeof filename !== 'string' || filename.trim().length === 0) return res.status(400).json({ error: 'filename must be a non-empty string' });
  if (!isSupportedLanguage(language)) return res.status(400).json({ error: 'Unsupported language. Supported: typescript, javascript' });

  if (sourceCode.length === 0) return res.status(400).json({ error: 'sourceCode must not be empty' });
  if (sourceCode.length > MAX_SOURCE_CHARS) return res.status(413).json({ error: 'sourceCode too large' });

  if (inFlightSuggestions >= maxConcurrentSuggestions) {
    return res.status(429).json({ error: 'Too many concurrent AI suggestion requests. Please retry.' });
  }

  const config = getOllamaConfigFromEnv();
  const ollamaService = new OllamaService(config);
  const ollamaStatus = await ollamaService.checkStatus();

  if (!ollamaStatus.ollamaAvailability) {
    return res.status(503).json({
      error: 'Local Ollama is unavailable',
      connectionStatus: ollamaStatus.connectionStatus,
      configuredModel: ollamaStatus.configuredModel
    });
  }

  if (!ollamaStatus.modelAvailable) {
    return res.status(503).json({
      error: 'Configured Ollama model is missing',
      connectionStatus: ollamaStatus.connectionStatus,
      configuredModel: ollamaStatus.configuredModel
    });
  }

  inFlightSuggestions += 1;

  const abortController = new AbortController();
  req.on('close', () => {
    abortController.abort();
  });

  try {
    const timeoutSignal = abortController.signal;
    const { analysis, ai } = await generateAiSuggestions({
      request: {
        sourceCode,
        filename,
        language
      },
      ollamaService,
      timeoutSignal
    });

    return res.status(200).json({
      status: 'ok',
      language: analysis.language,
      filename: filename,
      metrics: analysis.metrics,
      quality: analysis.quality,
      ruleFindings: analysis.ruleFindings ?? [],
      ai
    });
  } catch (e) {
    const err = e as any;

    if (err instanceof AiSuggestionsError) {
      if (err.code === 'invalid_syntax') {
        const details = err.details as any;
        return res.status(422).json({
          status: 'ok',
          language: details?.language ?? language,
          syntaxErrors: details?.syntaxErrors ?? []
        });
      }

      // Truncation or malformed model output.
      if (err.code === 'truncated_ai_output') {
        return res.status(502).json({ error: 'AI output truncated', code: err.code });
      }
      if (err.code === 'malformed_ai_output' || err.code === 'empty_ai_output' || err.code === 'ai_output_too_large') {
        return res.status(502).json({ error: 'AI output is invalid', code: err.code });
      }

      return res.status(500).json({ error: err.message, code: err.code });
    }

    const msg = err instanceof Error ? err.message : 'Unknown error';

    if (msg.toLowerCase().includes('timeout')) {
      return res.status(504).json({ error: 'AI generation timed out', code: 'timeout' });
    }

    if (msg === 'invalid_base_url') {
      return res.status(400).json({ error: 'Invalid Ollama base URL', code: 'invalid_base_url' });
    }

    return res.status(500).json({ error: msg, code: 'generation_failed' });
  } finally {
    inFlightSuggestions -= 1;
  }
});
