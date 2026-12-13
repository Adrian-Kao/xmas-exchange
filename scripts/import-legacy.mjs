// Offline validation first; --apply is explicit. Existing Supabase rooms are never overwritten.
import { createClient } from '@supabase/supabase-js';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const sha = data => createHash('sha256').update(data).digest('hex');
const isUuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const sqlitePath = resolve(process.env.SQLITE_PATH || 'data/giftexchange.db');
const mediaDir = resolve(process.env.SQLITE_MEDIA_DIR || 'data/media');
const db = new DatabaseSync(sqlitePath, { readOnly: true });
let bundle;
try {
  db.exec('BEGIN');
  bundle = {
    players: db.prepare('select * from players order by id').all(),
    activities: db.prepare('select * from activities order by id').all().map(r => ({ ...r, data: JSON.parse(r.data) })),
    strokes: db.prepare('select * from strokes order by drawing_id').all().map(r => ({ ...r, data: JSON.parse(r.data) })),
    media: db.prepare('select * from media order by id').all(),
    request_keys: db.prepare('select * from request_keys order by player_id, request_id').all(),
  };
  db.exec('COMMIT');
} finally { db.close(); }
const players = new Set(bundle.players.map(p => p.id));
const activities = new Map(bundle.activities.map(a => [a.id, a]));
const files = new Map();
const mediaIds = new Set(bundle.media.map(m => m.id));
const mediaById = new Map(bundle.media.map(m => [m.id, m]));
function validateAssetOwner(id, activityId, memberId, resourceId, purpose) {
  if (id === null || id === undefined) return;
  const media = mediaById.get(id);
  if (!media || media.activity_id !== activityId || media.member_id !== memberId
    || media.resource_id !== resourceId || media.purpose !== purpose) throw new Error('Legacy media owner/resource mismatch');
}
function validateAssetReferences(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (key === 'image_asset_id' && child !== null && !mediaIds.has(child)) throw new Error('Missing legacy media metadata');
    validateAssetReferences(child);
  }
}
for (const p of bundle.players) if (!isUuid(p.id) || !/^[a-f0-9]{64}$/i.test(p.token_hash) || !p.display_name) throw new Error('Invalid legacy identity');
for (const a of bundle.activities) {
  if (!isUuid(a.id) || a.data.id !== a.id || a.data.join_code !== a.join_code
    || !players.has(a.data.host_player_id) || !Array.isArray(a.data.members)
    || a.data.members.some(m => !isUuid(m.id) || !players.has(m.player_id))) throw new Error('Invalid legacy activity references');
  if (new Set(a.data.members.map(m => m.id)).size !== a.data.members.length
    || new Set(a.data.members.map(m => m.player_id)).size !== a.data.members.length) throw new Error('Duplicate legacy member');
  validateAssetReferences(a.data);
  for (const wish of a.data.wishes) {
    if (a.data.game_mode === 'draw-wishlist') validateAssetOwner(wish.payload.image_asset_id, a.id, wish.member_id, wish.payload.drawing_id, 'drawing');
    for (const item of wish.payload.items ?? []) validateAssetOwner(item.image_asset_id, a.id, wish.member_id, item.id, 'wishlist-image');
  }
  for (const gift of a.data.gifts) validateAssetOwner(gift.image_asset_id, a.id, gift.owner_id, gift.id, 'gift-image');
}
for (const s of bundle.strokes) {
  const a = activities.get(s.activity_id);
  if (!isUuid(s.drawing_id) || !a?.data.wishes.some(w => w.payload.drawing_id === s.drawing_id)
    || s.data.version !== 1 || !Array.isArray(s.data.strokes)) throw new Error('Invalid legacy drawing reference');
}
for (const m of bundle.media) {
  if (!isUuid(m.id) || !activities.get(m.activity_id)?.data.members.some(member => member.id === m.member_id)
    || !isUuid(m.resource_id) || !['drawing', 'wishlist-image', 'gift-image'].includes(m.purpose)
    || !['image/png', 'image/jpeg', 'image/webp'].includes(m.mime)
    || typeof m.file !== 'string' || basename(m.file) !== m.file || /[\\/]/.test(m.file)) throw new Error('Invalid legacy media reference/path');
  const bytes = readFileSync(join(mediaDir, m.file));
  const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' }[m.mime];
  const path = `legacy/${m.id}/${sha(bytes)}${ext}`;
  files.set(path, { bytes, mime: m.mime });
  m.file = path; m.status = 'committed'; m.expires_at = null;
}
for (const r of bundle.request_keys) if (!players.has(r.player_id) || !activities.has(r.activity_id) || !isUuid(r.request_id)) throw new Error('Invalid legacy request ledger');
const serialized = JSON.stringify(bundle);
if (Buffer.byteLength(serialized) > 16 * 1024 * 1024) throw new Error('Import bundle exceeds 16 MiB; split into independently reviewed exports before import.');
const digest = sha(serialized);
console.log(`Validated: ${bundle.players.length} identities, ${bundle.activities.length} rooms, ${files.size} files. Digest ${digest}`);
if (!process.argv.includes('--apply')) {
  console.log('Dry run only. No database or Storage requests were made. Use --apply after stopping legacy writers and reviewing the backup.');
} else {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('Server-only Supabase URL/key are required for --apply');
  if (process.env.NODE_ENV === 'test' && new URL(url).origin !== 'http://127.0.0.1:56321') throw new Error('Unsafe import test target');
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const bucket = supabase.storage.from(process.env.SUPABASE_MEDIA_BUCKET || 'media');
  const receipt = await supabase.from('backend_imports').select('digest').eq('digest', digest).maybeSingle();
  if (receipt.error) throw receipt.error;
  if (receipt.data) console.log('This exact bundle was already imported; nothing changed.');
  else {
    if (bundle.activities.length) {
      const existing = await supabase.from('activities').select('id').in('id', bundle.activities.map(a => a.id)).limit(1);
      if (existing.error) throw existing.error;
      if (existing.data.length) throw new Error('IMPORT_ROOM_CONFLICT: destination already contains a source room');
    }
    for (const [path, { bytes, mime }] of files) {
      const result = await bucket.upload(path, bytes, { contentType: mime, upsert: false });
      if (result.error) {
        const existing = await bucket.download(path);
        if (existing.error || sha(new Uint8Array(await existing.data.arrayBuffer())) !== sha(bytes)) throw result.error;
      }
    }
    const result = await supabase.rpc('backend_import_legacy', { p_digest: digest, p_bundle: bundle });
    if (result.error) throw result.error;
    console.log(result.data ? 'Import committed atomically.' : 'Concurrent identical import already committed.');
  }
}
