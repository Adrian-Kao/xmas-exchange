import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { testSuiteLockPath } from '../testing/suiteLock.ts';
import { assertTestDatabase } from '../testing/cloudRun.ts';

test('the harness rejects a stale cloud test run before any fixture writes', async () => {
  await assert.rejects(assertTestDatabase({ ...process.env, XMAS_TEST_RUN_ID: randomUUID() }), /Wrong test database generation/);
});

test('a mismatched API marker cannot authorize the SQL project', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ project_id: randomUUID(), run_id: process.env.XMAS_TEST_RUN_ID }));
  await assert.rejects(assertTestDatabase(), /API and SQL test databases do not match/);
});

test('invalid suite arguments are rejected before touching the cloud project or its active lock', () => {
  const owner = readFileSync(testSuiteLockPath(), 'utf8');
  const result = spawnSync(process.execPath, ['scripts/test-supabase.mjs', 'invalid-suite'], { env: process.env, encoding: 'utf8', timeout: 10000 });
  assert.notEqual(result.status, 0); assert.match(result.stderr, /Expected server or ui/);
  assert.equal(readFileSync(testSuiteLockPath(), 'utf8'), owner);
});
