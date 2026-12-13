// 所有後端函式的入口。名稱與參數沿用原本 Supabase RPC，前端服務層不用大改。
// 房間內的函式透過 Colyseus 房間的 request 呼叫；建立、加入、列表透過 HTTP。
import * as game from './game/logic.ts';
import { GameError, type Player } from './game/types.ts';
import { keys, int, textValue, uuid, isObject, type Json } from './game/validate.ts';
import type { Store } from './store.ts';

type Handler = { write: boolean; strokes?: boolean; fn: (tx: game.Tx, args: Json) => unknown };

export const ROOM_HANDLERS: Record<string, Handler> = {
  get_room_state: { write: false, fn: tx => game.roomState(tx) },
  get_stage_view: { write: false, fn: tx => game.projectorState(tx) },
  update_room_settings: { write: true, fn: game.updateRoomSettings },
  extend_wish_deadline: { write: true, fn: game.extendWishDeadline },
  set_member_ready: { write: true, fn: game.setMemberReady },
  leave_room: { write: true, fn: tx => game.leaveRoom(tx) },
  remove_member: { write: true, fn: game.removeMember },
  lock_room: { write: true, fn: game.lockRoom },
  generate_assignments: { write: true, strokes: true, fn: tx => game.generateAssignments(tx) },
  start_preparing: { write: true, fn: tx => game.startPreparing(tx) },
  cancel_room: { write: true, fn: game.cancelRoom },
  archive_room: { write: true, fn: tx => game.archiveRoom(tx) },
  get_my_wish: { write: false, strokes: true, fn: tx => game.getMyWish(tx) },
  save_wish: { write: true, fn: game.saveWish },
  submit_wish: { write: true, strokes: true, fn: game.submitWish },
  withdraw_wish: { write: true, strokes: true, fn: game.withdrawWish },
  save_drawing: { write: true, strokes: true, fn: game.saveDrawing },
  get_my_assignment: { write: false, fn: tx => game.getMyAssignment(tx) },
  get_my_target_clue: { write: false, fn: tx => game.getMyTargetClue(tx) },
  get_anonymous_wishlist: { write: false, fn: tx => game.getAnonymousWishlist(tx) },
  mark_assignment_viewed: { write: true, fn: tx => game.markAssignmentViewed(tx) },
  get_my_gift_labels: { write: false, fn: tx => game.getMyGiftLabels(tx) },
  update_my_gift: { write: true, fn: game.updateMyGift },
  get_my_draw_results: { write: false, fn: tx => game.getMyDrawResults(tx) },
  get_draw_status: { write: false, fn: tx => game.getDrawStatus(tx) },
  dispense_capsule: { write: true, fn: game.dispenseCapsule },
  draw_heaven_hell: { write: true, fn: game.drawHeavenHell },
  reschedule_exchange: { write: true, fn: game.rescheduleExchange },
  begin_exchange: { write: true, fn: game.beginExchange },
  get_room_history: { write: false, fn: tx => game.getRoomHistory(tx) },
  advance_reveal: { write: true, fn: game.advanceReveal },
  mark_reveal_viewed: { write: true, fn: tx => game.markRevealViewed(tx) },
};

// 加入房間的嘗試次數限制：每位玩家每分鐘 20 次。
const joinAttempts = new Map<string, number>();

async function createRoom(store: Store, player: Player, args: Json) {
  const { input, requestId, fingerprint } = game.parseCreate(args);
  const previous = await store.requestKey(player.id, requestId);
  if (previous) {
    // 同一個建立請求重送時回傳同一個房間（避免連點建立兩間）。
    if (previous.fingerprint !== fingerprint) throw new GameError('VALIDATION_FAILED');
    return store.transact(previous.activity_id, player, false, tx => ({ room_id: tx.a.id, join_code: tx.a.join_code, my_member_id: game.member(tx).id }));
  }
  const activity = game.newActivity(player, input, await store.newJoinCode(), new Date().toISOString());
  const id = await store.insertActivity(activity, player.id, requestId, fingerprint);
  return store.transact(id, player, false, tx => ({ room_id: tx.a.id, join_code: tx.a.join_code, my_member_id: game.member(tx).id }));
}

async function joinRoom(store: Store, player: Player, args: Json) {
  keys(args, ['p_join_code', 'p_nickname']);
  const minute = new Date().toISOString().slice(0, 16), key = `${player.id}:${minute}`;
  const attempts = (joinAttempts.get(key) ?? 0) + 1;
  joinAttempts.set(key, attempts);
  if (joinAttempts.size > 10000) for (const k of joinAttempts.keys()) if (!k.endsWith(minute)) joinAttempts.delete(k);
  if (attempts > 20) throw new GameError('RATE_LIMITED');
  const code = typeof args.p_join_code === 'string' ? args.p_join_code.trim().toUpperCase() : '';
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) throw new GameError('INVALID_JOIN_CODE');
  const id = await store.activityIdByCode(code);
  if (!id) throw new GameError('INVALID_JOIN_CODE');
  return store.transact(id, player, true, tx => game.joinActivity(tx, args.p_nickname));
}

async function myRooms(store: Store, player: Player, args: Json) {
  keys(args, ['p_cursor', 'p_limit', 'p_filter', 'p_ornaments']);
  const limit = int(args.p_limit ?? 20, 1, 50), filter = args.p_filter ?? 'all';
  if (filter !== 'all' && filter !== 'active' && filter !== 'history') throw new GameError('VALIDATION_FAILED');
  const cursor = args.p_cursor === undefined || args.p_cursor === null ? null : uuid(args.p_cursor);
  if (args.p_ornaments === true && filter === 'active') return store.forest(player.id, cursor, limit);
  return store.listRooms(player.id, filter, cursor, limit);
}

/** 執行一個後端函式。成功回傳 { data }，失敗回傳 { error: { code } }，不會丟出例外。 */
export async function callRpc(store: Store, player: Player, name: unknown, args: unknown, roomId?: string) {
  try {
    if (typeof name !== 'string') throw new GameError('VALIDATION_FAILED');
    const input: Json = args === undefined || args === null ? {} : (isObject(args) ? args : {});
    if (!isObject(args) && args !== undefined && args !== null) throw new GameError('VALIDATION_FAILED');
    let data: unknown;
    if (name === 'ensure_profile') {
      textValue(input.p_display_name ?? player.display_name, 1, 50);
      data = { id: player.id, display_name: player.display_name, avatar_path: null };
    } else if (name === 'create_room') data = await createRoom(store, player, input);
    else if (name === 'join_room') data = await joinRoom(store, player, input);
    else if (name === 'get_my_rooms') data = await myRooms(store, player, input);
    else {
      const handler = Object.hasOwn(ROOM_HANDLERS, name) ? ROOM_HANDLERS[name] : null;
      if (!handler) throw new GameError('VALIDATION_FAILED');
      const id = uuid(input.p_room_id);
      // 經由 Colyseus 房間呼叫時，只能操作這個房間。
      if (roomId && id !== roomId) throw new GameError('ROOM_NOT_FOUND_OR_FORBIDDEN');
      const { p_room_id: _ignored, ...rest } = input;
      void _ignored;
      data = await store.transact(id, player, handler.write, tx => handler.fn(tx, rest), { strokes: handler.strokes });
    }
    return { data: data ?? null };
  } catch (error) {
    if (error instanceof GameError) return { error: { code: error.code } };
    console.error('[rpc]', name, error);
    return { error: { code: 'INTERNAL_ERROR', retryable: true } };
  }
}
