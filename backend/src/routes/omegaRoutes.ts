import { Router } from 'express';
import { analyzeCodeEngine } from '../analyzers/analyzeEngine';
import { buildTrustedOmegaFindings } from '../omega/trustedFindings';
import { OmegaCliService } from '../omega/omegaCliService';

export const omegaRouter = Router();

const MAX_SOURCE_CHARS = 200000;
const MAX_FINDINGS = 5;
const MAX_CONCURRENT = 1;

let inFlightOmega = 0;

function isLoopbackRequest(req: any): boolean {
  const addr = req.socket?.remoteAddress;
  return addr === '127.0.0.1' ||
    addr === '::1' ||
    addr === '::ffff:127.0.0.1';
}

omegaRouter.get('/omega/status', (req, res) => {
  if (!isLoopbackRequest(req)) {
    return res.status(403).json({ error: 'Local use only' });
  }

  return res.status(200).json({
    status: 'ok',
    omegaCliPath: process.env.OMEGA_CLI_PATH
      ? 'configured' : 'missing',
    model: process.env.OMEGA_ADVISORY_MODEL_ID
      ?? 'qwen2.5-coder:1.5b',
    baseUrl: 'http://127.0.0.1:11434/v1'
  });
});

omegaRouter.post('/omega/advisories', async (req, res) => {
  if (!isLoopbackRequest(req)) {
    return res.status(403).json({ error: 'Local use only' });
  }

  const body = req.body;

  if (!body || typeof body !== 'object') {
    return res.status(400).json({ error: 'Invalid request body' });
  }

  const { sourceCode, language } = body;

  if (Object.keys(body).some(
    key => key !== 'sourceCode' && key !== 'language'
  )) {
    return res.status(400).json({
      error: 'Only sourceCode and language are accepted'
    });
  }

  if (typeof sourceCode !== 'string' || !sourceCode.trim()) {
    return res.status(400).json({ error: 'Source code required' });
  }

  if (sourceCode.length > MAX_SOURCE_CHARS) {
    return res.status(413).json({ error: 'Source code too large' });
  }

  if (language !== 'typescript' && language !== 'javascript') {
    return res.status(400).json({ error: 'Unsupported language' });
  }

  if (inFlightOmega >= MAX_CONCURRENT) {
    return res.status(429).json({ error: 'Omega is busy' });
  }

  inFlightOmega += 1;

  try {
    // Parse using the best matching TS/JS script kind. For React files, TSX/JSX
    // parsing may succeed even when the plain TS/JS parse fails.
    const filenamesToTry = language === 'typescript'
      ? ['input.ts', 'input.tsx']
      : ['input.js', 'input.jsx'];

    let lastAnalysis: any = null;
    for (const filename of filenamesToTry) {
      lastAnalysis = analyzeCodeEngine({
        sourceCode,
        language,
        filename
      });
      if (lastAnalysis.syntaxErrors.length === 0) break;
    }

    const analysis = lastAnalysis;
    if (!analysis || analysis.syntaxErrors.length > 0) {
      return res.status(422).json({
        error: 'Fix syntax errors before requesting advisories'
      });
    }

    const findings = buildTrustedOmegaFindings(
      analysis.ruleFindings ?? [],
      language
    );

    if (findings.length === 0) {
      return res.status(200).json({
        status: 'validated',
        advisories: [],
        message: 'No supported static findings detected'
      });
    }

    const sanitizedFindings = findings.slice(0, MAX_FINDINGS);

    const service = new OmegaCliService({
      spawn: req.app.locals.omegaCliSpawn
    });

    const result = await service.runAdvisories({
      sanitizedFindings
    });

    return res.status(200).json({
      ...result,
      totalFindings: findings.length,
      reviewedFindings: sanitizedFindings.length,
      truncated: findings.length > MAX_FINDINGS
    });

  } catch {
    return res.status(502).json({
      status: 'unavailable',
      error: 'Omega advisory processing failed'
    });
  } finally {
    inFlightOmega -= 1;
  }
});
