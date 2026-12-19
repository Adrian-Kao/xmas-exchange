// 輸入驗證工具，對應原本 SQL 的 keys/text_value/field/text_array/valid_url/settings。
import { randomInt } from 'node:crypto';
import { fail, type GameMode, type Settings, type StrokeDocument } from './types.ts';

export type Json = Record<string, unknown>;

// eslint-disable-next-line no-control-regex -- 刻意比對控制字元以拒絕它們
const CONTROL = /[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]/;

export const charLength = (value: string) => [...value].length;

export function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 物件只能包含允許的欄位，且大小不超過 1 MiB。 */
export function keys(data: unknown, allowed: string[]): asserts data is Json {
  if (!isObject(data) || JSON.stringify(data).length > 1048576) fail('VALIDATION_FAILED');
  for (const key of Object.keys(data)) if (!allowed.includes(key)) fail('VALIDATION_FAILED');
}

/** 去除前後空白；空字串視為 null。檢查長度與控制字元。 */
export function textValue(value: unknown, min: number, max: number): string | null {
  if (value !== null && value !== undefined && typeof value !== 'string') fail('VALIDATION_FAILED');
  const v = typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
  if ((v === null && min > 0) || (v !== null && charLength(v) > max) || (v !== null && CONTROL.test(v))) fail('VALIDATION_FAILED');
  return v;
}

export function field(data: Json, key: string, min: number, max: number) {
  return textValue(data[key], min, max);
}

export function textArray(data: unknown, max: number, length: number): string[] {
  if (data === null || data === undefined) return [];
  if (!Array.isArray(data) || data.length > max) fail('VALIDATION_FAILED');
  return data.map(item => {
    if (typeof item !== 'string') fail('VALIDATION_FAILED');
    return textValue(item, 0, length) ?? '';
  });
}

export function money(value: unknown, allowNull = true): number | null {
  if ((value === null || value === undefined) && allowNull) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 99999999) fail('VALIDATION_FAILED');
  return Math.round(value * 100) / 100;
}

export function timestamp(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') fail('VALIDATION_FAILED');
  const t = Date.parse(value);
  if (!Number.isFinite(t)) fail('VALIDATION_FAILED');
  return new Date(t).toISOString();
}

export function uuid(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) fail('VALIDATION_FAILED');
  return value.toLowerCase();
}

export function int(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) fail('VALIDATION_FAILED');
  return value;
}

const SETTING_KEYS: Record<GameMode, (keyof Settings)[]> = {
  'heaven-hell': ['exclude_own_gifts', 'heaven_budget_max', 'hell_budget_max'],
  'anonymous-wishlist': ['max_items_per_member', 'allow_sender_guess'],
  emoji: ['max_emojis', 'allow_hint', 'allow_sender_guess'],
  zhuyin: ['allow_hint', 'allow_sender_guess'],
  'secret-santa': ['require_preferences', 'allow_sender_guess'],
  keyword: ['allow_sender_guess'],
  'draw-wishlist': ['allow_sender_guess'],
};
const SETTING_DEFAULTS: Record<GameMode, Settings> = {
  'heaven-hell': { exclude_own_gifts: true },
  'anonymous-wishlist': { max_items_per_member: 1, allow_sender_guess: false },
  emoji: { max_emojis: 5, allow_hint: true, allow_sender_guess: true },
  zhuyin: { allow_hint: true, allow_sender_guess: true },
  'secret-santa': { require_preferences: false, allow_sender_guess: true },
  keyword: { allow_sender_guess: true },
  'draw-wishlist': { allow_sender_guess: true },
};

export function settings(mode: GameMode, data: unknown): Settings {
  keys(data, SETTING_KEYS[mode]);
  for (const [key, value] of Object.entries(data)) {
    if (key === 'max_items_per_member' || key === 'max_emojis') int(value, 1, key === 'max_items_per_member' ? 3 : 8);
    else if (key === 'heaven_budget_max' || key === 'hell_budget_max') money(value, false);
    else if (typeof value !== 'boolean') fail('VALIDATION_FAILED');
  }
  return { ...SETTING_DEFAULTS[mode], ...(data as Settings) };
}

/** 房間不設人數上限時的系統安全上限。 */
export const ROOM_HARD_CAP = 200;

/** 人數上限：未提供或 null 表示不限。 */
export function maxPlayers(value: unknown): number | null {
  return value === undefined || value === null ? null : int(value, 2, ROOM_HARD_CAP);
}

/** 隨機排列；excludeSelf 時保證沒有人排到自己原本的位置。 */
export function permutation<T>(ids: T[], excludeSelf = true): T[] {
  if (ids.length < 2 || ids.length > ROOM_HARD_CAP) fail('VALIDATION_FAILED');
  for (let attempt = 0; attempt < 10000; attempt++) {
    const a = [...ids];
    for (let i = a.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    if (!excludeSelf || a.every((v, i) => v !== ids[i])) return a;
  }
  return fail('INTERNAL_ERROR');
}

export function validateStrokes(doc: unknown, complete: boolean): asserts doc is StrokeDocument {
  keys(doc, ['version', 'strokes']);
  if (doc.version !== 1 || !Array.isArray(doc.strokes) || doc.strokes.length > 1000) fail('VALIDATION_FAILED');
  let points = 0, ink = false;
  for (const s of doc.strokes) {
    keys(s, ['tool', 'color', 'width', 'points']);
    if (!('tool' in s && 'color' in s && 'width' in s && 'points' in s)) fail('VALIDATION_FAILED');
    if ((s.tool !== 'pen' && s.tool !== 'eraser') || typeof s.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(s.color)) fail('VALIDATION_FAILED');
    if (typeof s.width !== 'number' || s.width < 1 || s.width > 64 || !Array.isArray(s.points) || s.points.length < 1) fail('VALIDATION_FAILED');
    for (const p of s.points) {
      keys(p, ['x', 'y']);
      points++;
      if (points > 20000 || typeof p.x !== 'number' || typeof p.y !== 'number' || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) fail('VALIDATION_FAILED');
      if (s.tool === 'pen' && s.color.toLowerCase() !== '#ffffff') ink = true;
    }
  }
  if (complete && !ink) fail('VALIDATION_FAILED');
}

// 注音開頭：每字一個注音符號，去掉空白與聲調。
const ZHUYIN = /^[ㄅ-ㄩ]$/u;
export function zhuyinInitials(tokens: string[]): string[] {
  const result: string[] = [];
  for (const token of tokens) {
    for (const c of token.replace(/[\sˉˊˇˋ˙]/gu, '')) {
      if (!ZHUYIN.test(c)) fail('VALIDATION_FAILED');
      result.push(c);
    }
  }
  return result;
}
export const isAllHan = (text: string) => /^[㐀-䶿一-鿿豈-﫿]+$/u.test(text);

// 刻意逐一列出 Emoji 相關碼位（含連接符與變體選擇符），不是要比對組合字元。
/* eslint-disable no-misleading-character-class */
const EMOJI_ALLOWED = /^[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{200D}\u{FE0F}\u{20E3}0-9#*]+$/u;
const EMOJI_REQUIRED = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{20E3}]/u;
/* eslint-enable no-misleading-character-class */
export const validEmoji = (t: string) => charLength(t) <= 32 && EMOJI_ALLOWED.test(t) && EMOJI_REQUIRED.test(t);
