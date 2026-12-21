import express from 'express';
import { healthRouter, analyzeRouter, aiRouter, omegaRouter } from './routes';

export function createApp() {
  const app = express();

  // Accept up to ~1MB payloads for source code analysis requests.
  app.use(express.json({ limit: '1mb' }));

  // API routes
  app.use('/api', healthRouter);
  app.use('/api', analyzeRouter);
  app.use('/api', aiRouter);
  app.use('/api', omegaRouter);

  // Basic liveness response (useful during early setup)
  app.get('/', (_req, res) => {
    res.json({ name: 'DevGuardian-AI Backend', status: 'ok' });
  });

  return app;
}
