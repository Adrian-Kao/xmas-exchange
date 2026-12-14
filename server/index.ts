// Local dev and optional single-process preview. Vercel imports api/gift.ts.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import express from 'express';
import { createApp } from './app.ts';
import { Store } from './store.ts';
import { fail } from './game/types.ts';

const port = Number(process.env.PORT || 2567);
const host = process.env.HOST || '0.0.0.0';
const distDir = resolve(process.env.DIST_DIR || 'dist');

if (process.env.NODE_ENV === 'test') {
  const { assertTestDatabase } = await import('./testing/cloudRun.ts');
  await assertTestDatabase();
}
const app = express();
app.use('/api', (req, res, next) => {
  res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
  if (req.method === 'OPTIONS') return void res.sendStatus(204);
  next();
});
// Only the local preview supports the pre-Realtime schema while upgrading.
// The Vercel entry point and integration tests always require the shared SQL limit.
class PreviewStore extends Store {
  private attempts = new Map<string, number[]>();
  override async takeSlot(playerId: string, action: 'join' | 'upload') {
    try { return await super.takeSlot(playerId, action); }
    catch (error) {
      if ((error as { code?: string }).code !== 'PGRST202') throw error;
    }
    const key = action + playerId, now = Date.now();
    const since = now - (action === 'join' ? 60_000 : 3600_000);
    const times = (this.attempts.get(key) ?? []).filter(t => t > since);
    if (times.length >= (action === 'join' ? 20 : 30)) fail('RATE_LIMITED');
    this.attempts.set(key, [...times, now]);
  }
}
app.use(createApp(process.env.NODE_ENV === 'test' ? new Store() : new PreviewStore()));
if (existsSync(resolve(distDir, 'index.html'))) {
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.get('/{*path}', (_req, res) => { res.sendFile(resolve(distDir, 'index.html')); });
}
app.listen(port, host, () => console.log(`GiftExchange local preview http://${host}:${port}`));
