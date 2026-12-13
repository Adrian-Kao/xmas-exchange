import { getIdentity, httpJson, roomConnection, ServerCallError } from '../lib/server';
const messages: Record<string,string> = {
  EXCHANGE_DATE:'今天不是指定開箱日，請確認房間的開箱日期。',
  AUTH_REQUIRED:'請先輸入暱稱建立身分，或以身分碼恢復。', AUTH_EXPIRED:'這個身分已失效，請重新建立或以身分碼恢復。',
  ROOM_NOT_FOUND_OR_FORBIDDEN:'找不到房間，或目前身分沒有存取權。', INVALID_JOIN_CODE:'邀請碼無效，請確認後重試。', ROOM_UNAVAILABLE:'房間已鎖定、截止或不再開放加入。', ROOM_FULL:'房間人數已滿。', HOST_ONLY:'此操作僅限房主。', INVALID_PHASE:'目前活動階段不能進行此操作。', DEADLINE_PASSED:'提交截止時間已過，請聯絡房主。', VALIDATION_FAILED:'資料不完整或格式不正確，請確認欄位與活動規則。', WISHES_INCOMPLETE:'還有人尚未提交完整願望。', DRAWS_INCOMPLETE:'還有人尚未抽取禮物。', REVISION_CONFLICT:'另一個分頁或裝置已更新資料。請重新載入後再編輯，尚未同步的內容仍保留在此頁。', MEDIA_NOT_READY:'圖片尚未完成驗證，請重新提交或稍後再試。', MEDIA_INVALID:'圖片無法驗證、超過大小限制或畫作空白。請選擇有效的 PNG、JPEG、WebP。', MEDIA_PROCESSING:'圖片正在處理，請稍後重新整理。', RATE_LIMITED:'操作過於頻繁，請稍後再試。', INTERNAL_ERROR:'暫時無法完成操作，請稍後重試。', NETWORK_ERROR:'無法連線到伺服器，已儲存的進度仍保留在伺服器。',
};
export class BackendError extends Error {
  constructor(public code: string, public retryable = false) { super(messages[code] || messages.INTERNAL_ERROR); this.name = 'BackendError'; }
}
export function normalizeError(error: unknown): BackendError {
  if (error instanceof BackendError) return error;
  if (error instanceof ServerCallError) return new BackendError(messages[error.code] ? error.code : 'INTERNAL_ERROR', error.retryable);
  const e = error as { message?: string };
  if (e?.message && messages[e.message]) return new BackendError(e.message, ['MEDIA_PROCESSING','MEDIA_NOT_READY','INTERNAL_ERROR'].includes(e.message));
  return new BackendError(error instanceof TypeError ? 'NETWORK_ERROR' : 'INTERNAL_ERROR', true);
}
export type Json = string|number|boolean|null|Json[]|{[key:string]:Json|undefined};
type Args = Record<string,unknown>;
// 不在房間內的函式走 HTTP；其餘透過該活動的 Colyseus 房間連線，由伺服器依序處理。
const HTTP_ONLY = new Set(['ensure_profile','create_room','join_room','get_my_rooms']);
export async function rpc(name:string,args:Args={},expectedUserId?:string):Promise<Json> {
  try {
    const identity = getIdentity();
    if (!identity) throw new BackendError('AUTH_REQUIRED');
    // 排隊中的儲存不能在切換身分後送到另一個身分。
    if (expectedUserId && identity.player_id !== expectedUserId) throw new BackendError('AUTH_EXPIRED');
    let result: { data?: unknown; error?: { code: string; retryable?: boolean } };
    if (HTTP_ONLY.has(name) || typeof args.p_room_id !== 'string') {
      result = await httpJson(`/api/rpc/${name}`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(args) });
    } else {
      const room = await roomConnection(args.p_room_id,name==='get_stage_view');
      try { result = await room.request('rpc', { name, args }, { timeout: 15000 }); }
      catch { throw new BackendError('NETWORK_ERROR', true); }
    }
    if (result.error) throw new BackendError(result.error.code || 'INTERNAL_ERROR', result.error.retryable);
    return (result.data ?? null) as Json;
  } catch(error) { throw normalizeError(error); }
}
export async function dto<T>(request:Promise<Json>):Promise<T> { return await request as unknown as T; }
export function json(value:unknown):Json { return value as Json; }
