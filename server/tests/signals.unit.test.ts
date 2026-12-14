import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { setImmediate as tick } from 'node:timers/promises';
import type { SupabaseClient } from '@supabase/supabase-js';
import { watchSignals } from '../../shared/roomSignals.ts';

function fakeRealtime() {
  let broadcast: (message: unknown) => void = () => {};
  let notify: (status: string) => void = () => {};
  const calls: string[] = [];
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'device-token' } } }),
    },
    channel(topic: string, opts: { config: { private: boolean } }) {
      assert.deepEqual(opts, { config: { private: true } });
      calls.push(topic);
      return {
        on(type: string, filter: { event: string }, listener: typeof broadcast) {
          assert.equal(type, 'broadcast'); assert.equal(filter.event, 'changed');
          broadcast = listener;
          return this;
        },
        subscribe(listener: typeof notify) { notify = listener; },
      };
    },
    removeChannel() { calls.push('removed'); },
  };
  return { client: client as unknown as SupabaseClient, calls,
    emit: (message: unknown) => broadcast(message), status: (status: string) => notify(status) };
}

test('private broadcasts trigger a fresh read, never deliver the payload, and rejoin refreshes again', async () => {
  const rt = fakeRealtime();
  const reads: unknown[][] = [], live: boolean[] = [];
  const stop = watchSignals(rt.client, 'room-id', {
    async authorize(token) { assert.equal(token, 'device-token'); rt.calls.push('verified'); },
    status(value) { live.push(value); },
    changed(...args) { reads.push(args); },
  });
  try {
    await tick();
    assert.deepEqual(rt.calls, ['verified', 'xmas:room-id']);
    rt.status('SUBSCRIBED');
    rt.emit({ payload: { private_answer: 'must not be used' } });
    rt.status('CHANNEL_ERROR');
    rt.status('SUBSCRIBED');
    assert.deepEqual(live, [true, false, true]);
    assert.deepEqual(reads, [[], [], []]);
  } finally { stop(); }
  rt.status('SUBSCRIBED');
  rt.emit({});
  assert.equal(reads.length, 3);
  assert.equal(rt.calls.at(-1), 'removed');
});

test('denied permission never falls back to a public channel', async () => {
  const rt = fakeRealtime();
  const live: boolean[] = [];
  const stop = watchSignals(rt.client, 'room-id', {
    async authorize() { throw new Error('forbidden'); },
    changed() { assert.fail('unexpected update'); },
    status(value) { live.push(value); },
  });
  try {
    await tick();
    assert.deepEqual(live, [false]);
    assert.deepEqual(rt.calls, []);
  } finally { stop(); }
});

test('leaving during asynchronous authorization cancels the pending connection', async () => {
  const rt = fakeRealtime();
  const pending = Promise.withResolvers<void>();
  const stop = watchSignals(rt.client, 'room-id', {
    authorize: () => pending.promise,
    changed() { assert.fail('unexpected update'); },
    status() { assert.fail('unexpected connection'); },
  });
  await tick();
  stop(); pending.resolve(); await tick();
  assert.deepEqual(rt.calls, []);
});
