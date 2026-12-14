// 測試工具：啟動一個使用暫存資料夾的真實伺服器，並以 Supabase Realtime 連線。
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { watchSignals } from '../../shared/roomSignals.ts';
import { assertTestDatabase } from '../testing/cloudRun.ts';

export interface TestServer { base: string; stop(): Promise<void> }

const observers = new Set<() => void>();

export async function startServer(): Promise<TestServer> {
  await assertTestDatabase();
  const dataDir = mkdtempSync(join(tmpdir(), 'giftexchange-test-'));
  const port = 30000 + Math.floor(Math.random() * 20000);
  const child: ChildProcess = spawn(process.execPath, ['--no-warnings', 'server/index.ts'], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, DIST_DIR: join(dataDir, 'no-dist') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout!.on('data', d => { log += d; });
  child.stderr!.on('data', d => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/healthz`)).ok) { ready = true; break; } } catch { /* 尚未啟動 */ }
    if (child.exitCode !== null) throw new Error(`server exited:\n${log}`);
    await new Promise(r => setTimeout(r, 100));
  }
  if (!ready) { child.kill(); throw new Error(`Server startup timeout: ${log}`); }
  return {
    base,
    async stop() {
      for (const stop of observers) stop();
      observers.clear();
      if (child.exitCode === null && child.signalCode === null) {
        const exited = new Promise(r => child.once('exit', r));
        child.kill(); await exited;
      }
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export class RpcError extends Error {
  code: string;
  constructor(code: string) { super(code); this.code = code; }
}

export interface TestPlayer { id: string; token: string; name: string }

export async function newPlayer(base: string, name: string): Promise<TestPlayer> {
  const res = await fetch(`${base}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nickname: name }) });
  const body = await res.json() as { player_id: string; token: string };
  return { id: body.player_id, token: body.token, name };
}

export async function http(base: string, p: TestPlayer, name: string, args: unknown = {}) {
  const res = await fetch(`${base}/api/rpc/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${p.token}` }, body: JSON.stringify(args) });
  const body = await res.json() as { data?: unknown; error?: { code: string } };
  if (body.error) throw new RpcError(body.error.code);
  return body.data as any;
}

type Room = { base: string; player: TestPlayer; id: string; view: 'player' | 'stage' };

export async function connect(base: string, player: TestPlayer, roomId: string, view: 'player' | 'stage' = 'player') {
  const room = { base, player, id: roomId, view };
  const read = () => call(room, view === 'stage' ? 'get_stage_view' : 'get_room_state', { p_room_id: roomId });
  const states: any[] = [{ data: await read() }];
  return { room, states, read };
}

// No polling here. The integration assertions must depend on a real private Broadcast.
export async function observe({ room, states, read }: Awaited<ReturnType<typeof connect>>) {
  const client = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  let live = false;
  const stop = watchSignals(client, room.id, {
    async authorize(access_token) {
      const res = await fetch(`${room.base}/api/rooms/${room.id}/listen`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + room.player.token },
        body: JSON.stringify({ access_token }),
      });
      if (!res.ok) throw new Error('Subscription refused');
    },
    status(ready) { live = ready; },
    changed() { void read().then(data => states.push({ data }), error => states.push({ error })); },
  });
  observers.add(stop);
  await waitFor(() => live && states.length > 1, 15000);
  const { data: { session } } = await client.auth.getSession();
  if (!session) throw new Error('Missing listener session');
  return session.user.id;
}

export async function call(room: Room, name: string, args: Record<string, unknown> = {}) {
  const response = await fetch(`${room.base}/api/rooms/${room.id}/${room.view}/${name}`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + room.player.token },
    body: JSON.stringify(args),
  });
  const result = await response.json() as { data?: any; error?: { code: string } };
  if (result.error) throw new RpcError(result.error.code);
  return result.data;
}

export async function rejects(promise: Promise<unknown>, code: string) {
  try { await promise; } catch (e) {
    const actual = (e as RpcError).code ?? (e as Error).message;
    if (actual !== code) throw new Error(`expected ${code}, got ${actual}`, { cause: e });
    return;
  }
  throw new Error(`expected ${code}, but it succeeded`);
}

export async function waitFor(check: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise(r => setTimeout(r, 25));
  }
}

export async function upload(base: string, p: TestPlayer, query: Record<string, string | number>, bytes: Uint8Array, mime: string) {
  const qs = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]));
  const res = await fetch(`${base}/api/media?${qs}`, { method: 'POST', headers: { 'content-type': mime, authorization: `Bearer ${p.token}` }, body: bytes });
  const body = await res.json() as { data?: any; error?: { code: string } };
  if (body.error) throw new RpcError(body.error.code);
  return body.data;
}
