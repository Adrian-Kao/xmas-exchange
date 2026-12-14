// 同源 API 與可跨裝置恢復的身分碼。即時通知不攜帶遊戲資料。
export interface Identity { player_id: string; token: string; display_name: string }

const IDENTITY_KEY = 'giftexchange:identity';

/** 伺服器網址：正式版與網頁同一個網址；開發時前端在 Vite，伺服器在 2567 埠。 */
export function serverUrl(): string {
  const configured = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (configured) return configured.replace(/\/$/, '');
  return import.meta.env.DEV ? `${location.protocol}//${location.hostname}:2567` : location.origin;
}

// ---------- 身分（暱稱 + 存在瀏覽器的身分碼）----------

const identityListeners = new Set<() => void>();
let cachedIdentity: Identity | null | undefined;

export function getIdentity(): Identity | null {
  if (cachedIdentity !== undefined) return cachedIdentity;
  try {
    const parsed = JSON.parse(localStorage.getItem(IDENTITY_KEY) || 'null');
    cachedIdentity = parsed && typeof parsed.token === 'string' && typeof parsed.player_id === 'string' ? parsed : null;
  } catch {
    cachedIdentity = null;
  }
  return cachedIdentity ?? null;
}

export function setIdentity(identity: Identity | null) {
  cachedIdentity = identity;
  try {
    if (identity) localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
    else localStorage.removeItem(IDENTITY_KEY);
  } catch { /* 無痕模式等情況：身分只留在這個分頁 */ }
  for (const listener of identityListeners) listener();
}

export function subscribeIdentity(listener: () => void) {
  identityListeners.add(listener);
  const storage = (e: StorageEvent) => { if (e.key === IDENTITY_KEY || e.key === null) { cachedIdentity = undefined; listener(); } };
  window.addEventListener('storage', storage);
  return () => { identityListeners.delete(listener); window.removeEventListener('storage', storage); };
}

// ---------- HTTP ----------

export class ServerCallError extends Error {
  code: string;
  retryable: boolean;
  constructor(code: string, retryable = false) {
    super(code);
    this.code = code;
    this.retryable = retryable;
  }
}

export async function httpJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const identity = getIdentity(), headers = new Headers(init.headers);
  if (identity && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${identity.token}`);
  let res: Response;
  try {
    res = await fetch(`${serverUrl()}${path}`, { ...init, headers, cache: 'no-store' });
  } catch {
    throw new ServerCallError('NETWORK_ERROR', true);
  }
  const body = await res.json().catch(() => null) as { error?: { code: string; retryable?: boolean } } | null;
  if (!res.ok || !body || body.error) throw new ServerCallError(body?.error?.code || 'INTERNAL_ERROR', body?.error?.retryable ?? res.status >= 500);
  return body as T;
}

export async function httpBlob(path: string): Promise<Blob> {
  const identity = getIdentity();
  let res: Response;
  try {
    res = await fetch(`${serverUrl()}${path}`, { headers: identity ? { Authorization: `Bearer ${identity.token}` } : {} });
  } catch {
    throw new ServerCallError('NETWORK_ERROR', true);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: { code: string } } | null;
    throw new ServerCallError(body?.error?.code || 'INTERNAL_ERROR');
  }
  return res.blob();
}
