// 前端與 GiftExchange 伺服器的連線：身分保存、HTTP 呼叫、Colyseus 房間連線。
import { Client, type Room } from '@colyseus/sdk';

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
  disconnectAll();
  for (const listener of identityListeners) listener();
}

export function subscribeIdentity(listener: () => void) {
  identityListeners.add(listener);
  const storage = (e: StorageEvent) => { if (e.key === IDENTITY_KEY) { cachedIdentity = undefined; listener(); } };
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
  if (identity) headers.set('Authorization', `Bearer ${identity.token}`);
  let res: Response;
  try {
    res = await fetch(`${serverUrl()}${path}`, { ...init, headers });
  } catch {
    throw new ServerCallError('NETWORK_ERROR', true);
  }
  const body = await res.json().catch(() => null) as { error?: { code: string; retryable?: boolean } } | null;
  if (!res.ok || body?.error) throw new ServerCallError(body?.error?.code || 'INTERNAL_ERROR', body?.error?.retryable ?? res.status >= 500);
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

// ---------- Colyseus 房間 ----------

type StateListener = (result: { data?: unknown; error?: { code: string } }) => void;
type LiveListener = (live: boolean) => void;

const connections = new Map<string, Promise<Room>>();
const stateListeners = new Map<string, Set<StateListener>>();
const liveListeners = new Map<string, Set<LiveListener>>();

function notifyLive(roomId: string, live: boolean) {
  for (const listener of liveListeners.get(roomId) ?? []) listener(live);
}

const feedKey=(id:string,projector:boolean)=>projector?id+'/stage':id;

/** 投影與個人操作使用不同連線，讓伺服器選擇各自可讀的 DTO。 */
export function roomConnection(roomId: string, projector=false): Promise<Room> {
  const key=feedKey(roomId,projector);
  const existing = connections.get(key);
  if (existing) return existing;
  const identity = getIdentity();
  if (!identity) return Promise.reject(new ServerCallError('AUTH_REQUIRED'));
  const connecting = (async () => {
    const client = new Client(serverUrl());
    client.auth.token = identity.token;
    let room: Room;
    try {
      room = await client.joinOrCreate('gift', { activityId: roomId, view:projector?'stage':'player' });
    } catch (error) {
      const message = (error as Error)?.message || '';
      throw new ServerCallError(['AUTH_EXPIRED', 'ROOM_NOT_FOUND_OR_FORBIDDEN'].includes(message) ? message : 'NETWORK_ERROR', true);
    }
    room.onMessage('state', (result: Parameters<StateListener>[0]) => {
      for (const listener of stateListeners.get(key) ?? []) listener(result);
    });
    room.onDrop(() => notifyLive(key, false));
    room.onReconnect(() => notifyLive(key, true));
    room.onLeave(() => {
      if (connections.get(key) === connecting) connections.delete(key);
      notifyLive(key, false);
    });
    notifyLive(key, true);
    return room;
  })();
  connections.set(key, connecting);
  connecting.catch(() => { if (connections.get(key) === connecting) connections.delete(key); });
  return connecting;
}

export function subscribeRoom(roomId: string, onState: StateListener, onLive: LiveListener, projector=false) {
  const key=feedKey(roomId,projector);
  let states = stateListeners.get(key), lives = liveListeners.get(key);
  if (!states) stateListeners.set(key, states = new Set());
  if (!lives) liveListeners.set(key, lives = new Set());
  states.add(onState);
  lives.add(onLive);
  return () => { states.delete(onState); lives.delete(onLive); };
}

export function disconnectAll() {
  for (const [roomId, connecting] of connections) {
    connections.delete(roomId);
    connecting.then(room => room.leave()).catch(() => {});
  }
}
