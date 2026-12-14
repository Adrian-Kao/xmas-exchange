import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types.ts';

// Keep credentials on the server and restrict all callers to a hosted project origin.
export function projectOrigin(value?: string) {
  const match = /^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/i.exec(value?.trim() ?? '');
  if (!match) throw new Error('Set SUPABASE_URL to the hosted project URL (https://<project-ref>.supabase.co).');
  return { url: match[0].toLowerCase().replace(/\/$/, ''), ref: match[1].toLowerCase() };
}

export function serverConfig(env: NodeJS.ProcessEnv = process.env) {
  const target = projectOrigin(env.SUPABASE_URL);
  const key = env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!key || key.startsWith('sb_publishable_')) {
    throw new Error('Set a server-only SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY.');
  }
  return { ...target, key };
}

export function createBackendClient() {
  const { url, key } = serverConfig();
  const runId = process.env.NODE_ENV === 'test' ? process.env.XMAS_TEST_RUN_ID : undefined;
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(runId && { global: { headers: { 'x-xmas-test-run': runId } } }),
  });
}
