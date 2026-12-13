import pg from 'pg';
import { createClient } from '@supabase/supabase-js';

export async function assertTestDatabase() {
  const target = new URL(process.env.SUPABASE_URL || 'http://invalid');
  const connection = new URL(process.env.TEST_DATABASE_URL || 'http://invalid');
  if (process.env.NODE_ENV !== 'test' || !process.env.XMAS_TEST_RUN_ID
    || target.protocol !== 'http:' || target.pathname !== '/' || target.search || target.hash || target.username || target.password
    || !['localhost', '127.0.0.1'].includes(target.hostname) || target.port !== '56321'
    || !['postgres:', 'postgresql:'].includes(connection.protocol) || connection.pathname !== '/postgres' || connection.search || connection.hash
    || !['localhost', '127.0.0.1'].includes(connection.hostname) || connection.port !== '56322') {
    throw new Error('Tests require the isolated harness: npm run test:server / npm run test:ui');
  }
  const client = new pg.Client({ connectionString: connection.toString() });
  await client.connect();
  try {
    const { rows } = await client.query('select run_id from xmas_test.guard');
    if (rows.length !== 1 || rows[0].run_id !== process.env.XMAS_TEST_RUN_ID) throw new Error('Wrong test database generation');
  } finally { await client.end(); }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('Tests require a harness-provided API key');
  const api = createClient(target.origin, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await api.rpc('xmas_test_run_id');
  if (error || data !== process.env.XMAS_TEST_RUN_ID) throw new Error('API and SQL test databases do not match');
}
