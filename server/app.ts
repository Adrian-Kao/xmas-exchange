import express from 'express';
import { apiRouter } from './http.ts';
import { Store } from './store.ts';

// Shared by the Vercel Function and the local development entry point.
// No process owns a room, a WebSocket, or a background timer.
export function createApp(store: Store = new Store()) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (_req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    next();
  });
  app.get(['/healthz', '/api/healthz'], (_req, res) => { res.json({ ok: true }); });
  app.use('/api', apiRouter(store));
  const handleError: express.ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err);
    const code = err?.type === 'entity.too.large' ? 413 : err?.type === 'entity.parse.failed' ? 400 : 500;
    res.status(code).json({ error: { code: code === 500 ? 'INTERNAL_ERROR' : 'VALIDATION_FAILED', retryable: code === 500 } });
  };
  app.use(handleError);
  return app;
}
