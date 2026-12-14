import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { serverConfig } from '../supabase.ts';
import { testConnection } from './cloud.ts';

type Identity = { project_id: string; run_id: string | null };
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function verifyIdentity(sql: Identity | undefined, api: Identity | null, runId: string | null) {
  if (!sql || !uuid.test(sql.project_id) || sql.run_id !== runId) {
    throw new Error(runId ? 'Wrong test database generation' : 'Test project is not enabled or is already in use');
  }
  if (api?.project_id !== sql.project_id || api.run_id !== runId) {
    throw new Error('API and SQL test databases do not match');
  }
}

// A random, persistent project marker proves the two endpoints agree before
// claiming the run. A second check binds every child process to that exact run.
async function withProject<T>(env: NodeJS.ProcessEnv, runId: string | null,
  work: (sql: pg.Client, api: SupabaseClient, project: string) => Promise<T>) {
  if (env.NODE_ENV !== 'test' || (runId !== null && !uuid.test(runId))) {
    throw new Error('Tests require the isolated harness: npm run test:server / npm run test:ui');
  }
  const { url, key } = serverConfig(env);
  const api = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const sql = new pg.Client(testConnection(env));
  await sql.connect();
  try {
    const { rows } = await sql.query<Identity>('select project_id, run_id from xmas_test.guard');
    const result = await api.rpc('xmas_test_identity');
    verifyIdentity(rows.length === 1 ? rows[0] : undefined, result.error ? null : result.data, runId);
    return await work(sql, api, rows[0].project_id);
  } finally { await sql.end(); }
}

export async function claimTestProject(env: NodeJS.ProcessEnv) {
  return withProject(env, null, async (sql, _api, project) => {
    const id = randomUUID();
    // Atomic across CI workers and machines. A crashed run remains claimed.
    const claim = await sql.query(`update xmas_test.guard set run_id = $1, started_at = now()
      where project_id = $2 and run_id is null
        and not exists (select from public.players) and not exists (select from public.activities)
        and not exists (select from public.backend_imports) and not exists (select from xmas_test.fixtures)
        and not exists (select from storage.objects where bucket_id = 'media')`, [id, project]);
    if (claim.rowCount !== 1) throw new Error('Test project is in use or contains data. Refusing to reset it.');
    return { ...env, XMAS_TEST_RUN_ID: id };
  });
}

export async function assertTestDatabase(env: NodeJS.ProcessEnv = process.env) {
  await withProject(env, env.XMAS_TEST_RUN_ID ?? '', async () => {});
}

export async function openTestConnection() {
  await assertTestDatabase();
  const sql = new pg.Client(testConnection(process.env));
  await sql.connect();
  try {
    await sql.query("select set_config('xmas.run_id', $1, false)", [process.env.XMAS_TEST_RUN_ID]);
    return sql;
  } catch (error) { await sql.end(); throw error; }
}

export async function releaseTestProject(env: NodeJS.ProcessEnv) {
  const run = env.XMAS_TEST_RUN_ID ?? '';
  await withProject(env, run, async (sql, api, project) => {
    await sql.query('begin');
    try {
      const owner = await sql.query('select 1 from xmas_test.guard where project_id = $1 and run_id = $2 for update', [project, run]);
      if (owner.rowCount !== 1) throw new Error('Test owner changed. Refusing cleanup.');
      const { rows } = await sql.query<{ file: string }>(`select m.file from public.media m
        join xmas_test.fixtures f on f.source = 'activities' and f.item = m.activity_id::text
        where f.run_id = $1`, [run]);
      if (rows.length) {
        const result = await api.storage.from('media').remove(rows.map(row => row.file));
        if (result.error) throw new Error('Storage cleanup failed. Test project remains locked.');
      }
      // Only anonymous accounts created during this run and actually bound
      // through its guarded API. Never delete a pre-existing device identity.
      const guests = await sql.query<{ id: string }>(`select u.id from auth.users u
        join xmas_test.fixtures f on f.source = 'room_listeners' and f.item = u.id::text
        join xmas_test.guard g on g.run_id = f.run_id
        where f.run_id = $1 and u.is_anonymous and u.created_at >= g.started_at`, [run]);
      for (const { id } of guests.rows) {
        const { error } = await api.auth.admin.deleteUser(id);
        if (error) throw new Error('Guest cleanup failed. Test project remains locked.');
      }
      await sql.query(`delete from public.activities a using xmas_test.fixtures f
        where f.run_id = $1 and f.source = 'activities' and f.item = a.id::text`, [run]);
      await sql.query(`delete from public.players p using xmas_test.fixtures f
        where f.run_id = $1 and f.source = 'players' and f.item = p.id::text`, [run]);
      await sql.query(`delete from public.backend_imports b using xmas_test.fixtures f
        where f.run_id = $1 and f.source = 'backend_imports' and f.item = b.digest`, [run]);
      await sql.query('delete from xmas_test.fixtures where run_id = $1', [run]);
      await sql.query('update xmas_test.guard set run_id = null, started_at = null where run_id = $1', [run]);
      await sql.query('commit');
    } catch (error) { await sql.query('rollback'); throw error; }
  });
}
