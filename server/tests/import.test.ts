import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { Image } from 'imagescript';
import { Store } from '../store.ts';
import type { Json } from '../database.types.ts';
import { newActivity, parseCreate } from '../game/logic.ts';
import { assertTestDatabase } from '../testing/cloudRun.ts';

let store: Store;
before(async () => { await assertTestDatabase(); store = new Store(); });
after(async () => { await store?.close(); });

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'xmas-legacy-fixture-'));
  const file = join(dir, 'legacy.db'), mediaDir = join(dir, 'media'); mkdirSync(mediaDir);
  const db = new DatabaseSync(file);
  db.exec(`
    create table players(id text primary key, token_hash text, display_name text, created_at text);
    create table activities(id text primary key, join_code text, created_at text, data text, updated_at text);
    create table strokes(drawing_id text primary key, activity_id text, data text);
    create table media(id text primary key, activity_id text, member_id text, purpose text, resource_id text, mime text, file text, created_at text);
    create table request_keys(player_id text, request_id text, fingerprint text, activity_id text);
  `);
  const player = { id: randomUUID(), display_name: 'legacy owner' }, token = randomBytes(32).toString('base64url');
  const now = new Date().toISOString();
  const parsed = parseCreate({ p_name: 'legacy', p_mode: 'anonymous-wishlist', p_max_players: 2, p_request_id: randomUUID() });
  const a = newActivity(player, parsed.input, randomBytes(4).toString('hex').toUpperCase(), now);
  const assetId = randomUUID(), itemId = randomUUID();
  a.wishes.push({ id: randomUUID(), member_id: a.members[0].id, answer: null, revision: 1, status: 'draft', submitted_at: null,
    payload: { items: [{ id: itemId, product_name: 'legacy cup', product_url: 'https://example.com/cup', image_asset_id: assetId }] } });
  db.prepare('insert into players values (?,?,?,?)').run(player.id, createHash('sha256').update(token).digest('hex'), player.display_name, now);
  db.prepare('insert into activities values (?,?,?,?,?)').run(a.id, a.join_code, now, JSON.stringify(a), now);
  db.prepare('insert into media values (?,?,?,?,?,?,?,?)').run(assetId, a.id, a.members[0].id, 'wishlist-image', itemId, 'image/png', `${assetId}.png`, now);
  db.prepare('insert into request_keys values (?,?,?,?)').run(player.id, parsed.requestId, parsed.fingerprint, a.id);
  writeFileSync(join(mediaDir, `${assetId}.png`), await new Image(12, 12).fill(0x345a46ff).encodePNG());
  const run = (apply = false) => spawnSync(process.execPath, ['--no-warnings', 'scripts/migrate-sqlite-to-supabase.mjs', ...(apply ? ['--apply'] : [])], {
    env: { ...process.env, SQLITE_PATH: file, SQLITE_MEDIA_DIR: mediaDir }, encoding: 'utf8', timeout: 30000,
  });
  return { dir, file, db, a, player, token, assetId, mediaDir, run, close: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('legacy import validates offline, commits every table, restores identity/files, and repeats without overwriting live progress', async () => {
  const f = await fixture();
  try {
    const original = readFileSync(f.file);
    const dry = f.run(); assert.equal(dry.status, 0, dry.stderr); assert.match(dry.stdout, /Dry run only/);
    assert.equal(await store.hasActivity(f.a.id), false);
    const applied = f.run(true); assert.equal(applied.status, 0, applied.stderr);
    assert.equal((await store.playerByToken(f.token))?.id, f.player.id);
    const asset = await store.media(f.assetId); assert.ok(asset?.file.startsWith('legacy/'));
    assert.ok((await store.downloadMedia(asset!.file)).length > 0);
    await store.transact(f.a.id, f.player, true, tx => { tx.a.name = 'active progress'; });
    const retry = f.run(true); assert.equal(retry.status, 0, retry.stderr); assert.match(retry.stdout, /already imported/);
    const name = await store.transact(f.a.id, f.player, false, tx => tx.a.name); assert.equal(name, 'active progress');
    assert.deepEqual(readFileSync(f.file), original);
  } finally { f.close(); }
});

test('missing legacy media aborts before any destination writes', async () => {
  const f = await fixture();
  try {
    rmSync(join(f.mediaDir, `${f.assetId}.png`));
    const applied = f.run(true); assert.notEqual(applied.status, 0);
    assert.equal(await store.hasActivity(f.a.id), false);
    assert.equal(await store.playerByToken(f.token), null);
  } finally { f.close(); }
});

test('changed source cannot overwrite an imported room or its existing token hash', async () => {
  const f = await fixture();
  try {
    assert.equal(f.run(true).status, 0);
    f.db.prepare('update activities set data=?').run(JSON.stringify({ ...f.a, name: 'overwrite' }));
    const collision = f.run(true); assert.notEqual(collision.status, 0); assert.match(collision.stderr, /IMPORT_ROOM_CONFLICT/);
    assert.equal(await store.transact(f.a.id, f.player, false, tx => tx.a.name), 'legacy');
  } finally { f.close(); }
});

test('SQL import constraint failure rolls back identities and all rooms, not just the last row', async () => {
  const f = await fixture();
  try {
    const { data: player } = await store.supabase.from('players').select('*').eq('id', f.player.id).maybeSingle(); assert.equal(player, null);
    const result = await store.supabase.rpc('backend_import_legacy', { p_digest: randomUUID(), p_bundle: {
      players: [{ id: f.player.id, token_hash: 'a'.repeat(64), display_name: f.player.display_name, created_at: f.a.created_at }],
      activities: [{ ...f.a, data: f.a }], strokes: [], media: [],
      request_keys: [{ player_id: f.player.id, request_id: randomUUID(), fingerprint: 'x', activity_id: randomUUID() }],
    } as unknown as Json });
    assert.equal(result.error?.code, '23503');
    assert.equal(await store.hasActivity(f.a.id), false);
    const resultPlayer = await store.supabase.from('players').select('id').eq('id', f.player.id).maybeSingle();
    assert.equal(resultPlayer.data, null);
  } finally { f.close(); }
});

test('legacy metadata cannot grant another valid room member access to the owner private image', async () => {
  const f = await fixture();
  try {
    const otherPlayer = randomUUID(), otherMember = randomUUID();
    f.db.prepare('insert into players values (?,?,?,?)').run(otherPlayer, createHash('sha256').update(randomUUID()).digest('hex'), 'another member', f.a.created_at);
    f.a.members.push({ ...structuredClone(f.a.members[0]), id: otherMember, player_id: otherPlayer, role: 'member' });
    f.db.prepare('update activities set data=?').run(JSON.stringify(f.a));
    f.db.prepare('update media set member_id=?').run(otherMember);
    const result = f.run(true);
    assert.notEqual(result.status, 0); assert.match(result.stderr, /Legacy media owner\/resource mismatch/);
    assert.equal(await store.hasActivity(f.a.id), false);
    assert.equal(await store.playerByToken(f.token), null);
  } finally { f.close(); }
});
