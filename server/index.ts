// GiftExchange 伺服器：一個 Node 程式同時負責
//   1. Colyseus 即時房間（/matchmake 與 WebSocket）
//   2. HTTP API（/api）
//   3. 正式版的前端網頁（dist/）
// 持久化資料與私密圖片存於 Supabase；Node 負責身分驗證與玩法規則。
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import express from 'express';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { GiftRoom } from './GiftRoom.ts';
import { apiRouter } from './http.ts';
import { Store } from './store.ts';

const port = Number(process.env.PORT || 2567);
const host = process.env.HOST || '0.0.0.0';
const distDir = resolve(process.env.DIST_DIR || 'dist');

if (process.env.NODE_ENV === 'test') {
  const { assertTestDatabase } = await import('./tests/guard.ts');
  await assertTestDatabase();
}
const store = new Store();
GiftRoom.store = store;

const server = new Server({
  greet: false,
  transport: new WebSocketTransport(),
  express: app => {
    app.disable('x-powered-by');
    // 開發時前端在 Vite（5173），API 在這裡（2567）；用 Bearer token 驗證，不用 cookie，所以允許跨來源。
    app.use('/api', (req, res, next) => {
      res.set({ 'Access-Control-Allow-Origin': req.headers.origin || '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', Vary: 'Origin' });
      if (req.method === 'OPTIONS') return void res.sendStatus(204);
      next();
    });
    app.use('/api', apiRouter(store));
    app.get('/healthz', (_req, res) => { res.json({ ok: true }); });
    if (existsSync(resolve(distDir, 'index.html'))) {
      app.use(express.static(distDir, { index: false, maxAge: '1h' }));
      // 單頁應用：/join/邀請碼、/room/... 等網址都回傳 index.html。
      app.use((req, res, next) => {
        if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/matchmake')) return next();
        res.sendFile(resolve(distDir, 'index.html'));
      });
    }
  },
});
server.define('gift', GiftRoom).filterBy(['activityId']);
server.onShutdown(() => store.close());

await server.listen(port, host);
console.log(`GiftExchange 伺服器已啟動：http://127.0.0.1:${port}（Supabase）`);
