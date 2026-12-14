// 端對端測試：共用的 HTTP API 與 Supabase 私有頻道。
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { Image } from 'imagescript';
import { call, connect, observe, http, newPlayer, rejects, startServer, upload, waitFor, type TestPlayer, type TestServer } from './helpers.ts';

let server: TestServer;
before(async () => { server = await startServer(); });
after(async () => { await server?.stop(); });

async function setup(mode: string, names: string[], settings: Record<string, unknown> = {}) {
  const players: TestPlayer[] = [];
  for (const name of names) players.push(await newPlayer(server.base, name));
  const created = await http(server.base, players[0], 'create_room', { p_name: `${mode} 測試`, p_mode: mode, p_max_players: names.length, p_request_id: randomUUID(), p_settings: settings, p_nickname: names[0] });
  for (const p of players.slice(1)) await http(server.base, p, 'join_room', { p_join_code: created.join_code.toLowerCase(), p_nickname: p.name });
  const rooms = [];
  for (const p of players) rooms.push(await connect(server.base, p, created.room_id));
  return { id: created.room_id as string, code: created.join_code as string, players, rooms };
}

describe('身分與房間', () => {
  test('聖誕樹林沿用房名，只列出本人仍參加的樹和在房成員暱稱', async () => {
    const { id, players, rooms } = await setup('emoji', ['松松', '果果', '小鹿']);
    const forest = (p:TestPlayer) => http(server.base, p, 'get_my_rooms', {p_filter:'active',p_ornaments:true});
    const guest = await newPlayer(server.base,'路人');
    assert.deepEqual((await forest(guest)).rooms, []);
    const state = await call(rooms[0].room, 'get_room_state', {p_room_id:id});
    const rename = {p_room_id:id, p_expected_revision:state.room.revision, p_patch:{name:'平安夜小松樹'}};
    await rejects(call(rooms[1].room, 'update_room_settings', rename), 'HOST_ONLY');
    await call(rooms[0].room, 'update_room_settings', rename);
    const tree = (await forest(players[1])).rooms[0];
    assert.equal(tree.name, '平安夜小松樹');
    assert.deepEqual(tree.ornaments, ['松松','果果','小鹿']);
    assert.ok(!('join_code' in tree) && !('members' in tree) && !('assignments' in tree));
    await call(rooms[2].room, 'leave_room', {p_room_id:id});
    assert.deepEqual((await forest(players[2])).rooms, []);
    assert.deepEqual((await forest(players[0])).rooms[0].ornaments, ['松松','果果']);
    await call(rooms[0].room, 'cancel_room', {p_room_id:id,p_confirm:true});
    assert.deepEqual((await forest(players[1])).rooms, []);
  });
  test('建立、重送同一請求不會重複建立、邀請碼加入', async () => {
    const host = await newPlayer(server.base, '房主');
    const requestId = randomUUID(), args = { p_name: '聖誕', p_mode: 'zhuyin', p_max_players: 3, p_request_id: requestId };
    const a = await http(server.base, host, 'create_room', args), b = await http(server.base, host, 'create_room', args);
    assert.equal(a.room_id, b.room_id);
    await rejects(http(server.base, host, 'create_room', { ...args, p_name: '不同' }), 'VALIDATION_FAILED');
    const friend = await newPlayer(server.base, '朋友');
    await rejects(http(server.base, friend, 'join_room', { p_join_code: 'ZZZZZZZZ', p_nickname: '朋友' }), 'INVALID_JOIN_CODE');
    const joined = await http(server.base, friend, 'join_room', { p_join_code: a.join_code, p_nickname: '朋友' });
    assert.equal(joined.room_id, a.room_id);
    const list = await http(server.base, friend, 'get_my_rooms', { p_filter: 'active' });
    assert.equal(list.rooms[0].id, a.room_id);
  });

  test('不是成員不能連進房間，也不能透過自己的房間操作別人的房間', async () => {
    const { id, rooms } = await setup('keyword', ['甲', '乙']);
    const outsider = await newPlayer(server.base, '路人');
    await assert.rejects(connect(server.base, outsider, id));
    const other = await setup('keyword', ['丙', '丁']);
    await rejects(call(rooms[0].room, 'get_room_state', { p_room_id: other.id }), 'ROOM_NOT_FOUND_OR_FORBIDDEN');
    await rejects(http(server.base, outsider, 'get_room_state', { p_room_id: id }), 'ROOM_NOT_FOUND_OR_FORBIDDEN');
  });

  test('即時推送：有人準備好時，其他人立即收到新狀態；只有房主看得到邀請碼', async () => {
    const { id, rooms } = await setup('emoji', ['甲', '乙', '丙']);
    await observe(rooms[2]);
    const before = rooms[2].states.length;
    await call(rooms[1].room, 'set_member_ready', { p_room_id: id, p_ready: true });
    await waitFor(() => rooms[2].states.length > before);
    const latest = rooms[2].states.at(-1).data;
    assert.equal(latest.members.find((m: any) => m.nickname === '乙').is_ready, true);
    assert.equal(latest.room.join_code, null);
    assert.match(rooms[0].states.at(-1).data.room.join_code, /^[A-Z2-9]{8}$/);
  });

  test('房主移除成員後，對方不能再加入或連線', async () => {
    const { id, code, players, rooms } = await setup('keyword', ['甲', '乙']);
    const state = await call(rooms[0].room, 'get_room_state', { p_room_id: id });
    const target = state.members.find((m: any) => m.nickname === '乙');
    await call(rooms[0].room, 'remove_member', { p_room_id: id, p_member_id: target.id });
    await rejects(http(server.base, players[1], 'join_room', { p_join_code: code, p_nickname: '乙' }), 'ROOM_UNAVAILABLE');
    await assert.rejects(connect(server.base, players[1], id));
  });
});

describe('注音猜謎', () => {
  test('注音開頭、提示必填、不必填答案，房主依序叫送禮人', async () => {
    const { id, rooms } = await setup('zhuyin', ['甲', '乙', '丙']);
    const [host] = rooms;
    await call(host.room, 'lock_room', { p_room_id: id });
    for (const [i, r] of rooms.entries()) {
      let w = await call(r.room, 'save_wish', { p_room_id: id, p_expected_revision: 0, p_payload: { answer: '拉拉熊', symbols: ['ㄌˉㄌ ㄒ'] } });
      assert.deepEqual(w.payload.symbols, ['ㄌ', 'ㄌ', 'ㄒ']);
      await rejects(call(r.room, 'submit_wish', { p_room_id: id, p_expected_revision: w.revision }), 'VALIDATION_FAILED'); // 沒提示
      w = await call(r.room, 'save_wish', { p_room_id: id, p_expected_revision: w.revision, p_payload: { answer: '拉拉熊', symbols: ['ㄌㄌ'], hint: '療癒系' } });
      await rejects(call(r.room, 'submit_wish', { p_room_id: id, p_expected_revision: w.revision }), 'VALIDATION_FAILED'); // 字數不符
      w = await call(r.room, 'save_wish', { p_room_id: id, p_expected_revision: w.revision, p_payload: { symbols: ['ㄌㄌㄒ'], hint: `療癒系${i}` } });
      await call(r.room, 'submit_wish', { p_room_id: id, p_expected_revision: w.revision });
    }
    await rejects(call(rooms[1].room, 'generate_assignments', { p_room_id: id }), 'HOST_ONLY');
    await call(host.room, 'generate_assignments', { p_room_id: id });
    const names = ['甲','乙','丙'];
    const letters = [];
    for (const r of rooms) {
      const clue = await call(r.room, 'get_my_target_clue', { p_room_id: id });
      assert.deepEqual(clue.symbols, ['ㄌ', 'ㄌ', 'ㄒ']);
      assert.match(clue.hint, /^療癒系\d$/);
      assert.equal(JSON.stringify(clue).includes('拉拉熊'), false);
      const a = await call(r.room, 'get_my_assignment', { p_room_id: id });
      assert.ok(!('guess' in a));
      assert.equal(clue.hint, '療癒系' + names.indexOf(a.receiver.nickname));
      letters.push({ recipient:a.receiver.nickname, clue });
    }
    await rejects(call(rooms[1].room,'begin_exchange',{p_room_id:id}),'HOST_ONLY');
    const first=await call(host.room, 'begin_exchange', { p_room_id: id });
    const advance=(cursor:number)=>call(host.room,'advance_reveal',{p_room_id:id,p_expected_cursor:cursor});
    await rejects(call(rooms[1].room,'advance_reveal',{p_room_id:id,p_expected_cursor:0}),'HOST_ONLY');
    await rejects(advance(1),'REVISION_CONFLICT');
    let state=first;
    for (const [i,giver] of names.entries()) {
      assert.deepEqual(state.reveal_stage, {cursor:i,total:3,giver,...letters[i]});
      const view = await call(rooms[2].room,'get_stage_view',{p_room_id:id});
      assert.deepEqual(view.reveal_stage,state.reveal_stage);
      assert.equal((await call(host.room,'get_room_history',{p_room_id:id})).summary_only,true);
      state=await advance(i);
      assert.deepEqual((await advance(i)).reveal_stage,state.reveal_stage);
    }
    assert.equal(state.room.status,'completed');
    const history = await call(host.room, 'get_room_history', { p_room_id: id });
    assert.equal(history.assignments.length,3);
    assert.ok(history.assignments.every((a:any)=>!('guess' in a)&&!('answer' in a)&&a.clue.mode==='zhuyin'));
    await call(host.room, 'archive_room', { p_room_id: id });
  });
});

describe('其他玩法', () => {
  test('投影連線只接收公開舞台，重新讀取及即時推送遵循相同權限',async()=>{
    const {id,players,rooms}=await setup('secret-santa',['甲','乙']);
    const projector=await connect(server.base,players[0],id,'stage');
    await observe(projector);
    const view=await call(projector.room,'get_stage_view',{p_room_id:id});
    assert.deepEqual(Object.keys(view).sort(),['reveal_stage','room']);
    assert.ok(!('join_code' in view.room));
    await rejects(call(projector.room,'get_room_state',{p_room_id:id}),'ROOM_NOT_FOUND_OR_FORBIDDEN');
    await rejects(call(projector.room,'lock_room',{p_room_id:id}),'ROOM_NOT_FOUND_OR_FORBIDDEN');
    await call(rooms[0].room,'lock_room',{p_room_id:id});
    const start=await call(rooms[0].room,'begin_exchange',{p_room_id:id});
    assert.deepEqual(start.reveal_stage,{cursor:0,total:2,giver:'甲',recipient:'乙'});
    await waitFor(()=>projector.states.some(s=>s.data?.reveal_stage?.giver==='甲'));
    assert.ok(projector.states.every(s=>!s.data || (!('my_member' in s.data)&&!('members' in s.data)&&!('join_code' in s.data.room))));
    const next=await call(rooms[0].room,'advance_reveal',{p_room_id:id,p_expected_cursor:0});
    assert.deepEqual(next.reveal_stage,{cursor:1,total:2,giver:'乙',recipient:'甲'});
    await rejects(call(projector.room,'advance_reveal',{p_room_id:id,p_expected_cursor:1}),'ROOM_NOT_FOUND_OR_FORBIDDEN');
  });

  test('天堂地獄：鎖定即分配、各自抽籤、重抽結果不變、揭曉', async () => {
    const { id, rooms } = await setup('heaven-hell', ['甲', '乙', '丙']);
    const state = await call(rooms[0].room, 'lock_room', { p_room_id: id });
    assert.equal(state.room.status, 'drawing');
    await rejects(call(rooms[0].room, 'begin_exchange', { p_room_id: id }), 'DRAWS_INCOMPLETE');
    for (const r of rooms) {
      const labels = await call(r.room, 'get_my_gift_labels', { p_room_id: id });
      assert.deepEqual(labels.gifts.map((g: any) => g.gift_type), ['heaven', 'hell']);
      await call(r.room, 'update_my_gift', { p_room_id: id, p_gift_type: 'heaven', p_description: '好東西' });
      const gold={p_room_id:id,p_gift_type:'heaven'}, red={p_room_id:id,p_gift_type:'hell'};
      await rejects(call(r.room,'draw_heaven_hell',{p_room_id:id}),'INVALID_PHASE');
      await rejects(call(r.room,'draw_heaven_hell',gold),'INVALID_PHASE');
      await rejects(call(r.room,'dispense_capsule',red),'INVALID_PHASE');
      assert.deepEqual(await call(r.room,'dispense_capsule',gold),{pending:'heaven',results:null});
      const half=await call(r.room,'draw_heaven_hell',gold);
      assert.ok(!('hell' in half));assert.equal((await call(r.room,'get_draw_status',{p_room_id:id})).my_drawn,false);
      await rejects(call(rooms[0].room,'begin_exchange',{p_room_id:id}),'DRAWS_INCOMPLETE');
      const sealed=await call(r.room,'dispense_capsule',red);
      assert.equal(sealed.pending,'hell');assert.deepEqual(sealed.results,half);
      const first = await call(r.room, 'draw_heaven_hell', red);
      const again = await call(r.room, 'draw_heaven_hell', { p_room_id: id });
      assert.deepEqual(first, again);
      assert.match(first.heaven.label, /^H0\d$/);
    }
    let current=await call(rooms[0].room, 'begin_exchange', { p_room_id: id });
    for (const [cursor,r] of rooms.entries()) {
      const labels=await call(r.room,'get_my_gift_labels',{p_room_id:id});
      const stage=current.reveal_stage;
      assert.equal(stage.giver,['甲','乙','丙'][cursor]);
      assert.deepEqual(stage.gifts.map((g:any)=>g.label),labels.gifts.map((g:any)=>g.label));
      for (const gift of stage.gifts) {
        assert.notEqual(gift.recipient,stage.giver);
        const recipient=rooms[['甲','乙','丙'].indexOf(gift.recipient)];
        const results=await call(recipient.room,'draw_heaven_hell',{p_room_id:id});
        assert.equal(results[gift.label[0]==='H'?'heaven':'hell'].label,gift.label);
      }
      current=await call(rooms[0].room,'advance_reveal',{p_room_id:id,p_expected_cursor:cursor});
    }
    assert.equal(current.room.status,'completed');
    const history = await call(rooms[0].room, 'get_room_history', { p_room_id: id });
    assert.equal(history.gifts.length, 6);
    for (const g of history.gifts) assert.notEqual(g.owner.id, g.recipient.id);
  });

  test('匿名願望池只分享名稱與選填連結，開箱、投影與歷史紀錄不公開商品歸屬', async () => {
    const { id, players, rooms } = await setup('anonymous-wishlist', ['甲', '乙'], { max_items_per_member: 2 });
    const data = { p_room_id: id };
    const host = rooms[0].room, guest = rooms[1].room;
    await call(host, 'lock_room', data);
    await rejects(call(guest, 'get_anonymous_wishlist', data), 'INVALID_PHASE');
    const url = 'https://example.com/product/8?color=green&size=M#info';
    const draft = await call(host, 'save_wish', { ...data, p_expected_revision: 0, p_payload: { items: [
      { product_name: '綠色杯子', product_url: url, price: 500, description: '舊版說明' },
      { product_name: '毛毯' },
    ] } });
    const [cup, blanket] = draft.payload.items;
    assert.deepEqual(cup, { id: cup.id, product_name: '綠色杯子', product_url: url });
    assert.deepEqual(blanket, { id: blanket.id, product_name: '毛毯', product_url: null });
    for (const invalid of ['javascript:alert(1)', 'data:text/plain,text', 'https://user:pass@example.com', 'https://example.com/%0a']) {
      await rejects(call(host, 'save_wish', { ...data, p_expected_revision: draft.revision, p_payload: {
        items: [{ product_name: '杯', product_url: invalid }],
      } }), 'VALIDATION_FAILED');
    }
    await rejects(call(host, 'save_wish', { ...data, p_expected_revision: draft.revision, p_payload: {
      items: [{ product_name: '  ', product_url: url }],
    } }), 'VALIDATION_FAILED');

    // A photo uploaded by an earlier client must stay private, even after completion.
    const png = await new Image(48, 32).fill(0x345a46ff).encodePNG();
    const asset = await upload(server.base, players[0], { room: id, purpose: 'wishlist-image', resource: cup.id, revision: draft.revision }, png, 'image/png');
    const photo = (p: TestPlayer) => fetch(`${server.base}/api/media/${id}/${asset.asset_id}`, { headers: { authorization: `Bearer ${p.token}` } });
    const saved = await call(host, 'get_my_wish', data);
    assert.deepEqual(saved.payload.items, [cup, blanket]);
    await call(host, 'submit_wish', { ...data, p_expected_revision: saved.revision });
    const other = await call(guest, 'save_wish', { ...data, p_expected_revision: 0,
      p_payload: { items: [{ product_name: '手套', product_url: '   ' }] } });
    assert.equal(other.payload.items[0].product_url, null);
    await call(guest, 'submit_wish', { ...data, p_expected_revision: other.revision });
    await call(host, 'generate_assignments', data);
    assert.equal((await photo(players[0])).status, 200);
    assert.equal((await photo(players[1])).status, 403);
    for (const {room} of rooms) {
      const pool = await call(room, 'get_anonymous_wishlist', data);
      assert.deepEqual(pool.items, [cup, blanket, other.payload.items[0]].sort((a,b)=>a.id.localeCompare(b.id)));
      assert.deepEqual(await call(room, 'get_my_target_clue', data), {mode:'anonymous-wishlist'});
    }

    let state = await call(host, 'begin_exchange', data);
    for (const cursor of [0,1]) {
      const expected = { cursor, total: 2, giver: cursor ? '乙' : '甲', recipient: cursor ? '甲' : '乙' };
      assert.deepEqual(state.reveal_stage, expected);
      assert.deepEqual((await call(guest, 'get_room_state', data)).reveal_stage, expected);
      assert.deepEqual((await call(guest, 'get_stage_view', data)).reveal_stage, expected);
      await rejects(call(guest, 'get_anonymous_wishlist', data), 'INVALID_PHASE');
      state = await call(host, 'advance_reveal', { ...data, p_expected_cursor: cursor });
    }
    assert.equal((await photo(players[1])).status, 403);
    for (const archived of [false,true]) {
      if (archived) await call(host, 'archive_room', data);
      const history = await call(guest, 'get_room_history', data);
      assert.equal(history.assignments.length, 2);
      assert.ok(history.assignments.every((a:{clue:unknown})=>a.clue===null));
      assert.ok(!('items' in history));
      assert.doesNotMatch(JSON.stringify(history), /綠色杯子|毛毯|手套|example\.com|product_url|image_asset_id/);
      await rejects(call(guest, 'get_anonymous_wishlist', data), 'INVALID_PHASE');
    }
  });

  test('你畫我猜：筆畫草稿、提交畫作 PNG、只有負責的送禮者看得到', async () => {
    const { id, players, rooms } = await setup('draw-wishlist', ['甲', '乙', '丙', '丁']);
    await call(rooms[0].room, 'lock_room', { p_room_id: id });
    const strokes = { version: 1, strokes: [{ tool: 'pen', color: '#28483a', width: 8, points: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.8 }] }] };
    const blank = await new Image(800, 500).fill(0xffffffff).encodePNG();
    const inked = new Image(800, 500).fill(0xffffffff);
    for (let y = 100; y < 300; y++) for (let x = 100; x < 300; x++) inked.bitmap.set([0x28, 0x48, 0x3a, 0xff], (y * 800 + x) * 4);
    const ink = await inked.encodePNG();
    const assets: string[] = [];
    for (const [i, r] of rooms.entries()) {
      const saved = await call(r.room, 'save_drawing', { p_room_id: id, p_expected_revision: 0, p_strokes: strokes });
      await rejects(upload(server.base, players[i], { room: id, purpose: 'drawing', resource: saved.drawing_id, revision: saved.revision }, blank, 'image/png'), 'MEDIA_INVALID');
      const result = await upload(server.base, players[i], { room: id, purpose: 'drawing', resource: saved.drawing_id, revision: saved.revision }, ink, 'image/png');
      assert.equal(result.wish.status, 'submitted');
      assets.push(result.asset_id);
    }
    await call(rooms[0].room, 'generate_assignments', { p_room_id: id });
    for (const [i, r] of rooms.entries()) {
      const clue = await call(r.room, 'get_my_target_clue', { p_room_id: id });
      const receiverIndex = assets.indexOf(clue.image_asset_id);
      assert.notEqual(receiverIndex, -1);
      const ok = await fetch(`${server.base}/api/media/${id}/${clue.image_asset_id}`, { headers: { authorization: `Bearer ${players[i].token}` } });
      assert.equal(ok.status, 200);
      // 第三個人（不是自己、也不是自己的對象）看不到這張畫。
      const third = assets.findIndex((_, j) => j !== i && j !== receiverIndex);
      const denied = await fetch(`${server.base}/api/media/${id}/${assets[third]}`, { headers: { authorization: `Bearer ${players[i].token}` } });
      assert.equal(denied.status, 403);
    }
    const readPhoto=(i:number,asset:string)=>fetch(`${server.base}/api/media/${id}/${asset}`,{headers:{authorization:`Bearer ${players[i].token}`}});
    const assignments=await Promise.all(rooms.map(r=>call(r.room,'get_my_target_clue',{p_room_id:id})));
    const shown=assignments[0].image_asset_id;
    const viewer=assignments.findIndex((c,i)=>assets[i]!==shown && c.image_asset_id!==shown);
    assert.equal((await readPhoto(viewer,shown)).status,403);
    const stage=(await call(rooms[0].room,'begin_exchange',{p_room_id:id})).reveal_stage;
    assert.equal(stage.clue.image_asset_id,shown);
    assert.equal((await readPhoto(viewer,shown)).status,200);
    const unrelated=assets.findIndex((asset,i)=>asset!==shown&&i!==viewer&&asset!==assignments[viewer].image_asset_id);
    assert.notEqual(unrelated,-1);
    assert.equal((await readPhoto(viewer,assets[unrelated])).status,403);
  });

  test('小天使：不收集偏好時鎖定後直接配對；Emoji 與關鍵字驗證', async () => {
    const santa = await setup('secret-santa', ['甲', '乙']);
    const state = await call(santa.rooms[0].room, 'lock_room', { p_room_id: santa.id });
    assert.equal(state.room.status, 'assigned');
    const clue = await call(santa.rooms[1].room, 'get_my_target_clue', { p_room_id: santa.id });
    assert.deepEqual(clue.interests, []);

    const emoji = await setup('emoji', ['甲', '乙']);
    await call(emoji.rooms[0].room, 'lock_room', { p_room_id: emoji.id });
    await rejects(call(emoji.rooms[0].room, 'save_wish', { p_room_id: emoji.id, p_expected_revision: 0, p_payload: { answer: '咖啡', emojis: ['not-emoji'] } }), 'VALIDATION_FAILED');
    const w = await call(emoji.rooms[0].room, 'save_wish', { p_room_id: emoji.id, p_expected_revision: 0, p_payload: { answer: '咖啡', emojis: ['☕', '👍🏽', '👨‍👩‍👧‍👦', '🇹🇼'] } });
    await call(emoji.rooms[0].room, 'submit_wish', { p_room_id: emoji.id, p_expected_revision: w.revision });

    const kw = await setup('keyword', ['甲', '乙']);
    await call(kw.rooms[0].room, 'lock_room', { p_room_id: kw.id });
    const k = await call(kw.rooms[0].room, 'save_wish', { p_room_id: kw.id, p_expected_revision: 0, p_payload: { answer: '保溫杯', keywords: ['相同', '相同', '相同'] } });
    await rejects(call(kw.rooms[0].room, 'submit_wish', { p_room_id: kw.id, p_expected_revision: k.revision }), 'VALIDATION_FAILED');
    await rejects(call(kw.rooms[0].room, 'save_wish', { p_room_id: kw.id, p_expected_revision: 0, p_payload: { answer: 'x', keywords: [] } }), 'REVISION_CONFLICT');
  });
});
