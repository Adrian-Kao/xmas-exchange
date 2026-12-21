// 交換禮物的遊戲規則。每個函式在一份活動資料的副本上運作；
// 成功才寫回（由 rpc.ts 負責），失敗丟出 GameError，副本直接丟棄，等同交易回滾。
import { randomUUID } from 'node:crypto';
import { productLink } from '../../shared/productLink.ts';
import { exchangeDay, exchangeStart } from '../../shared/ceremony.ts';
import {
  fail, GAME_MODES,
  type Activity, type DrawingRecord, type GameMode, type GiftType, type MemberRecord, type Player, type Progress,
  type StrokeDocument, type WishRecord, type WishlistItemRecord,
} from './types.ts';
import {
  field, isAllHan, isObject, keys, maxPlayers, money, permutation, ROOM_HARD_CAP, settings, textArray, textValue, timestamp,
  uuid, validEmoji, validateStrokes, zhuyinInitials, type Json,
} from './validate.ts';

export interface Tx {
  player: Player;
  a: Activity;
  now: string;
  getStrokes(drawingId: string): StrokeDocument;
  setStrokes(drawingId: string, doc: StrokeDocument): void;
}

const ACTIVE_STATUSES = ['waiting', 'collecting', 'drawing', 'assigned', 'preparing', 'revealing'];
const HISTORY_EVENTS = ['room_created', 'room_locked', 'assignments_generated', 'exchange_started', 'exchange_rescheduled', 'room_revealed', 'room_completed', 'room_archived'];

const emptyProgress = (): Progress => ({ wish_submitted_at: null, assignment_viewed_at: null, guess_submitted_at: null, gift_ready_at: null, exchanged_at: null, reveal_viewed_at: null });
const label = (type: GiftType, n: number) => (type === 'heaven' ? 'H' : 'D') + String(n).padStart(2, '0');
const activeMembers = (a: Activity) => a.members.filter(m => m.status === 'active');
const memberById = (a: Activity, id: string) => a.members.find(m => m.id === id)!;
const person = (m: MemberRecord) => ({ id: m.id, nickname: m.nickname });

// ---------- 共用 ----------

/** 呼叫者在這個活動中的有效成員身分；房主限定時另外檢查。 */
export function member(tx: Tx, hostOnly = false): MemberRecord {
  const m = tx.a.members.find(x => x.player_id === tx.player.id && x.status === 'active');
  if (!m) fail('ROOM_NOT_FOUND_OR_FORBIDDEN');
  if (hostOnly && (m.role !== 'host' || tx.a.host_player_id !== tx.player.id)) fail('HOST_ONLY');
  return m;
}

function bump(tx: Tx, actor: MemberRecord | null, event: string | null) {
  tx.a.revision++;
  if (event) tx.a.events.push({ type: event, at: tx.now, actor: actor?.id ?? null });
}

function editable(tx: Tx) {
  if (tx.a.status !== 'collecting') fail('INVALID_PHASE');
  if (tx.a.wish_deadline && Date.parse(tx.a.wish_deadline) < Date.parse(tx.now)) fail('DEADLINE_PASSED');
}

const myWish = (tx: Tx, m: MemberRecord) => tx.a.wishes.find(w => w.member_id === m.id);

export function newMember(playerId: string, nickname: string, role: 'host' | 'member', now: string): MemberRecord {
  return { id: randomUUID(), player_id: playerId, nickname, role, status: 'active', is_ready: false, joined_at: now, progress: emptyProgress() };
}

// ---------- 建立活動 ----------

export interface CreateInput {
  name: string; mode: GameMode; max_players: number | null; budget_min: number | null; budget_max: number | null; currency: string;
  settings: Activity['settings']; join_deadline: string | null; wish_deadline: string | null; exchange_at: string | null; nickname: string | null;
}

export function parseCreate(args: Json): { input: CreateInput; requestId: string; fingerprint: string } {
  keys(args, ['p_name', 'p_mode', 'p_max_players', 'p_request_id', 'p_budget_min', 'p_budget_max', 'p_currency', 'p_settings', 'p_join_deadline', 'p_wish_deadline', 'p_exchange_at', 'p_nickname']);
  const nickname = args.p_nickname === undefined || args.p_nickname === null ? null : textValue(args.p_nickname, 1, 50);
  if (typeof args.p_mode !== 'string' || !GAME_MODES.includes(args.p_mode as GameMode)) fail('VALIDATION_FAILED');
  const mode = args.p_mode as GameMode;
  const currency = args.p_currency ?? 'TWD';
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) fail('VALIDATION_FAILED');
  const input: CreateInput = {
    name: textValue(args.p_name, 1, 100)!, mode, max_players: maxPlayers(args.p_max_players),
    budget_min: money(args.p_budget_min), budget_max: money(args.p_budget_max), currency,
    settings: settings(mode, args.p_settings ?? {}),
    join_deadline: timestamp(args.p_join_deadline), wish_deadline: timestamp(args.p_wish_deadline), exchange_at: timestamp(args.p_exchange_at), nickname,
  };
  if (input.budget_min !== null && input.budget_max !== null && input.budget_min > input.budget_max) fail('VALIDATION_FAILED');
  if (input.join_deadline && input.wish_deadline && input.join_deadline > input.wish_deadline) fail('VALIDATION_FAILED');
  return { input, requestId: uuid(args.p_request_id), fingerprint: JSON.stringify(input) };
}

export function newActivity(player: Player, input: CreateInput, joinCode: string, now: string): Activity {
  if (input.exchange_at && exchangeDay(input.exchange_at) < exchangeDay(now)) fail('VALIDATION_FAILED');
  const host = newMember(player.id, input.nickname ?? player.display_name, 'host', now);
  return {
    id: randomUUID(), join_code: joinCode, host_player_id: player.id, name: input.name, game_mode: input.mode, status: 'waiting',
    max_players: input.max_players, budget_min: input.budget_min, budget_max: input.budget_max, currency: input.currency, settings: input.settings,
    join_deadline: input.join_deadline, wish_deadline: input.wish_deadline, exchange_at: input.exchange_at ?? exchangeStart(exchangeDay(now)),
    locked_at: null, assigned_at: null, revealed_at: null, completed_at: null, archived_at: null,
    revision: 1, created_at: now,
    members: [host], wishes: [], assignments: [], guesses: [], sender_guesses: [], gifts: [], draws: [],
    events: [{ type: 'room_created', at: now, actor: host.id }],
  };
}

/** 以邀請碼加入（rpc.ts 已用邀請碼找到活動並做頻率限制）。 */
export function joinActivity(tx: Tx, nicknameRaw: unknown) {
  const a = tx.a;
  const existing = a.members.find(m => m.player_id === tx.player.id);
  if (existing?.status === 'active') return { room_id: a.id, my_member_id: existing.id };
  if (existing?.status === 'removed' || a.status !== 'waiting' || (a.join_deadline && Date.parse(a.join_deadline) < Date.parse(tx.now))) fail('ROOM_UNAVAILABLE');
  if (activeMembers(a).length >= (a.max_players ?? ROOM_HARD_CAP)) fail('ROOM_FULL');
  const nickname = textValue(nicknameRaw, 1, 50)!;
  let m: MemberRecord;
  if (existing) {
    existing.nickname = nickname; existing.status = 'active'; existing.is_ready = false; m = existing;
  } else {
    m = newMember(tx.player.id, nickname, 'member', tx.now);
    a.members.push(m);
  }
  bump(tx, m, 'member_joined');
  return { room_id: a.id, my_member_id: m.id };
}

// ---------- 房間狀態 ----------

export function roomState(tx: Tx) {
  const a = tx.a, m = member(tx), active = activeMembers(a);
  const open = a.status === 'collecting' && (!a.wish_deadline || Date.parse(a.wish_deadline) >= Date.parse(tx.now));
  return {
    room: {
      id: a.id, name: a.name, game_mode: a.game_mode, status: a.status, max_players: a.max_players, budget_min: a.budget_min, budget_max: a.budget_max,
      currency: a.currency, settings: a.settings, join_deadline: a.join_deadline, wish_deadline: a.wish_deadline, exchange_at: a.exchange_at,
      locked_at: a.locked_at, assigned_at: a.assigned_at, revealed_at: a.revealed_at, completed_at: a.completed_at, archived_at: a.archived_at,
      revision: a.revision, created_at: a.created_at, join_code: m.role === 'host' ? a.join_code : null,
    },
    my_member: { id: m.id, nickname: m.nickname, role: m.role, is_ready: m.is_ready },
    members: active.map(x => ({ id: x.id, nickname: x.nickname, role: x.role, is_ready: x.is_ready })),
    progress: {
      member_count: active.length,
      submitted_count: active.filter(x => x.progress.wish_submitted_at).length,
      drawn_count: completedDraws(a),
      gift_ready_count: active.filter(x => x.progress.gift_ready_at).length,
      exchanged_count: active.filter(x => x.progress.exchanged_at).length,
    },
    my_progress: m.progress,
    my_capsules: a.game_mode === 'heaven-hell' ? capsuleState(a, m.id) : null,
    reveal_stage: a.status === 'revealing' ? revealStage(tx) : null,
    permissions: { can_submit_wish: open, can_draw: a.status === 'drawing', can_reveal: m.role === 'host' && ['assigned','preparing','drawing','revealing'].includes(a.status) && (a.giver_cursor !== undefined || isExchangeDay(tx)) && (a.game_mode !== 'heaven-hell' || completedDraws(a) === activeMembers(a).length), can_manage: m.role === 'host' },
  };
}

// Room information stays editable until the room is closed. Rules that shaped the roster or draw do not.
const INFO_KEYS = ['name', 'budget_min', 'budget_max', 'currency', 'exchange_at'];

export function updateRoomSettings(tx: Tx, args: Json) {
  const a = tx.a, m = member(tx, true);
  if (['cancelled', 'archived'].includes(a.status)) fail('INVALID_PHASE');
  if (a.revision !== args.p_expected_revision) fail('REVISION_CONFLICT');
  const patch = args.p_patch;
  keys(patch, ['name', 'game_mode', 'max_players', 'budget_min', 'budget_max', 'currency', 'settings', 'join_deadline', 'wish_deadline', 'exchange_at']);
  if (a.status !== 'waiting' && Object.keys(patch).some(key => !INFO_KEYS.includes(key))) fail('INVALID_PHASE');
  if ('exchange_at' in patch && (a.giver_cursor !== undefined || !isActiveStatus(a.status))) fail('INVALID_PHASE');
  const mode = (patch.game_mode ?? a.game_mode) as GameMode;
  if (!GAME_MODES.includes(mode)) fail('VALIDATION_FAILED');
  a.settings = settings(mode, patch.settings ?? (mode !== a.game_mode ? {} : a.settings));
  a.game_mode = mode;
  if ('name' in patch) a.name = textValue(patch.name, 1, 100)!;
  if ('max_players' in patch) a.max_players = maxPlayers(patch.max_players);
  if ('budget_min' in patch) a.budget_min = money(patch.budget_min);
  if ('budget_max' in patch) a.budget_max = money(patch.budget_max);
  if ('currency' in patch) { if (typeof patch.currency !== 'string' || !/^[A-Z]{3}$/.test(patch.currency)) fail('VALIDATION_FAILED'); a.currency = patch.currency; }
  if ('join_deadline' in patch) a.join_deadline = timestamp(patch.join_deadline);
  if ('wish_deadline' in patch) a.wish_deadline = timestamp(patch.wish_deadline);
  if ('exchange_at' in patch) {
    const date = timestamp(patch.exchange_at);
    if (!date || exchangeDay(date) < exchangeDay(tx.now)) fail('VALIDATION_FAILED');
    a.exchange_at = date;
  }
  if ((a.max_players !== null && a.max_players < activeMembers(a).length) || (a.join_deadline && a.wish_deadline && a.join_deadline > a.wish_deadline)) fail('VALIDATION_FAILED');
  if (a.budget_min !== null && a.budget_max !== null && a.budget_min > a.budget_max) fail('VALIDATION_FAILED');
  bump(tx, m, 'settings_updated');
  return roomState(tx);
}

export function extendWishDeadline(tx: Tx, args: Json) {
  const a = tx.a, m = member(tx, true);
  if (a.status !== 'collecting') fail('INVALID_PHASE');
  const next = timestamp(args.p_new_deadline);
  // The host may move the deadline either way, as long as it is still ahead.
  if (!next || next <= tx.now) fail('VALIDATION_FAILED');
  if (next === a.wish_deadline) return roomState(tx);
  a.wish_deadline = next;
  bump(tx, m, 'deadline_extended');
  return roomState(tx);
}

export function setMemberReady(tx: Tx, args: Json) {
  const m = member(tx);
  if (tx.a.status !== 'waiting' || typeof args.p_ready !== 'boolean') fail('INVALID_PHASE');
  if (m.is_ready !== args.p_ready) { m.is_ready = args.p_ready; bump(tx, m, 'member_ready'); }
  return roomState(tx);
}

export function leaveRoom(tx: Tx) {
  const m = member(tx);
  if (tx.a.status !== 'waiting' || m.role === 'host') fail('INVALID_PHASE');
  m.status = 'left'; m.is_ready = false;
  bump(tx, m, 'member_left');
  return { left: true };
}

export function removeMember(tx: Tx, args: Json) {
  const m = member(tx, true);
  if (tx.a.status !== 'waiting') fail('INVALID_PHASE');
  const target = tx.a.members.find(x => x.id === args.p_member_id && x.role === 'member');
  if (!target || target.id === m.id) fail('VALIDATION_FAILED');
  target.status = 'removed'; target.is_ready = false;
  bump(tx, m, 'member_removed');
  return roomState(tx);
}

function pair(tx: Tx) {
  const a = tx.a, ids = activeMembers(a).map(x => x.id).sort();
  const receivers = permutation(ids, true);
  a.assignments = ids.map((giver, i) => ({ id: randomUUID(), giver_id: giver, receiver_id: receivers[i] }));
  for (const w of a.wishes) if (w.status === 'submitted') w.status = 'locked';
  a.status = 'assigned'; a.assigned_at = tx.now;
}

export function lockRoom(tx: Tx, args: Json) {
  const a = tx.a, m = member(tx, true);
  if (a.locked_at) return roomState(tx);
  if (a.status !== 'waiting') fail('INVALID_PHASE');
  const ids = activeMembers(a).map(x => x.id).sort();
  if (ids.length < 2 || (a.max_players !== null && ids.length < a.max_players && args.p_confirm_under_capacity !== true)) fail('VALIDATION_FAILED');
  a.locked_at = tx.now;
  if (a.game_mode === 'heaven-hell') {
    for (const type of ['heaven', 'hell'] as GiftType[]) {
      // Public member IDs must not identify gift owners through sequential labels.
      const owners = permutation(ids, false);
      const recipients = permutation(owners, a.settings.exclude_own_gifts !== false);
      owners.forEach((owner, i) => {
        const gift = { id: randomUUID(), owner_id: owner, gift_type: type, gift_number: i + 1, description: null, image_asset_id: null };
        a.gifts.push(gift);
        a.draws.push({ id: randomUUID(), member_id: recipients[i], gift_id: gift.id, gift_type: type, dispensed_at: null, drawn_at: null });
      });
    }
    a.status = 'drawing'; a.assigned_at = tx.now;
  } else if (a.game_mode === 'secret-santa' && !a.settings.require_preferences) pair(tx);
  else a.status = 'collecting';
  bump(tx, m, 'room_locked');
  return roomState(tx);
}

export function generateAssignments(tx: Tx) {
  const a = tx.a, m = member(tx, true);
  if (a.assigned_at) return roomState(tx);
  if (a.status !== 'collecting' || a.game_mode === 'heaven-hell') fail('INVALID_PHASE');
  if (activeMembers(a).length !== a.wishes.filter(w => w.status === 'submitted').length) fail('WISHES_INCOMPLETE');
  for (const w of a.wishes) validateWish(tx, w, true);
  pair(tx);
  bump(tx, m, 'assignments_generated');
  return roomState(tx);
}

export function startPreparing(tx: Tx) {
  const a = tx.a, m = member(tx, true);
  if (['preparing', 'revealing', 'completed'].includes(a.status)) return roomState(tx);
  if (a.status !== 'assigned') fail('INVALID_PHASE');
  a.status = 'preparing';
  bump(tx, m, 'preparing_started');
  return roomState(tx);
}

export function cancelRoom(tx: Tx, args: Json) {
  const a = tx.a, m = member(tx, true);
  if (a.status === 'cancelled') return roomState(tx);
  if (args.p_confirm !== true || a.revealed_at || a.status === 'completed' || a.status === 'archived') fail('INVALID_PHASE');
  a.status = 'cancelled';
  bump(tx, m, 'room_cancelled');
  return roomState(tx);
}

export function archiveRoom(tx: Tx) {
  const a = tx.a, m = member(tx, true);
  if (a.status === 'archived') return roomState(tx);
  if (a.status !== 'completed' && a.status !== 'cancelled') fail('INVALID_PHASE');
  a.status = 'archived'; a.archived_at = tx.now;
  bump(tx, m, 'room_archived');
  return roomState(tx);
}

// ---------- 願望 ----------

function wishPayload(tx: Tx, w: WishRecord | undefined) {
  if (!w) return null;
  let payload: Record<string, unknown> = w.payload;
  if (tx.a.game_mode === 'anonymous-wishlist') {
    payload = { items: (w.payload.items as WishlistItemRecord[]).map(publicItem) };
  } else if (tx.a.game_mode === 'draw-wishlist') {
    const d = w.payload as unknown as DrawingRecord;
    payload = { drawing_id: d.drawing_id, revision: d.revision, canvas_width: 800, canvas_height: 500, background_color: '#ffffff', strokes: tx.getStrokes(d.drawing_id), image_asset_id: d.image_asset_id };
  }
  return { id: w.id, mode: tx.a.game_mode, answer: w.answer, status: w.status, revision: w.revision, payload };
}

export function validateWish(tx: Tx, w: WishRecord, complete: boolean) {
  const a = tx.a, p = w.payload;
  let hint: string | null = null;
  if (a.game_mode === 'zhuyin') {
    const symbols = p.symbols as string[];
    if (!Array.isArray(symbols) || symbols.length > 20 || (complete && symbols.length < 1)) fail('VALIDATION_FAILED');
    if (symbols.some(s => !/^[ㄅ-ㄩ]$/u.test(s))) fail('VALIDATION_FAILED');
    const answer = (w.answer ?? '').trim();
    // 名稱全為中文時，一個字對一個注音開頭；注音模式一定要有提示。
    if (complete && isAllHan(answer) && [...answer].length !== symbols.length) fail('VALIDATION_FAILED');
    if (complete && !(p.hint as string | null)?.trim()) fail('VALIDATION_FAILED');
  } else if (a.game_mode === 'emoji') {
    const emojis = p.emojis as string[];
    if (!Array.isArray(emojis) || emojis.length > (a.settings.max_emojis ?? 5) || (complete && emojis.length < 1)) fail('VALIDATION_FAILED');
    if (emojis.some(e => !validEmoji(e))) fail('VALIDATION_FAILED');
    hint = p.hint as string | null;
  } else if (a.game_mode === 'keyword') {
    const kw = p.keywords as string[];
    if (!Array.isArray(kw) || kw.length !== 3) fail('VALIDATION_FAILED');
    const answer = (w.answer ?? '').trim().toLowerCase();
    if (complete && (kw.some(k => !k.trim() || k.trim().toLowerCase() === answer) || new Set(kw.map(k => k.trim().toLowerCase())).size !== 3)) fail('VALIDATION_FAILED');
  } else if (a.game_mode === 'secret-santa') {
    if (complete && a.settings.require_preferences) {
      const n = (p.interests as string[]).length + (p.preferred_categories as string[]).length + (p.avoid_items as string[]).length + (p.note ? 1 : 0);
      if (n === 0) fail('VALIDATION_FAILED');
    }
  } else if (a.game_mode === 'anonymous-wishlist') {
    const items = p.items as WishlistItemRecord[];
    if (!Array.isArray(items) || items.length > (a.settings.max_items_per_member ?? 1) || (complete && items.length < 1)) fail('VALIDATION_FAILED');
    if (items.some(i => !i.product_name?.trim() || (i.product_url != null && !productLink(i.product_url)))) fail('VALIDATION_FAILED');
  } else if (a.game_mode === 'draw-wishlist') {
    const d = p as unknown as DrawingRecord;
    validateStrokes(tx.getStrokes(d.drawing_id), complete);
    if (complete && !d.image_asset_id) fail('MEDIA_NOT_READY');
  } else fail('INVALID_PHASE');
  if (a.game_mode === 'emoji' && a.settings.allow_hint === false && hint !== null) fail('VALIDATION_FAILED');
}

export function getMyWish(tx: Tx) {
  return wishPayload(tx, myWish(tx, member(tx)));
}

function ensureWish(tx: Tx, m: MemberRecord, expected: unknown, initialPayload: () => Record<string, unknown>) {
  let w = myWish(tx, m);
  if (!w) {
    if (expected !== 0) fail('REVISION_CONFLICT');
    w = { id: randomUUID(), member_id: m.id, answer: null, status: 'draft', revision: 0, submitted_at: null, payload: initialPayload() };
    tx.a.wishes.push(w);
  } else if (w.revision !== expected) fail('REVISION_CONFLICT');
  if (w.status !== 'draft') fail('INVALID_PHASE');
  return w;
}

const ALLOWED_WISH_KEYS: Partial<Record<GameMode, string[]>> = {
  zhuyin: ['answer', 'symbols', 'hint'], emoji: ['answer', 'emojis', 'hint'], keyword: ['answer', 'keywords'],
  'secret-santa': ['answer', 'interests', 'preferred_categories', 'avoid_items', 'note'], 'anonymous-wishlist': ['items'],
};

export function saveWish(tx: Tx, args: Json) {
  const a = tx.a, m = member(tx);
  editable(tx);
  const allowed = ALLOWED_WISH_KEYS[a.game_mode];
  if (!allowed) fail('INVALID_PHASE');
  const p = args.p_payload;
  keys(p, allowed);
  const w = ensureWish(tx, m, args.p_expected_revision, () => ({}));
  w.answer = 'answer' in p ? field(p, 'answer', 0, 200) : null;
  w.revision++;
  if (a.game_mode === 'zhuyin') w.payload = { symbols: zhuyinInitials(textArray(p.symbols, 20, 8)), hint: field(p, 'hint', 0, 200) };
  else if (a.game_mode === 'emoji') w.payload = { emojis: textArray(p.emojis, 8, 32), hint: field(p, 'hint', 0, 200) };
  else if (a.game_mode === 'keyword') {
    const kw = textArray(p.keywords, 3, 30);
    while (kw.length < 3) kw.push('');
    w.payload = { keywords: kw };
  } else if (a.game_mode === 'secret-santa') {
    w.payload = { interests: textArray(p.interests, 10, 50), preferred_categories: textArray(p.preferred_categories, 10, 50), avoid_items: textArray(p.avoid_items, 10, 50), note: field(p, 'note', 0, 500) };
  } else {
    if (!Array.isArray(p.items) || p.items.length > (a.settings.max_items_per_member ?? 1)) fail('VALIDATION_FAILED');
    const old = (w.payload.items as WishlistItemRecord[] | undefined) ?? [];
    const kept = new Set<string>();
    const items = p.items.map((raw: unknown): WishlistItemRecord => {
      // Older clients may still send price and description fields. Never publish or save them.
      keys(raw, ['id', 'product_name', 'product_url', 'price', 'currency', 'description', 'category']);
      const id = raw.id === undefined || raw.id === null || raw.id === '' ? randomUUID() : uuid(raw.id);
      const previous = old.find(i => i.id === id);
      if (raw.id && !previous) fail('VALIDATION_FAILED');
      if (kept.has(id)) fail('VALIDATION_FAILED');
      kept.add(id);
      const rawUrl = field(raw, 'product_url', 0, 2048);
      const url = productLink(rawUrl);
      if (rawUrl && !url) fail('VALIDATION_FAILED');
      return {
        id, product_name: field(raw, 'product_name', 1, 200)!, product_url: url,
        ...(previous?.image_asset_id ? { image_asset_id: previous.image_asset_id } : {}),
      };
    });
    w.payload = { items };
  }
  validateWish(tx, w, false);
  return wishPayload(tx, w);
}

export function submitWish(tx: Tx, args: Json) {
  const a = tx.a, m = member(tx);
  editable(tx);
  if (a.game_mode === 'heaven-hell' || a.game_mode === 'draw-wishlist') fail('INVALID_PHASE');
  const w = myWish(tx, m);
  if (!w || w.revision !== args.p_expected_revision) fail('REVISION_CONFLICT');
  if (w.status !== 'draft') fail('INVALID_PHASE');
  validateWish(tx, w, true);
  w.status = 'submitted'; w.revision++; w.submitted_at = tx.now;
  m.progress.wish_submitted_at = tx.now;
  bump(tx, m, 'wish_submitted');
  return wishPayload(tx, w);
}

export function withdrawWish(tx: Tx, args: Json) {
  const a = tx.a, m = member(tx);
  editable(tx);
  const w = myWish(tx, m);
  if (!w || w.revision !== args.p_expected_revision) fail('REVISION_CONFLICT');
  if (w.status === 'locked') fail('INVALID_PHASE');
  if (w.status === 'draft') return wishPayload(tx, w);
  w.status = 'draft'; w.revision++; w.submitted_at = null;
  if (a.game_mode === 'draw-wishlist') {
    const d = w.payload as unknown as DrawingRecord;
    d.revision++; d.submitted_at = null;
  }
  m.progress.wish_submitted_at = null;
  bump(tx, m, 'wish_withdrawn');
  return wishPayload(tx, w);
}

export function saveDrawing(tx: Tx, args: Json) {
  const a = tx.a, m = member(tx);
  editable(tx);
  if (a.game_mode !== 'draw-wishlist') fail('INVALID_PHASE');
  validateStrokes(args.p_strokes, false);
  const w = ensureWishForDrawing(tx, m, args.p_expected_revision);
  const d = w.payload as unknown as DrawingRecord;
  tx.setStrokes(d.drawing_id, args.p_strokes as StrokeDocument);
  d.revision++;
  if ('p_answer' in args) w.answer = textValue(args.p_answer, 0, 200);
  w.revision++;
  return { drawing_id: d.drawing_id, revision: d.revision, wish: wishPayload(tx, w) };
}

function ensureWishForDrawing(tx: Tx, m: MemberRecord, expected: unknown) {
  let w = myWish(tx, m);
  if (!w) {
    if (expected !== 0) fail('REVISION_CONFLICT');
    const drawing: DrawingRecord = { drawing_id: randomUUID(), revision: 0, canvas_width: 800, canvas_height: 500, background_color: '#ffffff', image_asset_id: null, submitted_at: null };
    w = { id: randomUUID(), member_id: m.id, answer: null, status: 'draft', revision: 0, submitted_at: null, payload: drawing as unknown as Record<string, unknown> };
    tx.a.wishes.push(w);
  } else if ((w.payload as unknown as DrawingRecord).revision !== expected) fail('REVISION_CONFLICT');
  if (w.status !== 'draft') fail('INVALID_PHASE');
  return w;
}

// ---------- 配對、線索與猜測 ----------

function myAssignment(tx: Tx) {
  const a = tx.a, m = member(tx);
  if (a.game_mode === 'heaven-hell' || !['assigned', 'preparing', 'revealing', 'completed', 'archived'].includes(a.status) || (a.status === 'archived' && !a.revealed_at)) fail('INVALID_PHASE');
  const x = a.assignments.find(y => y.giver_id === m.id);
  if (!x) fail('INVALID_PHASE');
  return { m, x };
}

export function getMyAssignment(tx: Tx) {
  const { x } = myAssignment(tx);
  return { assignment_id: x.id, receiver: person(memberById(tx.a, x.receiver_id)) };
}

/** 送禮者看得到的線索；只用已鎖定的願望，不包含答案。 */
function clue(tx: Tx, receiverId: string) {
  const a = tx.a, w = a.wishes.find(x => x.member_id === receiverId && x.status === 'locked'), p = w?.payload ?? {};
  switch (a.game_mode) {
    case 'zhuyin': return { mode: a.game_mode, symbols: p.symbols ?? [], hint: p.hint ?? null };
    case 'emoji': return { mode: a.game_mode, emojis: p.emojis ?? [], hint: p.hint ?? null };
    case 'keyword': return { mode: a.game_mode, keywords: p.keywords ?? ['', '', ''] };
    case 'secret-santa': return { mode: a.game_mode, interests: p.interests ?? [], preferred_categories: p.preferred_categories ?? [], avoid_items: p.avoid_items ?? [], note: p.note ?? null };
    case 'anonymous-wishlist': return { mode: a.game_mode };
    case 'draw-wishlist': return { mode: a.game_mode, image_asset_id: (p as unknown as DrawingRecord).image_asset_id ?? null };
    default: return fail('INVALID_PHASE');
  }
}

export function getMyTargetClue(tx: Tx) {
  return clue(tx, myAssignment(tx).x.receiver_id);
}

function publicItem(item: WishlistItemRecord) {
  return { id: item.id, product_name: item.product_name, product_url: productLink(item.product_url) };
}

export function getAnonymousWishlist(tx: Tx) {
  const a = tx.a;
  member(tx);
  const beforeOpening = a.status === 'assigned' || a.status === 'preparing'
    || (a.status === 'revealing' && a.giver_cursor === undefined);
  if (a.game_mode !== 'anonymous-wishlist' || !a.assigned_at || !beforeOpening) fail('INVALID_PHASE');
  const items = a.wishes.filter(w => w.status === 'locked')
    .flatMap(w => (w.payload.items as WishlistItemRecord[]).map(publicItem));
  return { items: items.sort((p, q) => p.id.localeCompare(q.id)) };
}

export function markAssignmentViewed(tx: Tx) {
  const { m } = myAssignment(tx);
  m.progress.assignment_viewed_at ??= tx.now;
  return { viewed: true };
}

// ---------- 天堂地獄 ----------

function drawPayload(a: Activity, memberId: string) {
  const mine = a.draws.filter(d => d.member_id === memberId && d.drawn_at);
  if (!mine.length) return null;
  const result: Record<string, unknown> = { drawn_at: mine.map(d => d.drawn_at!).sort()[0] };
  for (const d of mine) {
    const g = a.gifts.find(x => x.id === d.gift_id)!;
    result[d.gift_type] = { result_id: d.id, gift_number: g.gift_number, label: label(g.gift_type, g.gift_number) };
  }
  return result;
}

const requireHeavenHell = (a: Activity) => { if (a.game_mode !== 'heaven-hell') fail('INVALID_PHASE'); };

function completedDraws(a: Activity) {
  // Hell can only open after heaven. Existing rooms opened both at once.
  return a.draws.filter(d => d.gift_type === 'hell' && d.drawn_at).length;
}

function capsuleState(a: Activity, memberId: string) {
  const pending = a.draws.find(d => d.member_id === memberId && d.dispensed_at && !d.drawn_at);
  return { pending: pending?.gift_type ?? null, results: drawPayload(a, memberId) };
}

function nextCapsule(tx: Tx, args: Json) {
  const a = tx.a, m = member(tx);
  requireHeavenHell(a);
  if (args.p_gift_type !== 'heaven' && args.p_gift_type !== 'hell') fail('VALIDATION_FAILED');
  const mine = a.draws.filter(d => d.member_id === m.id);
  const target = mine.find(d => d.gift_type === args.p_gift_type);
  if (!target || (target.gift_type === 'hell' && !mine.some(d => d.gift_type === 'heaven' && d.drawn_at))) fail('INVALID_PHASE');
  return { m, target };
}

export function dispenseCapsule(tx: Tx, args: Json) {
  const { m, target } = nextCapsule(tx, args);
  if (!target.dispensed_at && !target.drawn_at) {
    if (tx.a.status !== 'drawing') fail('INVALID_PHASE');
    target.dispensed_at = tx.now;
    bump(tx, m, null);
  }
  return capsuleState(tx.a, m.id);
}

export function getMyGiftLabels(tx: Tx) {
  const a = tx.a, m = member(tx);
  requireHeavenHell(a);
  const gifts = a.gifts.filter(g => g.owner_id === m.id).sort((p, q) => p.gift_type.localeCompare(q.gift_type));
  return { gifts: gifts.map(g => ({ gift_id: g.id, gift_type: g.gift_type, gift_number: g.gift_number, label: label(g.gift_type, g.gift_number), description: g.description, image_asset_id: g.image_asset_id })) };
}

export function giftEditable(a: Activity, memberId: string) {
  if (a.game_mode !== 'heaven-hell' || a.status !== 'drawing' || a.draws.some(d => d.member_id === memberId && (d.dispensed_at || d.drawn_at))) fail('INVALID_PHASE');
}

export function updateMyGift(tx: Tx, args: Json) {
  const a = tx.a, m = member(tx);
  giftEditable(a, m.id);
  const g = a.gifts.find(x => x.owner_id === m.id && x.gift_type === args.p_gift_type);
  if (!g) fail('VALIDATION_FAILED');
  g.description = textValue(args.p_description, 0, 500);
  return getMyGiftLabels(tx);
}

export function getMyDrawResults(tx: Tx) {
  const m = member(tx);
  requireHeavenHell(tx.a);
  return drawPayload(tx.a, m.id);
}

export function getDrawStatus(tx: Tx) {
  const a = tx.a, m = member(tx);
  requireHeavenHell(a);
  return { drawn_count: completedDraws(a), my_drawn: a.draws.some(d => d.member_id === m.id && d.gift_type === 'hell' && d.drawn_at) };
}

export function drawHeavenHell(tx: Tx, args: Json) {
  const a = tx.a, m = member(tx);
  requireHeavenHell(a);
  if (args.p_gift_type === undefined) {
    // Rooms locked by the previous server can finish on an older client.
    const mine = a.draws.filter(d => d.member_id === m.id);
    if (mine.length !== 2) fail('INVALID_PHASE');
    if (!mine.every(d => d.drawn_at)) {
      if (a.status !== 'drawing' || mine.some(d => 'dispensed_at' in d)) fail('INVALID_PHASE');
      for (const d of mine) d.drawn_at ??= tx.now;
      bump(tx, m, 'draw_revealed');
    }
  } else {
    const { target } = nextCapsule(tx, args);
    if (!target.drawn_at) {
      if (a.status !== 'drawing' || !target.dispensed_at) fail('INVALID_PHASE');
      target.drawn_at = tx.now;
      bump(tx, m, 'draw_revealed');
    }
  }
  return drawPayload(a, m.id);
}

// ---------- 交換與揭曉 ----------

function isExchangeDay(tx: Tx) {
  return !tx.a.exchange_at || exchangeDay(tx.a.exchange_at) === exchangeDay(tx.now);
}

// A missed day can be moved forward. An active call continues even past midnight.
export function rescheduleExchange(tx: Tx, args: Json) {
  const a = tx.a, host = member(tx, true);
  if (!a.exchange_at || a.giver_cursor !== undefined || !isActiveStatus(a.status)
    || exchangeDay(a.exchange_at) >= exchangeDay(tx.now)) fail('INVALID_PHASE');
  if (a.revision !== args.p_expected_revision) fail('REVISION_CONFLICT');
  const date = timestamp(args.p_exchange_at);
  if (!date || exchangeDay(date) < exchangeDay(tx.now)) fail('VALIDATION_FAILED');
  a.exchange_at = date;
  bump(tx, host, 'exchange_rescheduled');
  return roomState(tx);
}

export function beginExchange(tx: Tx) {
  const a = tx.a, host = member(tx, true);
  if (a.status === 'revealing' && a.giver_cursor !== undefined) return roomState(tx);
  // Older rooms may be between the former receiver-led reveal steps.
  if (!['assigned', 'preparing', 'drawing', 'revealing'].includes(a.status)) fail('INVALID_PHASE');
  if (!isExchangeDay(tx)) fail('EXCHANGE_DATE');
  if (a.game_mode === 'heaven-hell' && completedDraws(a) !== activeMembers(a).length) fail('DRAWS_INCOMPLETE');
  a.status = 'revealing';
  a.giver_cursor = 0;
  bump(tx, host, 'exchange_started');
  return roomState(tx);
}

export function projectorState(tx: Tx) {
  member(tx);
  const a = tx.a;
  return {
    room: { id: a.id, name: a.name, game_mode: a.game_mode, status: a.status, revision: a.revision, revealed_at: a.revealed_at },
    reveal_stage: a.status === 'revealing' ? revealStage(tx) : null,
  };
}

function currentAssignment(a: Activity) {
  if (a.status !== 'revealing' || a.giver_cursor === undefined) return;
  const giver = activeMembers(a)[a.giver_cursor];
  return a.assignments.find(x => x.giver_id === giver?.id);
}

// Keep private preferences and the ownership of anonymous wishes out of both the stage and history.
function publicClue(tx: Tx, receiverId: string) {
  return tx.a.game_mode === 'secret-santa' || tx.a.game_mode === 'anonymous-wishlist'
    ? null : clue(tx, receiverId);
}

function revealStage(tx: Tx) {
  const a = tx.a, cursor = a.giver_cursor;
  if (cursor === undefined) return null;
  const roster = activeMembers(a), giver = roster[cursor];
  const base = { cursor, total: roster.length, giver: giver.nickname };
  if (a.game_mode === 'heaven-hell') {
    const gifts = a.gifts.filter(g => g.owner_id === giver.id).map(g => {
      const draw = a.draws.find(d => d.gift_id === g.id && d.drawn_at);
      if (!draw) fail('DRAWS_INCOMPLETE');
      return { label: label(g.gift_type, g.gift_number), recipient: memberById(a, draw.member_id).nickname };
    });
    return { ...base, gifts };
  }
  const pair = currentAssignment(a);
  if (!pair) fail('INVALID_PHASE');
  const recipient = memberById(a, pair.receiver_id).nickname;
  const visible = publicClue(tx, pair.receiver_id);
  return visible ? { ...base, recipient, clue: visible } : { ...base, recipient };
}

export function advanceReveal(tx: Tx, args: Json) {
  const a = tx.a, host = member(tx, true);
  if (a.revealed_at) return roomState(tx);
  if (a.status !== 'revealing' || a.giver_cursor === undefined) fail('INVALID_PHASE');
  const expected = args.p_expected_cursor;
  if (typeof expected !== 'number' || !Number.isInteger(expected) || expected < 0 || expected > a.giver_cursor) fail('REVISION_CONFLICT');
  if (expected < a.giver_cursor) return roomState(tx);
  if (a.giver_cursor + 1 === activeMembers(a).length) {
    a.status = 'completed';
    a.revealed_at = a.completed_at = tx.now;
    bump(tx, host, 'room_revealed');
    a.events.push({ type: 'room_completed', at: tx.now, actor: host.id });
  } else {
    a.giver_cursor++;
    bump(tx, host, null);
  }
  return roomState(tx);
}

export function getRoomHistory(tx: Tx) {
  const a = tx.a;
  member(tx);
  if (!a.revealed_at) return { room_id: a.id, name: a.name, mode: a.game_mode, status: a.status, revealed_at: null, summary_only: true };
  const assignments = activeMembers(a).flatMap(giver => {
    const pair = a.assignments.find(x => x.giver_id === giver.id);
    if (!pair) return [];
    return [{
      assignment_id: pair.id, giver: person(giver), receiver: person(memberById(a, pair.receiver_id)),
      clue: publicClue(tx, pair.receiver_id),
    }];
  });
  const gifts = [...a.gifts].sort((p, q) => p.gift_type.localeCompare(q.gift_type) || p.gift_number - q.gift_number).map(g => {
    const d = a.draws.find(x => x.gift_id === g.id)!;
    return { label: label(g.gift_type, g.gift_number), gift_type: g.gift_type, owner: person(memberById(a, g.owner_id)), recipient: person(memberById(a, d.member_id)), image_asset_id: g.image_asset_id };
  });
  const events = a.events.filter(e => HISTORY_EVENTS.includes(e.type)).map(e => ({ type: e.type, at: e.at }));
  return { room_id: a.id, name: a.name, mode: a.game_mode, status: a.status, revealed_at: a.revealed_at, summary_only: false, assignments, gifts, events };
}

export function markRevealViewed(tx: Tx) {
  const m = member(tx);
  if (!tx.a.revealed_at) fail('INVALID_PHASE');
  m.progress.reveal_viewed_at ??= tx.now;
  return { viewed: true };
}

// ---------- 圖片 ----------

export type MediaPurpose = 'drawing' | 'wishlist-image' | 'gift-image';

/** 上傳前的權限與版本檢查（對應原本的 media_editable）。回傳要比對的版本。 */
export function mediaTarget(tx: Tx, purpose: MediaPurpose, resourceId: string, expected: number | null) {
  const a = tx.a, m = member(tx);
  if (purpose !== 'gift-image' && (expected === null || !Number.isSafeInteger(expected) || expected < 0)) fail('VALIDATION_FAILED');
  if (purpose === 'drawing') {
    editable(tx);
    const w = a.wishes.find(x => x.member_id === m.id && (x.payload as unknown as DrawingRecord).drawing_id === resourceId);
    if (!w || a.game_mode !== 'draw-wishlist') fail('ROOM_NOT_FOUND_OR_FORBIDDEN');
    if (w.status !== 'draft') fail('INVALID_PHASE');
    if (expected !== null && (w.payload as unknown as DrawingRecord).revision !== expected) fail('REVISION_CONFLICT');
    return { m, w };
  }
  if (purpose === 'wishlist-image') {
    editable(tx);
    const w = a.wishes.find(x => x.member_id === m.id && ((x.payload.items as WishlistItemRecord[] | undefined) ?? []).some(i => i.id === resourceId));
    if (!w || a.game_mode !== 'anonymous-wishlist') fail('ROOM_NOT_FOUND_OR_FORBIDDEN');
    if (w.status !== 'draft') fail('INVALID_PHASE');
    if (expected !== null && w.revision !== expected) fail('REVISION_CONFLICT');
    return { m, w };
  }
  giftEditable(a, m.id);
  if (!a.gifts.some(g => g.id === resourceId && g.owner_id === m.id)) fail('ROOM_NOT_FOUND_OR_FORBIDDEN');
  return { m, w: null };
}

/** 圖片驗證成功後寫入對應資源。 */
export function commitMedia(tx: Tx, purpose: MediaPurpose, resourceId: string, assetId: string, expected: number | null, size: { width: number; height: number }) {
  const { m, w } = mediaTarget(tx, purpose, resourceId, expected);
  if (purpose === 'drawing') {
    const d = w!.payload as unknown as DrawingRecord;
    validateStrokes(tx.getStrokes(d.drawing_id), true);
    if (size.width !== 800 || size.height !== 500) fail('VALIDATION_FAILED');
    d.image_asset_id = assetId; d.submitted_at = tx.now; d.revision++;
    w!.status = 'submitted'; w!.submitted_at = tx.now; w!.revision++;
    m.progress.wish_submitted_at = tx.now;
    bump(tx, m, 'wish_submitted');
    return { asset_id: assetId, resource_id: resourceId, committed: true, wish: wishPayload(tx, w!) };
  }
  if (purpose === 'wishlist-image') {
    const item = (w!.payload.items as WishlistItemRecord[]).find(i => i.id === resourceId)!;
    item.image_asset_id = assetId;
    w!.revision++;
  } else tx.a.gifts.find(g => g.id === resourceId)!.image_asset_id = assetId;
  return { asset_id: assetId, resource_id: resourceId, committed: true, wish: null };
}

/** 誰可以看這張圖（對應原本的 can_read_asset）。 */
export function canReadAsset(tx: Tx, asset: { id: string; member_id: string; purpose: MediaPurpose; resource_id: string }) {
  const a = tx.a, m = a.members.find(x => x.player_id === tx.player.id && x.status === 'active');
  if (!m) return false;
  // 只有目前仍被引用的圖片可讀。
  let owner: WishRecord | undefined;
  if (asset.purpose === 'gift-image') {
    if (!a.gifts.some(g => g.id === asset.resource_id && g.image_asset_id === asset.id)) return false;
  } else if (asset.purpose === 'drawing') {
    owner = a.wishes.find(w => (w.payload as unknown as DrawingRecord).drawing_id === asset.resource_id && (w.payload as unknown as DrawingRecord).image_asset_id === asset.id);
    if (!owner) return false;
  } else {
    owner = a.wishes.find(w => ((w.payload.items as WishlistItemRecord[] | undefined) ?? []).some(i => i.id === asset.resource_id && i.image_asset_id === asset.id));
    if (!owner) return false;
  }
  if (asset.member_id === m.id) return true;
  if (asset.purpose === 'wishlist-image') return false;
  if (a.revealed_at) return true;
  if (!['assigned', 'preparing', 'revealing'].includes(a.status) || asset.purpose === 'gift-image') return false;
  if (!owner || owner.status !== 'locked') return false;
  if (a.game_mode === 'draw-wishlist' && currentAssignment(a)?.receiver_id === owner.member_id) return true;
  return a.assignments.some(x => x.giver_id === m.id && x.receiver_id === owner.member_id);
}

export const isActiveStatus = (status: string) => ACTIVE_STATUSES.includes(status);
export { isObject };
