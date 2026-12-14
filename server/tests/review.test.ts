import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { before, after, test } from 'node:test';
import type pg from 'pg';
import express from 'express';
import { Image } from 'imagescript';
import { Store } from '../store.ts';
import { apiRouter } from '../http.ts';
import { openTestConnection } from '../testing/cloudRun.ts';
import { startServer, newPlayer, http, upload, rejects, type TestServer } from './helpers.ts';

let server: TestServer, store: Store, sql: pg.Client;
before(async () => { sql = await openTestConnection(); store = new Store(); server = await startServer(); });
after(async () => { await server?.stop(); await store?.close(); await sql?.end(); });

async function setup(mode = 'anonymous-wishlist') {
  const host = await newPlayer(server.base, 'review host'), guest = await newPlayer(server.base, 'guest');
  const room = await http(server.base, host, 'create_room', { p_name: 'review', p_mode: mode, p_max_players: 2, p_request_id: randomUUID() });
  await http(server.base, guest, 'join_room', { p_join_code: room.join_code, p_nickname: 'guest' });
  await http(server.base, host, 'lock_room', { p_room_id: room.room_id });
  return { host, id: room.room_id as string };
}

test('revisioned image uploads reject omitted revision and leave no media rows', async () => {
  for (const mode of ['anonymous-wishlist', 'draw-wishlist']) {
    const { host, id } = await setup(mode);
    const drawing = mode === 'draw-wishlist';
    const saved = await http(server.base, host, drawing ? 'save_drawing' : 'save_wish', {
      p_room_id: id, p_expected_revision: 0, ...(drawing ? { p_answer: 'cup', p_strokes: { version: 1, strokes: [{ tool: 'pen', color: '#123456', width: 2, points: [{ x: .2, y: .2 }] }] } }
        : { p_payload: { items: [{ product_name: 'cup', product_url: 'https://example.com/cup' }] } }),
    });
    const bytes = await new Image(drawing ? 800 : 32, drawing ? 500 : 32).fill(0x345a46ff).encodePNG();
    await rejects(upload(server.base, host, { room: id, purpose: drawing ? 'drawing' : 'wishlist-image', resource: drawing ? saved.drawing_id : saved.payload.items[0].id }, bytes, 'image/png'), 'VALIDATION_FAILED');
    assert.equal((await sql.query('select id from public.media where activity_id=$1', [id])).rows.length, 0);
  }
});

test('an upload with a lost acknowledgement keeps a cleanup record for a late Storage write', async () => {
  const { host, id } = await setup();
  const wish = await http(server.base, host, 'save_wish', { p_room_id: id, p_expected_revision: 0, p_payload: { items: [{ product_name: 'cup', product_url: 'https://example.com' }] } });
  const original = store.uploadMedia.bind(store);
  let late: { path: string; bytes: Uint8Array; mime: string } | undefined;
  store.uploadMedia = async (path, bytes, mime) => { late = { path, bytes, mime }; throw new Error('simulated lost upload acknowledgement'); };
  const app = express(); app.use('/api', apiRouter(store)); const api = createServer(app);
  await new Promise<void>(resolve => api.listen(0, '127.0.0.1', resolve));
  const address = api.address(); assert.ok(address && typeof address !== 'string');
  try {
    const bytes = await new Image(32, 32).fill(0x345a46ff).encodePNG();
    await rejects(upload(`http://127.0.0.1:${address.port}`, host, { room: id, purpose: 'wishlist-image', resource: wish.payload.items[0].id, revision: wish.revision }, bytes, 'image/png'), 'INTERNAL_ERROR');
    const { rows } = await sql.query('select * from public.media where activity_id=$1', [id]);
    assert.equal(rows.length, 1, 'do not delete the only cleanup record before an uncertain upload settles');
    assert.equal(rows[0].status, 'pending'); assert.ok(late);
    await original(late.path, late.bytes, late.mime);
    await sql.query("update public.media set expires_at=now()-interval '1 second' where id=$1", [rows[0].id]);
    assert.equal(await store.abandonMedia(rows[0].id, true), true);
    await assert.rejects(store.downloadMedia(late.path));
  } finally { store.uploadMedia = original; await new Promise<void>((resolve, reject) => api.close(e => e ? reject(e) : resolve())); }
});

test('room pagination reaches beyond the Data API row cap in one consistent snapshot', async () => {
  const host = await newPlayer(server.base, 'many rooms');
  const room = await http(server.base, host, 'create_room', { p_name: 'many', p_mode: 'keyword', p_max_players: 2, p_request_id: randomUUID() });
  const { rows: existing } = await sql.query('select data from public.activities where id=$1', [room.room_id]);
  await sql.query(`with seeds as (select gen_random_uuid() id, 'R'||lpad(i::text,7,'0') code,
    timestamptz '2000-01-01'+i*interval '1 second' created from generate_series(1,1001) i)
    insert into public.activities(id,join_code,created_at,updated_at,data)
      select id,code,created,created,$1::jsonb || jsonb_build_object('id',id,'join_code',code,'created_at',created) from seeds`, [existing[0].data]);
  await sql.query(`insert into public.memberships(activity_id,player_id,created_at)
    select id,$1::uuid,created_at from public.activities where data->>'host_player_id'=$1::text and id<>$2::uuid`, [host.id, room.room_id]);
  const { rows } = await sql.query("select id from public.activities where join_code='R0000003'");
  const result = await http(server.base, host, 'get_my_rooms', { p_cursor: rows[0].id, p_limit: 50 });
  assert.equal(result.rooms.length, 2); assert.equal(result.next_cursor, null);
  assert.ok(result.rooms.every((r: any) => !('join_code' in r) && !('data' in r)));
});
