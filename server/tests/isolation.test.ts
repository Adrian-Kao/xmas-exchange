import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acquireTestSuiteLock, testSuiteLockPath } from '../testing/suiteLock.ts';
import { assertTestCliWorkspace } from '../testing/workspaceGuard.ts';

const runGuard = (changes: NodeJS.ProcessEnv) => spawnSync(process.execPath,
  ['--no-warnings', '--input-type=module', '-e', "import { assertTestDatabase } from './server/tests/guard.ts'; await assertTestDatabase();"],
  { env: { ...process.env, ...changes }, encoding: 'utf8', timeout: 10000 });

test('test guard refuses remote or development database targets before connecting', () => {
  for (const target of ['https://remote.invalid', 'http://127.0.0.1:55321', 'http://127.0.0.1:56321/proxy', 'http://127.0.0.1:56321/?target=other']) {
    const result = runGuard({ SUPABASE_URL: target });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Tests require the isolated harness/);
  }
  for (const connection of ['postgresql://postgres:postgres@127.0.0.1:56322/postgres?host=remote.invalid&port=5432', 'postgresql://postgres:postgres@127.0.0.1:56322/other']) {
    const result = runGuard({ TEST_DATABASE_URL: connection });
    assert.notEqual(result.status, 0); assert.match(result.stderr, /Tests require the isolated harness/);
  }
});

test('test guard refuses missing harness identity or a different database generation', () => {
  const missing = runGuard({ XMAS_TEST_RUN_ID: '' });
  assert.notEqual(missing.status, 0); assert.match(missing.stderr, /Tests require the isolated harness/);
  const stale = runGuard({ XMAS_TEST_RUN_ID: randomUUID() });
  assert.notEqual(stale.status, 0); assert.match(stale.stderr, /Wrong test database generation/);
});

test('test guard verifies that HTTP API and PostgreSQL refer to the same test run', () => {
  const script = `globalThis.fetch = async () => new Response(JSON.stringify('${randomUUID()}'), {status:200,headers:{'content-type':'application/json'}});
    const {assertTestDatabase}=await import('./server/tests/guard.ts'); await assertTestDatabase();`;
  const result = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', script], { env: process.env, encoding: 'utf8', timeout: 10000 });
  assert.notEqual(result.status, 0); assert.match(result.stderr, /API and SQL test databases do not match/);
});

test('the runner holds a host-wide lock shared by all checkouts', () => {
  let accidentalRelease: (() => void) | undefined;
  try { assert.throws(() => { accidentalRelease = acquireTestSuiteLock(); }, /test stack is locked/); }
  finally { accidentalRelease?.(); }
  assert.equal(testSuiteLockPath(), join(tmpdir(), 'xmas-codex-tests.suite.lock'));
});

test('a crashed runner lock is never silently stolen while child servers may still be alive', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xmas-lock-test-')), path = testSuiteLockPath(dir);
  const owner = JSON.stringify({ pid: 2147483647, token: randomUUID() }); writeFileSync(path, owner);
  try { assert.throws(() => acquireTestSuiteLock(dir), /verify its child servers have stopped/); assert.equal(readFileSync(path, 'utf8'), owner); }
  finally { unlinkSync(path); rmdirSync(dir); }
});

test('invalid suite arguments are rejected before touching the stack or its active lock', () => {
  const owner = readFileSync(testSuiteLockPath(), 'utf8');
  const result = spawnSync(process.execPath, ['scripts/test-supabase.mjs', 'invalid-suite'], { env: process.env, encoding: 'utf8', timeout: 10000 });
  assert.notEqual(result.status, 0); assert.match(result.stderr, /Expected server or ui/);
  assert.equal(readFileSync(testSuiteLockPath(), 'utf8'), owner);
});

test('CLI target validation refuses hidden dotenv overrides and a different project before reset', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xmas-workspace-test-')), supa = join(dir, 'supabase'); mkdirSync(supa);
  const file = join(supa, 'config.jsonc');
  const valid = { project_id: 'xmas-codex-tests', api: { port: 56321 }, db: { port: 56322 } };
  writeFileSync(file, JSON.stringify(valid));
  try {
    assert.doesNotThrow(() => assertTestCliWorkspace(dir));
    for (const hidden of [join(dir, '.env'), join(supa, '.env.local')]) {
      writeFileSync(hidden, 'SUPABASE_STACK=another-project');
      try { assert.throws(() => assertTestCliWorkspace(dir), /Unexpected environment\/config override/); }
      finally { unlinkSync(hidden); }
    }
    writeFileSync(file, JSON.stringify({ ...valid, project_id: 'development' }));
    assert.throws(() => assertTestCliWorkspace(dir), /Unexpected Supabase test project/);
  } finally { unlinkSync(file); rmdirSync(supa); rmdirSync(dir); }
});
