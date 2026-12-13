import { openSync, writeFileSync, closeSync, unlinkSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

// The Docker project/ports are host-wide, so a checkout-local lock is insufficient.
export function testSuiteLockPath(directory = tmpdir()) {
  return join(directory, 'xmas-codex-tests.suite.lock');
}

export function acquireTestSuiteLock(directory = tmpdir()) {
  const path = testSuiteLockPath(directory), token = randomUUID();
  let descriptor: number;
  try { descriptor = openSync(path, 'wx'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(`Supabase test stack is locked: ${path}. If a previous runner crashed, verify its child servers have stopped before removing the stale lock.`, { cause: error });
    }
    throw error;
  }
  const owner = JSON.stringify({ pid: process.pid, token });
  writeFileSync(descriptor, owner);
  let released = false;
  return () => {
    if (released) return;
    released = true; closeSync(descriptor);
    if (readFileSync(path, 'utf8') !== owner) throw new Error('Test lock owner changed; refusing to remove it');
    unlinkSync(path);
  };
}
