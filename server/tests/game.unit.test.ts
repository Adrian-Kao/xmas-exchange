import assert from 'node:assert/strict';
import crypto, { randomUUID } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { test, mock } from 'node:test';
import * as game from '../game/logic.ts';

function activity(mode: string, count = 3) {
  const player = { id: randomUUID(), display_name: 'host' }, now = new Date().toISOString();
  const { input } = game.parseCreate({ p_name: 'privacy', p_mode: mode, p_max_players: count, p_request_id: randomUUID() });
  const a = game.newActivity(player, input, 'ABCDEFGH', now);
  for (let i = 1; i < count; i++) a.members.push(game.newMember(randomUUID(), `member${i}`, 'member', now));
  a.members.forEach((m, i) => { m.id = `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`; });
  const tx: game.Tx = { player, a, now, getStrokes: () => ({ version: 1, strokes: [] }), setStrokes: () => {} };
  return tx;
}

test('gift labels cannot be derived from the public sorted roster', () => {
  const tx = activity('heaven-hell');
  // A deterministic entropy source makes this regression independent of random chance.
  const random = mock.method(crypto, 'randomInt', () => 0); syncBuiltinESMExports();
  try { game.lockRoom(tx, {}); }
  finally { random.mock.restore(); syncBuiltinESMExports(); }
  const roster = [...tx.a.members].sort((a, b) => a.id.localeCompare(b.id));
  assert.ok(tx.a.gifts.some(g => g.gift_number !== roster.findIndex(m => m.id === g.owner_id) + 1), 'public member rank must not identify gift owners');
  for (const type of ['heaven', 'hell']) {
    assert.deepEqual(tx.a.gifts.filter(g => g.gift_type === type).map(g => g.gift_number).sort(), [1, 2, 3]);
  }
  for(const p_gift_type of ['heaven','hell']) {
    game.dispenseCapsule(tx,{p_gift_type});
    game.drawHeavenHell(tx,{p_gift_type});
  }
  assert.ok(!JSON.stringify(game.getMyDrawResults(tx)).includes('owner_id'));
});

test('a room locked before capsule play preserves its original pickup numbers',()=>{
  const tx=activity('heaven-hell'); game.lockRoom(tx,{});
  for(const d of tx.a.draws)delete d.dispensed_at;
  const original=structuredClone(tx.a.gifts);
  const pair=game.drawHeavenHell(tx,{});
  assert.deepEqual(game.getMyDrawResults(tx),pair);
  game.dispenseCapsule(tx,{p_gift_type:'heaven'});
  assert.deepEqual(game.drawHeavenHell(tx,{p_gift_type:'heaven'}),pair);
  assert.deepEqual(tx.a.gifts,original);
});
test('anonymous pool uses a public field allowlist even for imported legacy metadata', () => {
  const tx = activity('anonymous-wishlist'); tx.a.status = 'assigned'; tx.a.assigned_at = tx.now;
  const item = { id: randomUUID(), product_name: 'cup', product_url: 'https://example.com', price: null, currency: 'TWD', description: null, category: null, image_asset_id: null,
    owner_id: 'PRIVATE_OWNER_MARKER', answer: 'PRIVATE_ANSWER_MARKER', private_metadata: { player_id: 'PRIVATE_PLAYER_MARKER' } };
  tx.a.wishes.push({ id: randomUUID(), member_id: tx.a.members[1].id, answer: 'PRIVATE_ANSWER_MARKER', status: 'locked', revision: 1, submitted_at: tx.now, payload: { items: [item] } });
  const result = game.getAnonymousWishlist(tx);
  assert.deepEqual(result.items, [{id:item.id, product_name:'cup', product_url:'https://example.com/'}]);
  item.product_url = 'javascript:alert(1)';
  assert.deepEqual(game.getAnonymousWishlist(tx).items, [{id:item.id, product_name:'cup', product_url:null}]);
});

test('開箱以台灣日期為準，過期可另訂日期，跨午夜不會重設叫號', () => {
  const tx = activity('secret-santa', 2);
  game.lockRoom(tx, {});
  tx.a.exchange_at = '2026-12-24T16:00:00.000Z';
  tx.now = '2026-12-24T15:59:59.999Z';
  assert.throws(() => game.beginExchange(tx), /EXCHANGE_DATE/);
  assert.throws(() => game.rescheduleExchange(tx,{p_expected_revision:tx.a.revision,p_exchange_at:tx.now}), /INVALID_PHASE/);
  tx.now = '2026-12-25T16:00:00.000Z';
  assert.throws(() => game.beginExchange(tx), /EXCHANGE_DATE/);
  assert.throws(() => game.rescheduleExchange(tx,{p_expected_revision:0,p_exchange_at:tx.now}), /REVISION_CONFLICT/);
  game.rescheduleExchange(tx,{p_expected_revision:tx.a.revision,p_exchange_at:tx.now});
  assert.equal(game.beginExchange(tx).reveal_stage?.cursor, 0);
  tx.now = '2026-12-26T16:00:00.000Z';
  game.advanceReveal(tx, {p_expected_cursor:0});
  assert.equal(game.beginExchange(tx).reveal_stage?.cursor, 1);
  assert.throws(() => game.rescheduleExchange(tx,{p_expected_revision:tx.a.revision,p_exchange_at:tx.now}), /INVALID_PHASE/);
});

test('新房間不設人數上限：超過 8 人仍可加入與配對，舊房間保留原上限', () => {
  const host = { id: randomUUID(), display_name: 'host' }, now = new Date().toISOString();
  const { input } = game.parseCreate({ p_name: 'big', p_mode: 'keyword', p_request_id: randomUUID() });
  assert.equal(input.max_players, null);
  const a = game.newActivity(host, input, 'ABCDEFGH', now);
  for (let i = 0; i < 30; i++) {
    const player = { id: randomUUID(), display_name: `p${i}` };
    game.joinActivity({ player, a, now, getStrokes: () => ({ version: 1, strokes: [] }), setStrokes: () => {} }, `p${i}`);
  }
  assert.equal(a.members.length, 31);
  const tx: game.Tx = { player: host, a, now, getStrokes: () => ({ version: 1, strokes: [] }), setStrokes: () => {} };
  game.lockRoom(tx, {});
  assert.equal(a.status, 'collecting');
  assert.equal(game.roomState(tx).room.max_players, null);

  const capped = activity('keyword', 2);
  assert.equal(capped.a.max_players, 2);
  assert.throws(() => game.joinActivity({ ...capped, player: { id: randomUUID(), display_name: 'late' } }, 'late'), { code: 'ROOM_FULL' });
});

test('鎖定後仍可改房間資訊，但不能動玩法規則；開箱後鎖日期，封存後唯讀', () => {
  const tx = activity('secret-santa', 2);
  const update = (p_patch: Record<string, unknown>) => game.updateRoomSettings(tx, { p_expected_revision: tx.a.revision, p_patch });
  game.lockRoom(tx, {});
  const pairs = structuredClone(tx.a.assignments);
  const later = new Date(Date.parse(tx.now) + 3 * 86400_000).toISOString();
  const room = update({ name: '新樹名', budget_min: 100, budget_max: 500, exchange_at: later }).room;
  assert.deepEqual([room.name, room.budget_min, room.budget_max, room.exchange_at, room.status], ['新樹名', 100, 500, later, 'assigned']);
  assert.deepEqual(tx.a.assignments, pairs);
  for (const patch of [{ game_mode: 'emoji' }, { settings: {} }, { max_players: 9 }, { join_deadline: null }, { wish_deadline: null }])
    assert.throws(() => update(patch), { code: 'INVALID_PHASE' });
  update({ exchange_at: tx.now });
  game.beginExchange(tx);
  assert.throws(() => update({ exchange_at: later }), { code: 'INVALID_PHASE' });
  assert.equal(update({ name: '開箱中' }).room.name, '開箱中');
  tx.a.status = 'completed';
  assert.equal(update({ budget_max: 800 }).room.budget_max, 800);
  tx.a.status = 'archived';
  assert.throws(() => update({ name: 'x' }), { code: 'INVALID_PHASE' });
});

test('房主可提前或延後線索截止時間，但不能早於現在，且僅限收集線索階段', () => {
  const tx = activity('keyword', 2);
  const at = (hours: number) => new Date(Date.parse(tx.now) + hours * 3600_000).toISOString();
  const move = (p_new_deadline: unknown) => game.extendWishDeadline(tx, { p_new_deadline }).room.wish_deadline;
  assert.throws(() => move(at(1)), { code: 'INVALID_PHASE' });
  tx.a.wish_deadline = at(48);
  game.lockRoom(tx, {});
  assert.equal(move(at(72)), at(72));
  assert.equal(move(at(2)), at(2));
  const revision = tx.a.revision;
  assert.equal(move(at(2)), at(2));
  assert.equal(tx.a.revision, revision);
  for (const bad of [at(-1), tx.now, null, 'nope']) assert.throws(() => move(bad), { code: 'VALIDATION_FAILED' });
  assert.equal(tx.a.wish_deadline, at(2));
  const guest = tx.a.members.find(m => m.role !== 'host')!;
  assert.throws(() => game.extendWishDeadline({ ...tx, player: { id: guest.player_id, display_name: 'guest' } }, { p_new_deadline: at(5) }), { code: 'HOST_ONLY' });
});
