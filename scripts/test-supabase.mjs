// Own a dedicated, disposable stack. Never load .env.local or inherit a database target.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, copyFileSync, readdirSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { acquireTestSuiteLock } from '../server/testing/suiteLock.ts';
import { assertTestCliWorkspace } from '../server/testing/workspaceGuard.ts';

const root = resolve(import.meta.dirname, '..');
const workdir = join(root, '.context', 'supabase-tests');
const project = 'xmas-codex-tests';
const cli = join(root, 'node_modules', 'supabase', 'dist', 'supabase.js');
const suite = process.argv[2] ?? 'server';
if (!['server', 'ui'].includes(suite)) throw new Error('Expected server or ui');
const releaseLock = acquireTestSuiteLock();
let retainLock = false;
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(SUPABASE|VITE_|PG|DATABASE_|TEST_DATABASE|XMAS_TEST|DATA_DIR)/i.test(key)));
env.SUPABASE_TELEMETRY_DISABLED = 'true';
const safe = s => s.replace(/eyJ[A-Za-z0-9_.-]+/g, '[redacted-token]').replace(/sb_(secret|publishable)_[A-Za-z0-9_-]+/g, '[redacted-key]');
function runCli(args, json = false) {
  assertTestCliWorkspace(workdir);
  const result = spawnSync(process.execPath, [cli, ...args, '--workdir', workdir], { cwd: root, env, encoding: 'utf8', maxBuffer: 12 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(safe(`Supabase ${args[0]} failed: ${result.stderr}\n${result.stdout}`));
  return json ? JSON.parse(result.stdout) : result.stdout;
}
try {
  mkdirSync(join(workdir, 'supabase', 'migrations'), { recursive: true });
  // A dedicated fixed identity and ports; never reset the project's development stack.
  const config = {
    project_id: project,
    api: { enabled: true, port: 56321, schemas: ['public'], extra_search_path: ['public', 'extensions'] },
    db: { port: 56322, shadow_port: 56320, major_version: 17, seed: { enabled: false } },
    studio: { enabled: false }, local_smtp: { enabled: false }, analytics: { enabled: false },
    edge_runtime: { enabled: false }, storage: { enabled: true, file_size_limit: '5MiB' },
    auth: { enabled: true, site_url: 'http://127.0.0.1:5174' },
  };
  writeFileSync(join(workdir, 'supabase', 'config.jsonc'), JSON.stringify(config, null, 2));
  const migrations = join(workdir, 'supabase', 'migrations');
  // Remove stale migration files only from this explicitly owned scratch directory.
  for (const file of readdirSync(migrations)) {
    if (!/^\d+_[\w-]+\.sql$/.test(file)) throw new Error('Unexpected file in test migration directory');
    unlinkSync(join(migrations, file));
  }
  for (const file of readdirSync(join(root, 'supabase', 'migrations')).filter(f => f.endsWith('.sql'))) {
    copyFileSync(join(root, 'supabase', 'migrations', file), join(migrations, file));
  }
  console.log('Starting isolated Supabase test stack (API 56321 / DB 56322)…');
  runCli(['start', '-x', 'studio,postgres-meta,mailpit,edge-runtime,logflare,vector,imgproxy,supavisor,realtime']);
  const status = runCli(['status', '-o', 'json'], true);
  const api = new URL(status.API_URL), db = new URL(status.DB_URL);
  if (!['127.0.0.1', 'localhost'].includes(api.hostname) || api.port !== '56321'
    || !['127.0.0.1', 'localhost'].includes(db.hostname) || db.port !== '56322') throw new Error('Unsafe test database target');
  runCli(['db', 'reset', '--no-seed', '--yes']);
  const client = new pg.Client({ connectionString: status.DB_URL });
  await client.connect();
  const runId = randomUUID();
  try {
    // Kept out of migrations; production has no test marker or fixtures.
    await client.query(`create schema xmas_test;
      revoke all on schema xmas_test from public, anon, authenticated;
      create table xmas_test.guard (run_id uuid primary key);
      grant usage on schema xmas_test to service_role;
      grant select on xmas_test.guard to service_role;
      create function public.xmas_test_run_id() returns uuid language sql stable security invoker set search_path = ''
        as 'select run_id from xmas_test.guard';
      revoke all on function public.xmas_test_run_id() from public, anon, authenticated;
      grant execute on function public.xmas_test_run_id() to service_role;
      notify pgrst, 'reload schema';`);
    await client.query('insert into xmas_test.guard values ($1)', [runId]);
  } finally { await client.end(); }
  const apiGuard = createClient(status.API_URL, status.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt++) {
    const { data, error } = await apiGuard.rpc('xmas_test_run_id');
    if (!error && data === runId) { ready = true; break; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!ready) throw new Error('Test API guard not ready; refusing to run tests');
  const testEnv = { ...env, NODE_ENV: 'test', XMAS_TEST_RUN_ID: runId, SUPABASE_URL: status.API_URL,
    SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY, SUPABASE_ANON_KEY: status.ANON_KEY,
    SUPABASE_MEDIA_BUCKET: 'media', TEST_DATABASE_URL: status.DB_URL };
  let args;
  if (suite === 'server') args = ['--no-warnings', '--test', '--test-concurrency=1', ...process.argv.slice(3), 'server/tests/*.test.ts'];
  else if (suite === 'ui') args = ['node_modules/@playwright/test/cli.js', 'test', '--config', 'playwright.backend.config.ts', ...process.argv.slice(3)];
  else throw new Error('Expected server or ui');
  console.log(`Running ${suite} tests with a fresh database (run ${runId}).`);
  const child = spawn(process.execPath, args, { cwd: root, env: testEnv, stdio: 'inherit', detached: process.platform !== 'win32' });
  let forced;
  let cancelled = false;
  const cancel = () => {
    if (!child.pid || cancelled) return;
    cancelled = true;
    if (process.platform === 'win32') {
      const stopped = spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      if (stopped.status !== 0) retainLock = true;
    }
    else {
      try { process.kill(-child.pid, 'SIGTERM'); } catch { /* Already exited. */ }
      forced = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Already exited. */ } }, 5000);
      forced.unref();
    }
  };
  process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
  try {
    const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
    process.exitCode = code ?? 1;
  } finally {
    process.removeListener('SIGINT', cancel); process.removeListener('SIGTERM', cancel);
    // The test runner may exit before grandchildren finish their SIGTERM handlers.
    if (cancelled && child.pid && process.platform !== 'win32') {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Process group already exited. */ }
    }
    if (forced) clearTimeout(forced);
  }
} finally {
  if (retainLock) console.error('Could not confirm child process cleanup; test lock retained for inspection.');
  else releaseLock();
}
