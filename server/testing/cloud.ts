import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { projectOrigin } from '../supabase.ts';

function readEnv(root: string, file: string) {
  const path = join(root, file);
  return existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {};
}

// Parse fields ourselves. A libpq URL can otherwise override host/SSL via its query.
export function testConnection(env: NodeJS.ProcessEnv) {
  const { ref } = projectOrigin(env.SUPABASE_URL);
  const value = env.TEST_DATABASE_URL ?? '';
  let db: URL;
  try { db = new URL(value); } catch { throw new Error('Invalid TEST_DATABASE_URL'); }
  const direct = db.hostname === 'db.' + ref + '.supabase.co' && db.username === 'postgres';
  const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(db.hostname) && db.username === 'postgres.' + ref;
  if (!['postgres:', 'postgresql:'].includes(db.protocol) || !db.password || db.pathname !== '/postgres'
    || /[?#\\]/.test(value) || db.port !== '5432' || !(direct || pooler)) {
    throw new Error('TEST_DATABASE_URL must match the hosted test project (direct or session pooler on 5432, no query).');
  }
  return {
    host: db.hostname, user: db.username, password: decodeURIComponent(db.password), database: 'postgres', port: 5432,
    ssl: { rejectUnauthorized: true, ...(env.TEST_DATABASE_CA_FILE && { ca: readFileSync(env.TEST_DATABASE_CA_FILE, 'utf8') }) },
    connectionTimeoutMillis: 10000,
  };
}

export function testEnvironment(root: string, inherited: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const file = readEnv(root, '.env.test.local');
  const get = (name: string) => inherited[name] ?? file[name];
  const url = get('TEST_SUPABASE_URL');
  const secret = get('TEST_SUPABASE_SECRET_KEY') || get('TEST_SUPABASE_SERVICE_ROLE_KEY');
  const publicKey = get('TEST_SUPABASE_PUBLISHABLE_KEY') || get('TEST_SUPABASE_ANON_KEY');
  const database = get('TEST_DATABASE_URL');
  if (!url || !secret || !publicKey || !database) {
    throw new Error('Integration tests require a separate Supabase test project. See .env.test.example and BACKEND_SETUP.md.');
  }
  const target = projectOrigin(url);
  if (secret === publicKey || secret.startsWith('sb_publishable_') || publicKey.startsWith('sb_secret_')) {
    throw new Error('Use separate test server and public API keys.');
  }

  // Normal environments are consulted only to exclude them, never as defaults.
  const appFiles = ['.env', '.env.local', '.env.development', '.env.development.local', '.env.production', '.env.production.local'];
  for (const app of [inherited, ...appFiles.map(name => readEnv(root, name))]) {
    for (const appUrl of [app.SUPABASE_URL, app.VITE_SUPABASE_URL]) {
      if (appUrl && new URL(appUrl).hostname === new URL(target.url).hostname) throw new Error('Refusing to test against an application project.');
    }
    if ([app.SUPABASE_SECRET_KEY, app.SUPABASE_SERVICE_ROLE_KEY, app.VITE_SUPABASE_PUBLISHABLE_KEY].some(k => k === secret || k === publicKey)
      || app.DATABASE_URL === database) throw new Error('Refusing to reuse application credentials.');
  }

  const clean = Object.fromEntries(Object.entries(inherited).filter(([key]) =>
    !/^(SUPABASE|VITE_|PG|DATABASE_|TEST_DATABASE|TEST_SUPABASE|XMAS_TEST|DATA_DIR|SQLITE_|NODE_TLS_)/i.test(key)));
  const env = { ...clean, NODE_ENV: 'test', SUPABASE_URL: target.url, SUPABASE_SECRET_KEY: secret,
    SUPABASE_ANON_KEY: publicKey, SUPABASE_MEDIA_BUCKET: 'media', TEST_DATABASE_URL: database,
    TEST_DATABASE_CA_FILE: get('TEST_DATABASE_CA_FILE') };
  testConnection(env);
  return env;
}
