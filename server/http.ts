// HTTP 路由：身分、非房間內的函式、圖片上傳／下載。
import { createHash, randomUUID } from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { Image } from 'imagescript';
import * as game from './game/logic.ts';
import { GameError, type Player } from './game/types.ts';
import { textValue, uuid } from './game/validate.ts';
import { callRpc, ROOM_HANDLERS } from './rpc.ts';
import type { Store } from './store.ts';

const MIME_EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };

function sniff(bytes: Uint8Array): string | null {
  if (bytes.length > 24 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return 'image/png';
  if (bytes.length > 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length > 16 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function statusFor(code: string) {
  if (code.startsWith('AUTH_')) return 401;
  if (code === 'ROOM_NOT_FOUND_OR_FORBIDDEN') return 403;
  if (code === 'REVISION_CONFLICT') return 409;
  if (code === 'RATE_LIMITED') return 429;
  if (code === 'INTERNAL_ERROR') return 500;
  return 400;
}

function sendError(res: Response, code: string) {
  res.status(statusFor(code)).json({ error: { code, retryable: code === 'INTERNAL_ERROR' } });
}

export function apiRouter(store: Store) {
  const router = express.Router();
  const auth = async (req: Request): Promise<Player | null> => {
    const header = req.headers.authorization;
    return header?.startsWith('Bearer ') ? store.playerByToken(header.slice(7)) : null;
  };

  // 建立新的訪客身分：只需要暱稱，回傳的 token 由瀏覽器保存。
  router.post('/session', express.json({ limit: '4kb' }), async (req, res) => {
    try {
      const name = textValue(req.body?.nickname, 1, 50)!;
      const { player, token } = await store.createPlayer(name);
      res.json({ player_id: player.id, display_name: player.display_name, token });
    } catch (error) {
      sendError(res, error instanceof GameError ? error.code : 'INTERNAL_ERROR');
    }
  });

  router.get('/me', async (req, res) => {
    const player = await auth(req);
    if (!player) return sendError(res, 'AUTH_EXPIRED');
    res.json({ player_id: player.id, display_name: player.display_name });
  });

  router.post('/rooms/:room/listen', express.json({ limit: '16kb' }), async (req, res) => {
    const player = await auth(req);
    if (!player) return sendError(res, 'AUTH_EXPIRED');
    try {
      const roomId = uuid(req.params.room);
      if (typeof req.body?.access_token !== 'string' || !req.body.access_token) return sendError(res, 'VALIDATION_FAILED');
      await store.transact(roomId, player, false, tx => game.member(tx));
      await store.authorizeListener(roomId, player.id, req.body.access_token);
      res.status(200).json({ ok: true });
    } catch (error) { sendError(res, error instanceof GameError ? error.code : 'INTERNAL_ERROR'); }
  });

  router.post(['/rpc/:name', '/rooms/:room/:view/:name'], express.json({ limit: '2mb' }), async (req, res) => {
    const player = await auth(req);
    if (!player) return sendError(res, req.headers.authorization ? 'AUTH_EXPIRED' : 'AUTH_REQUIRED');
    const { room, view, name } = req.params;
    if (typeof name !== 'string' || (room !== undefined && typeof room !== 'string')) return sendError(res, 'VALIDATION_FAILED');
    if (room && (!Object.hasOwn(ROOM_HANDLERS, name)
      || (view !== 'player' && !(view === 'stage' && name === 'get_stage_view')))) {
      return sendError(res, 'ROOM_NOT_FOUND_OR_FORBIDDEN');
    }
    const result = await callRpc(store, player, name, req.body, room);
    if (result.error) return sendError(res, result.error.code);
    res.json(result);
  });

  // 上傳圖片：驗證格式、重新編碼（去除 EXIF 等中繼資料），通過才寫入活動。
  router.post('/media', express.raw({ type: Object.keys(MIME_EXT), limit: '5mb' }), async (req, res) => {
    const player = await auth(req);
    if (!player) return sendError(res, 'AUTH_REQUIRED');
    let assetId: string | null = null;
    let uploaded = false;
    try {
      const roomId = uuid(req.query.room), resourceId = uuid(req.query.resource);
      const purpose = req.query.purpose as game.MediaPurpose;
      if (!['drawing', 'wishlist-image', 'gift-image'].includes(purpose)) throw new GameError('VALIDATION_FAILED');
      const expected = req.query.revision === undefined || req.query.revision === '' ? null : Number(req.query.revision);
      if (expected !== null && (!Number.isInteger(expected) || expected < 0)) throw new GameError('VALIDATION_FAILED');
      // 每位玩家每小時最多 30 張。
      await store.takeSlot(player.id, 'upload');

      const { m } = await store.transact(roomId, player, false, tx => game.mediaTarget(tx, purpose, resourceId, expected));
      const bytes = req.body instanceof Buffer ? new Uint8Array(req.body) : new Uint8Array();
      const limit = purpose === 'drawing' ? 2 * 1024 * 1024 : 5 * 1024 * 1024;
      const mime = sniff(bytes);
      if (!bytes.length || bytes.length > limit || !mime || mime !== req.headers['content-type'] || (purpose === 'drawing' && mime !== 'image/png')) throw new GameError('MEDIA_INVALID');
      let image: Image;
      try { image = await Image.decode(bytes, { maxPixels: 4194304 }); } catch { throw new GameError('MEDIA_INVALID'); }
      if (image.width > 4096 || image.height > 4096) throw new GameError('MEDIA_INVALID');
      if (purpose === 'drawing') {
        if (image.width !== 800 || image.height !== 500) throw new GameError('MEDIA_INVALID');
        let ink = false;
        for (let i = 0; i < image.bitmap.length; i += 4) {
          if (image.bitmap[i + 3] > 0 && (image.bitmap[i] < 250 || image.bitmap[i + 1] < 250 || image.bitmap[i + 2] < 250)) { ink = true; break; }
        }
        if (!ink) throw new GameError('MEDIA_INVALID');
      }
      const clean = new Image(image.width, image.height);
      clean.bitmap = image.bitmap;
      const normalized = mime === 'image/png' ? await clean.encodePNG() : mime === 'image/jpeg' ? await clean.encodeJPEG({ quality: 90 }) : await clean.encodeWebP({ quality: 90 });
      if (normalized.byteLength > limit) throw new GameError('MEDIA_INVALID');

      assetId = randomUUID();
      const file = `${assetId}${MIME_EXT[mime]}`;
      await store.addMedia({ id: assetId, activity_id: roomId, member_id: m.id, purpose, resource_id: resourceId, mime, file, created_at: new Date().toISOString(), status: 'pending', expires_at: new Date(Date.now() + 3600000).toISOString() });
      await store.uploadMedia(file, normalized, mime);
      uploaded = true;
      const result = await store.transact(roomId, player, true, tx => game.commitMedia(tx, purpose, resourceId, assetId!, expected, { width: clean.width, height: clean.height }), { strokes: purpose === 'drawing', mediaId: assetId });
      res.json({ data: { ...result, sha256: createHash('sha256').update(normalized).digest('hex') } });
    } catch (error) {
      // A failed upload response may still complete in Storage. Keep its pending
      // record until expiry so late objects remain discoverable by cleanup.
      if (assetId && uploaded) await store.abandonMedia(assetId).catch(() => { console.error('[media] cleanup deferred'); });
      if (error instanceof GameError) return sendError(res, error.code);
      console.error('[media]', error);
      sendError(res, 'INTERNAL_ERROR');
    }
  });

  router.get('/media/:room/:asset', async (req, res) => {
    const player = await auth(req);
    if (!player) return sendError(res, 'AUTH_REQUIRED');
    try {
      const roomId = uuid(req.params.room), asset = await store.media(uuid(req.params.asset));
      if (!asset || asset.activity_id !== roomId) throw new GameError('ROOM_NOT_FOUND_OR_FORBIDDEN');
      const allowed = await store.transact(roomId, player, false, tx => game.canReadAsset(tx, asset));
      if (!allowed) throw new GameError('ROOM_NOT_FOUND_OR_FORBIDDEN');
      res.set({ 'Content-Type': asset.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
      const bytes = await store.downloadMedia(asset.file);
      for (let pos = 0; pos < bytes.length; pos += 65536) res.write(bytes.subarray(pos, pos + 65536));
      res.end();
    } catch (error) {
      sendError(res, error instanceof GameError ? error.code : 'INTERNAL_ERROR');
    }
  });

  router.use((_req, res) => sendError(res, 'VALIDATION_FAILED'));
  return router;
}
