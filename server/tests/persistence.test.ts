import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { before, after, test } from 'node:test';
import type pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { Image } from 'imagescript';
import { Store } from '../store.ts';
import { openTestConnection } from '../testing/cloudRun.ts';
import { startServer, newPlayer, http, rejects, connect, observe, waitFor, upload, type TestServer, type TestPlayer } from './helpers.ts';

let first: TestServer, second: TestServer, store: Store, sql: pg.Client;
before(async () => {
  sql = await openTestConnection();
  store = new Store(); first = await startServer(); second = await startServer();
});
after(async () => { await first?.stop(); await second?.stop(); await store?.close(); await sql?.end(); });

async function setup(mode = 'keyword', max = 2) {
  const host = await newPlayer(first.base, 'host'), guest = await newPlayer(second.base, 'guest');
  const args = { p_name: 'concurrency', p_mode: mode, p_max_players: max, p_request_id: randomUUID() };
  const room = await http(first.base, host, 'create_room', args);
  return { host, guest, room, args, id: room.room_id as string };
}
const roomArgs = (id: string) => ({ p_room_id: id });
async function join(p: TestPlayer, code: string, base = second.base) { return http(base, p, 'join_room', { p_join_code: code, p_nickname: p.name }); }
async function snapshot(id: string) {
  const { data, error } = await store.supabase.rpc('backend_read_activity', { p_id: id, p_include_strokes: true });
  assert.equal(error, null); return data as any;
}

test('parallel create requests across two servers produce exactly one room and ledger entry', async () => {
  const host = await newPlayer(first.base, 'idempotency');
  const args = { p_name: 'same', p_mode: 'keyword', p_max_players: 2, p_request_id: randomUUID() };
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => http(i % 2 ? first.base : second.base, host, 'create_room', args)));
  assert.equal(new Set(results.map(r => r.room_id)).size, 1);
  const { rows } = await sql.query('select count(*)::int n from public.activities where data->>\'host_player_id\' = $1', [host.id]);
  assert.equal(rows[0].n, 1);
  await rejects(http(second.base, host, 'create_room', { ...args, p_name: 'changed' }), 'VALIDATION_FAILED');
});

test('last available slot accepts one concurrent join without lost membership rows', async () => {
  const { host, guest, room, id } = await setup();
  const other = await newPlayer(first.base, 'other');
  const outcomes = await Promise.allSettled([join(guest, room.join_code), join(other, room.join_code, first.base)]);
  assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal((outcomes.find(x => x.status === 'rejected') as PromiseRejectedResult).reason.code, 'ROOM_FULL');
  const state = await http(second.base, host, 'get_room_state', roomArgs(id));
  assert.equal(state.members.length, 2);
  const { rows } = await sql.query('select count(*)::int n from public.memberships where activity_id=$1', [id]);
  assert.equal(rows[0].n, 2);
});

test('private drafts have CAS protection even when the public room revision does not change', async () => {
  const { host, guest, room, id } = await setup(); await join(guest, room.join_code);
  await http(first.base, host, 'lock_room', roomArgs(id));
  const args = { ...roomArgs(id), p_expected_revision: 0, p_payload: { answer: 'private', keywords: ['one', 'two', 'three'] } };
  const results = await Promise.allSettled([http(first.base, host, 'save_wish', args), http(second.base, host, 'save_wish', args)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((results.find(r => r.status === 'rejected') as PromiseRejectedResult).reason.code, 'REVISION_CONFLICT');
  // Different members must both persist despite updating the same aggregate.
  await Promise.all([
    http(first.base, host, 'save_wish', { ...args, p_expected_revision: 1 }),
    http(second.base, guest, 'save_wish', args),
  ]);
  assert.equal((await snapshot(id)).activity.wishes.length, 2);
  assert.equal((await http(second.base, host, 'get_my_wish', roomArgs(id))).revision, 2);
  const state = await http(second.base, guest, 'get_room_state', roomArgs(id));
  assert.equal(JSON.stringify(state).includes('private'), false);
});

test('a failure after aggregate UPDATE rolls back memberships, strokes and lock version together', async () => {
  const { id } = await setup(); const before = await snapshot(id);
  const broken = structuredClone(before.activity);
  broken.name = 'must rollback'; broken.members[0].player_id = randomUUID();
  const result = await store.supabase.rpc('backend_commit_activity', { p_id: id, p_expected_version: before.lock_version,
    p_data: broken, p_strokes: { [randomUUID()]: { version: 1, strokes: [] } } });
  assert.equal(result.error?.code, '23503');
  assert.deepEqual(await snapshot(id), before);
  const mediaFailure = await store.supabase.rpc('backend_commit_activity', { p_id: id, p_expected_version: before.lock_version,
    p_data: { ...before.activity, name: 'also rollback' }, p_strokes: { [randomUUID()]: { version: 1, strokes: [] } }, p_media_id: randomUUID() });
  assert.equal(mediaFailure.error?.code, '23514');
  assert.deepEqual(await snapshot(id), before);
  const { rows } = await sql.query('select player_id from public.memberships where activity_id=$1', [id]);
  assert.equal(rows[0].player_id, before.activity.members[0].player_id);
});

test('failed request ledger INSERT leaves no orphan aggregate or membership', async () => {
  const { id } = await setup(); const { activity } = await snapshot(id);
  const copy = structuredClone(activity); copy.id = randomUUID(); copy.join_code = `T${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`;
  copy.host_player_id = randomUUID();
  const result = await store.supabase.rpc('backend_create_activity', { p_data: copy, p_player_id: copy.host_player_id,
    p_request_id: randomUUID(), p_fingerprint: 'x' });
  assert.equal(result.error?.code, '23503');
  assert.equal(await store.hasActivity(copy.id), false);
});

test('replaying the room signals migration preserves existing grants and rate limits', async () => {
  const { host, guest, room, id } = await setup();
  await join(guest, room.join_code);
  const device = await observe(await connect(first.base, host, id));
  const migration = readFileSync(new URL('../../supabase/migrations/20261214052747_private_room_signals.sql', import.meta.url), 'utf8');
  const read = async () => (await sql.query(`select l.expires_at, a.hits
    from public.room_listeners l cross join xmas_private.attempts a
    where l.auth_id = $1 and l.activity_id = $2 and a.player_id = $3 and a.action = 'join'`, [device, id, guest.id])).rows;
  await sql.query('begin');
  try {
    const before = await read();
    assert.equal(before.length, 1);
    await sql.query(migration);
    assert.deepEqual(await read(), before);
    assert.equal((await sql.query(`select 1 from pg_trigger where tgrelid = 'public.activities'::regclass and tgname = 'signal_room'`)).rowCount, 1);
  } finally { await sql.query('rollback'); }
});

test('cross-process commits reach a private Supabase channel without exposing raw aggregates', async () => {
  const { host, guest, room, id } = await setup(); await join(guest, room.join_code);
  const connection = await connect(first.base, host, id);
  const device = await observe(connection);
  await sql.query('begin');
  try {
    await sql.query('set local role authenticated');
    await sql.query("select set_config('request.jwt.claim.sub', $1, true)", [device]);
    assert.equal((await sql.query('select activity_id from public.room_listeners where activity_id=$1', [id])).rowCount, 1);
    await sql.query("select set_config('request.jwt.claim.sub', $1, true)", [randomUUID()]);
    assert.equal((await sql.query('select activity_id from public.room_listeners where activity_id=$1', [id])).rowCount, 0);
    await assert.rejects(sql.query('select player_id from public.room_listeners'), /permission denied/);
  } finally { await sql.query('rollback'); }
  await http(second.base, guest, 'set_member_ready', { ...roomArgs(id), p_ready: true });
  await waitFor(() => connection.states.some(s => s.data?.members.some((m: any) => m.nickname === 'guest' && m.is_ready)), 6000);
  assert.ok(connection.states.every(s => !JSON.stringify(s).includes('token_hash')));
});

test('join limits are shared by two API instances and do not affect other players', async () => {
  const player = await newPlayer(first.base, 'attempts');
  const attempt = (base: string, p: TestPlayer) => http(base, p, 'join_room', { p_join_code: 'invalid' })
    .then(() => 'unexpected success', e => e.code);
  const outcomes = await Promise.all(Array.from({ length: 21 }, (_, i) => attempt(i % 2 ? first.base : second.base, player)));
  assert.equal(outcomes.filter(code => code === 'INVALID_JOIN_CODE').length, 20);
  assert.equal(outcomes.filter(code => code === 'RATE_LIMITED').length, 1);
  const other = await newPlayer(second.base, 'other attempts');
  assert.equal(await attempt(first.base, other), 'INVALID_JOIN_CODE');
});

test('simultaneous draws and reveal preserve the original backend allocation', async () => {
  const { host, guest, room, id } = await setup('heaven-hell'); await join(guest, room.join_code);
  await Promise.all([http(first.base, host, 'lock_room', roomArgs(id)), http(second.base, host, 'lock_room', roomArgs(id))]);
  for (const p_gift_type of ['heaven','hell']) {
    const args={...roomArgs(id),p_gift_type};
    await Promise.all([http(first.base,host,'dispense_capsule',args),http(second.base,host,'dispense_capsule',args)]);
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => http(i % 2 ? first.base : second.base, host, 'draw_heaven_hell', args)));
    for (const r of results) assert.deepEqual(r, results[0]);
    await http(second.base, guest, 'dispense_capsule', args);
    await http(second.base, guest, 'draw_heaven_hell', args);
  }
  await http(first.base, host, 'begin_exchange', roomArgs(id));
  const advances=await Promise.all([first.base,second.base].map(base=>http(base,host,'advance_reveal',{...roomArgs(id),p_expected_cursor:0})));
  assert.ok(advances.every(s=>s.reveal_stage.cursor===1));
  const final=await Promise.all([first.base,second.base].map(base=>http(base,host,'advance_reveal',{...roomArgs(id),p_expected_cursor:1})));
  assert.ok(final.every(s=>s.room.status==='completed'));
  const histories=await Promise.all([first.base,second.base].map(base=>http(base,host,'get_room_history',roomArgs(id))));
  assert.deepEqual(histories[0], histories[1]);
  assert.equal((await snapshot(id)).activity.gifts.length, 4);
});

test('stale image uploads compensate safely; committed images survive ambiguous response cleanup', async () => {
  const { host, guest, room, id } = await setup('anonymous-wishlist'); await join(guest, room.join_code);
  await http(first.base, host, 'lock_room', roomArgs(id));
  const wish = await http(first.base, host, 'save_wish', { ...roomArgs(id), p_expected_revision: 0,
    p_payload: { items: [{ product_name: 'cup', product_url: 'https://example.com/cup' }] } });
  const bytes = await new Image(48, 32).fill(0x345a46ff).encodePNG();
  const query = { room: id, purpose: 'wishlist-image', resource: wish.payload.items[0].id, revision: wish.revision };
  const outcomes = await Promise.allSettled([upload(first.base, host, query, bytes, 'image/png'), upload(second.base, host, query, bytes, 'image/png')]);
  assert.equal(outcomes.filter(r => r.status === 'fulfilled').length, 1);
  const { rows } = await sql.query('select * from public.media where activity_id=$1', [id]);
  assert.equal(rows.length, 1); assert.equal(rows[0].status, 'committed');
  assert.equal(await store.abandonMedia(rows[0].id), false);
  assert.ok((await store.downloadMedia(rows[0].file)).length > 0);
  const pendingId = randomUUID();
  await store.addMedia({ ...rows[0], id: pendingId, file: `${pendingId}.png`, status: 'pending', expires_at: new Date(Date.now() - 1000).toISOString() });
  await store.uploadMedia(`${pendingId}.png`, bytes, 'image/png');
  assert.equal(await store.media(pendingId), null);
  const preview = spawnSync(process.execPath, ['--no-warnings', 'scripts/cleanup-media.mjs'], { env: process.env, encoding: 'utf8', timeout: 15000 });
  assert.equal(preview.status, 0, preview.stderr); assert.match(preview.stdout, /Dry run only/);
  assert.equal((await sql.query('select id from public.media where id=$1', [pendingId])).rows.length, 1);
  const cleanup = spawnSync(process.execPath, ['--no-warnings', 'scripts/cleanup-media.mjs', '--apply'], { env: process.env, encoding: 'utf8', timeout: 15000 });
  assert.equal(cleanup.status, 0, cleanup.stderr);
  assert.equal((await sql.query('select id from public.media where id=$1', [pendingId])).rows.length, 0);
});

test('anon and authenticated cannot read secrets, execute backend helpers or download private objects', async () => {
  for (const role of ['anon', 'authenticated']) {
    await sql.query('begin');
    try {
      await sql.query(`set local role ${role}`);
      await assert.rejects(sql.query('select data from public.activities'), /permission denied/);
    } finally { await sql.query('rollback'); }
    const { rows } = await sql.query("select has_function_privilege($1, 'public.backend_read_activity(uuid,boolean)', 'execute') allowed", [role]);
    assert.equal(rows[0].allowed, false);
    const allHelpers = await sql.query(`select bool_or(has_function_privilege($1, p.oid, 'execute')) allowed
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'backend_%'`, [role]);
    assert.equal(allHelpers.rows[0].allowed, false);
  }
  const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  assert.ok((await anon.from('players').select('*')).error);
  assert.ok((await anon.rpc('backend_read_activity', { p_id: randomUUID() })).error);
  assert.ok((await anon.storage.from('media').download('secret.png')).error);
  const policies = await sql.query("select * from pg_policies where schemaname='storage' and tablename='objects' and policyname='backend_media_server_only'");
  assert.equal(policies.rows[0].permissive, 'RESTRICTIVE');
  // A pre-existing broad Storage policy must not accidentally expose game images.
  const file = `rls-${randomUUID()}.png`;
  const bytes = await new Image(12, 12).fill(0x345a46ff).encodePNG();
  await store.uploadMedia(file, bytes, 'image/png');
  try {
    assert.equal((await store.downloadMedia(file)).length, bytes.length);
    assert.ok((await anon.storage.from('media').download(file)).error);
    // Keep the permissive policy invisible to every other connection, even on failure.
    await sql.query('begin');
    try {
      await sql.query("create policy test_broad_storage on storage.objects for select to anon using (bucket_id = 'media')");
      await sql.query('set local role anon');
      const visible = await sql.query("select name from storage.objects where bucket_id = 'media' and name = $1", [file]);
      assert.equal(visible.rowCount, 0);
    } finally { await sql.query('rollback'); }
  } finally { await store.deleteMedia(file); }
});

test('identity, membership and private draft restore after a Node process restart', async () => {
  const temporary = await startServer();
  const host = await newPlayer(temporary.base, 'restart');
  const room = await http(temporary.base, host, 'create_room', { p_name: 'restart', p_mode: 'keyword', p_max_players: 2, p_request_id: randomUUID() });
  const guest = await newPlayer(temporary.base, 'friend');
  await join(guest, room.join_code, temporary.base);
  await http(temporary.base, host, 'lock_room', roomArgs(room.room_id));
  await http(temporary.base, host, 'save_wish', { ...roomArgs(room.room_id), p_expected_revision: 0,
    p_payload: { answer: 'persistent answer', keywords: ['one', 'two', 'three'] } });
  await temporary.stop();
  const restored = await startServer();
  try {
    const me = await fetch(`${restored.base}/api/me`, { headers: { authorization: `Bearer ${host.token}` } });
    assert.equal(((await me.json()) as { player_id: string }).player_id, host.id);
    assert.equal((await http(restored.base, host, 'get_my_rooms')).rooms[0].id, room.room_id);
    const draft = await http(restored.base, host, 'get_my_wish', roomArgs(room.room_id));
    assert.equal(draft.answer, 'persistent answer'); assert.equal(draft.revision, 1);
  } finally { await restored.stop(); }
});
