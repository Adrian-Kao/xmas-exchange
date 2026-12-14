import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import ignoreModule from 'ignore';
import { projectOrigin, serverConfig } from '../supabase.ts';
import { testConnection, testEnvironment } from '../testing/cloud.ts';
import { assertTestDatabase, verifyIdentity } from '../testing/cloudRun.ts';
import { acquireTestSuiteLock, testSuiteLockPath } from '../testing/suiteLock.ts';

const target = 'https://testproject.supabase.co';
const credentials = {
  TEST_SUPABASE_URL: target, TEST_SUPABASE_SECRET_KEY: 'sb_secret_test', TEST_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  TEST_DATABASE_URL: 'postgresql://postgres.testproject:test%3Fpass@aws-0-test-east-1.pooler.supabase.com:5432/postgres',
};
function workspace(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'xmas-tests-'));
  t.after(() => rmdirSync(dir));
  return dir;
}

test('Git and Vercel keep game definitions while excluding local data and secrets', () => {
  for (const file of ['.gitignore', '.vercelignore']) {
    const rules = ignoreModule.default().add(readFileSync(new URL('../../' + file, import.meta.url), 'utf8'));
    for (const path of ['src/data/gameModes.ts', 'api/gift.ts', 'vercel.json']) {
      assert.equal(rules.ignores(path), false, file + ' excludes ' + path);
    }
    for (const path of ['data/gifts.sqlite', '.env.local', '.env.test.local']) {
      assert.equal(rules.ignores(path), true, file + ' includes ' + path);
    }
  }
});

test('server uses the hosted origin and prefers the server secret over the legacy service role', () => {
  const env = { SUPABASE_URL: target + '/', SUPABASE_SERVICE_ROLE_KEY: 'legacy' };
  assert.equal(serverConfig(env).url, target);
  assert.equal(serverConfig(env).key, 'legacy');
  assert.equal(serverConfig({ ...env, SUPABASE_SECRET_KEY: 'sb_secret_test' }).key, 'sb_secret_test');
  assert.throws(() => serverConfig({ SUPABASE_URL: target }), /server-only/);
  assert.throws(() => serverConfig({ SUPABASE_URL: target, SUPABASE_SECRET_KEY: 'sb_publishable_test' }), /server-only/);
  for (const url of [undefined, 'http://127.0.0.1', 'https://example.org', 'https://ref.supabase.co.evil.example',
    'https://user:pass@testproject.supabase.co', target + '/proxy', target + '?ref=other', target + '#anything']) {
    assert.throws(() => projectOrigin(url), /hosted project/);
  }
});

test('test suite cannot inherit an application target, bucket, public key or database', t => {
  const root = workspace(t);
  const app = { SUPABASE_URL: 'https://live.supabase.co', SUPABASE_SECRET_KEY: 'live', SUPABASE_MEDIA_BUCKET: 'live',
    SUPABASE_SERVICE_ROLE_KEY: 'private', DATABASE_URL: 'unrelated', PGHOST: 'other', VITE_SERVER_URL: 'https://live.example.org',
    NODE_TLS_REJECT_UNAUTHORIZED: '0', XMAS_TEST_RUN_ID: randomUUID() };
  assert.throws(() => testEnvironment(root, app), /separate Supabase test project/);
  const file = join(root, '.env.test.local');
  writeFileSync(file, Object.entries(credentials).map(([name, value]) => name + '=' + value).join('\n'));
  try {
    const clean = testEnvironment(root, app);
    assert.equal(clean.SUPABASE_URL, target);
    assert.equal(clean.SUPABASE_MEDIA_BUCKET, 'media');
    assert.equal(clean.SUPABASE_SECRET_KEY, credentials.TEST_SUPABASE_SECRET_KEY);
    assert.equal(clean.SUPABASE_ANON_KEY, credentials.TEST_SUPABASE_PUBLISHABLE_KEY);
    assert.equal(clean.NODE_ENV, 'test');
    for (const key of ['PGHOST', 'DATABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'VITE_SERVER_URL', 'NODE_TLS_REJECT_UNAUTHORIZED', 'XMAS_TEST_RUN_ID']) {
      assert.equal(clean[key], undefined);
    }
  } finally { unlinkSync(file); }
});

test('test runner refuses an application project or shared secret even under an override', t => {
  const root = workspace(t);
  for (const name of ['.env.local', '.env.production', '.env.development.local']) {
    const path = join(root, name);
    writeFileSync(path, 'VITE_SUPABASE_URL=' + target + '/');
    try { assert.throws(() => testEnvironment(root, credentials), /application project/); }
    finally { unlinkSync(path); }
  }
  assert.throws(() => testEnvironment(root, { ...credentials, SUPABASE_URL: target }), /application project/);
  assert.throws(() => testEnvironment(root, { ...credentials, SUPABASE_SECRET_KEY: credentials.TEST_SUPABASE_SECRET_KEY }), /reuse/);
  assert.throws(() => testEnvironment(root, { ...credentials, TEST_SUPABASE_PUBLISHABLE_KEY: credentials.TEST_SUPABASE_SECRET_KEY }), /separate test/);
});

test('only verified TLS to a matching Supabase direct host or session pooler is allowed', () => {
  const db = (url: string) => testConnection({ SUPABASE_URL: target, TEST_DATABASE_URL: url });
  const direct = 'postgres://postgres:pass@db.testproject.supabase.co:5432/postgres';
  assert.equal(db(direct).ssl.rejectUnauthorized, true);
  assert.equal(db(credentials.TEST_DATABASE_URL).password, 'test?pass');
  for (const url of [direct + '?host=other', direct + '?sslmode=disable', direct + '#path',
    direct.replace('testproject', 'live'), direct.replace('5432', '6543'), direct.replace('/postgres:pass', '/user:pass'),
    direct.replace('db.testproject.supabase.co', '127.0.0.1'), direct.replace('/postgres:pass', '/postgres:'),
    credentials.TEST_DATABASE_URL.replace('postgres.testproject', 'postgres.live'),
    credentials.TEST_DATABASE_URL.replace('supabase.com', 'supabase.com.example.org')]) {
    assert.throws(() => db(url), /TEST_DATABASE_URL/);
  }
});

test('the server requires an active run with matching API and SQL markers', async () => {
  const project_id = randomUUID(), run_id = randomUUID();
  const identity = { project_id, run_id };
  await assert.rejects(assertTestDatabase({ NODE_ENV: 'test' }), /isolated harness/);
  assert.throws(() => verifyIdentity(undefined, null, null), /not enabled/);
  assert.throws(() => verifyIdentity(identity, identity, null), /already in use/);
  assert.throws(() => verifyIdentity(identity, identity, randomUUID()), /generation/);
  assert.throws(() => verifyIdentity(identity, null, run_id), /do not match/);
  assert.throws(() => verifyIdentity(identity, { project_id: randomUUID(), run_id }, run_id), /do not match/);
  assert.throws(() => verifyIdentity(identity, { project_id, run_id: null }, run_id), /do not match/);
  assert.doesNotThrow(() => verifyIdentity(identity, identity, run_id));
});

test('all checkouts share the lock and a second local suite cannot steal it', t => {
  const dir = workspace(t);
  assert.equal(testSuiteLockPath(), join(tmpdir(), 'xmas-codex-tests.suite.lock'));
  const release = acquireTestSuiteLock(dir);
  try { assert.throws(() => acquireTestSuiteLock(dir), /suite is locked/); }
  finally { release(); }
  acquireTestSuiteLock(dir)();
});

test('an interrupted suite remains locked until its servers are verified stopped', t => {
  const dir = workspace(t), path = testSuiteLockPath(dir);
  const owner = JSON.stringify({ pid: 2147483647, token: randomUUID() });
  writeFileSync(path, owner);
  try {
    assert.throws(() => acquireTestSuiteLock(dir), /verify its child servers have stopped/);
    assert.equal(readFileSync(path, 'utf8'), owner);
  } finally { unlinkSync(path); }
});
