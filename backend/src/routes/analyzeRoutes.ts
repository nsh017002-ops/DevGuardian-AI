import { Router } from 'express';
import type { SupportedLanguage } from '../analyzers/analyzeEngine';
import { analyzeCodeEngine } from '../analyzers/analyzeEngine';

export type AnalyzeRequestBody = {
  sourceCode: string;
  filename: string;
  language: SupportedLanguage;
};

function isSupportedLanguage(v: unknown): v is SupportedLanguage {
  return v === 'typescript' || v === 'javascript';
}

export const analyzeRouter = Router();

analyzeRouter.post('/analyze', (req, res) => {
  const body = req.body as Partial<AnalyzeRequestBody> | undefined;

  if (!body) {
    return res.status(400).json({ error: 'Missing request body' });
  }

  const { sourceCode, filename, language } = body;

  if (typeof sourceCode !== 'string') {
    return res.status(400).json({ error: 'sourceCode must be a string' });
  }
  if (typeof filename !== 'string' || filename.trim().length === 0) {
    return res.status(400).json({ error: 'filename must be a non-empty string' });
  }
  if (!isSupportedLanguage(language)) {
    return res.status(400).json({ error: 'Unsupported language. Supported: typescript, javascript' });
  }

  try {
    const analysis = analyzeCodeEngine({
      sourceCode,
      filename,
      language
    });

    if (analysis.syntaxErrors.length > 0) {
      return res.status(422).json({
        status: 'ok',
        language: analysis.language,
        syntaxErrors: analysis.syntaxErrors
      });
    }

    return res.status(200).json(analysis);
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Unknown error';

    if (message.toLowerCase().includes('too large')) {
      return res.status(413).json({ error: message });
    }

    return res.status(400).json({ error: message });
  }
});
