// 測試工具：啟動一個使用暫存資料夾的真實伺服器，並以 Colyseus SDK 連線。
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, type Room } from '@colyseus/sdk';
import { assertTestDatabase } from './guard.ts';

export interface TestServer { base: string; stop(): Promise<void> }

const openRooms: Room[] = [];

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
      await Promise.all(openRooms.splice(0).map(r => r.leave().catch(() => {})));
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

export async function connect(base: string, p: TestPlayer, roomId: string, view?: 'stage') {
  const client = new Client(base);
  client.auth.token = p.token;
  const room = await client.joinOrCreate('gift', { activityId: roomId, view });
  openRooms.push(room);
  const states: any[] = [];
  room.onMessage('state', (s: any) => states.push(s));
  return { room, states };
}

export async function call(room: Room, name: string, args: Record<string, unknown> = {}) {
  const res = await room.request('rpc', { name, args }) as { data?: unknown; error?: { code: string } };
  if (res.error) throw new RpcError(res.error.code);
  return res.data as any;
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
