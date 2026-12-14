// Only a dedicated, pre-authorized Supabase Cloud project can run this suite.
import { spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { acquireTestSuiteLock } from '../server/testing/suiteLock.ts';
import { testEnvironment } from '../server/testing/cloud.ts';
import { claimTestProject, assertTestDatabase, releaseTestProject } from '../server/testing/cloudRun.ts';

const root = resolve(import.meta.dirname, '..');
const suite = process.argv[2] ?? 'server';
if (!['server', 'ui'].includes(suite)) throw new Error('Expected server or ui');
const args = suite === 'server'
  ? ['--no-warnings', '--test', '--test-concurrency=1', ...process.argv.slice(3), 'server/tests/*.test.ts']
  : ['node_modules/@playwright/test/cli.js', 'test', '--config', 'playwright.backend.config.ts', ...process.argv.slice(3)];
let env;
try { env = testEnvironment(root); }
catch (error) {
  console.error('Supabase tests stopped before connecting.', error.message);
  process.exit(1);
}
const releaseLock = acquireTestSuiteLock();
let retainLock = false;
let testEnv;
try {
  testEnv = await claimTestProject(env);
  await assertTestDatabase(testEnv);
  console.log(`Running ${suite} tests on the isolated Supabase Cloud project.`);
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
  if (retainLock) console.error('Could not confirm child process cleanup. Both test locks retained for inspection.');
  else {
    try { if (testEnv) await releaseTestProject(testEnv); }
    finally { releaseLock(); }
  }
}
