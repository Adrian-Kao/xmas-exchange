import { randomUUID } from 'node:crypto';
import { createBackendClient, serverConfig } from '../server/supabase.ts';

// No user data in the response or logs. Both RPCs below are read-only.
const api = createBackendClient();
const { url, key } = serverConfig();
const bucket = process.env.SUPABASE_MEDIA_BUCKET || 'media';
const id = randomUUID();
const columns = {
  players: 'id,token_hash', activities: 'id,lock_version', memberships: 'activity_id,player_id',
  strokes: 'drawing_id', media: 'id,status,expires_at', request_keys: 'request_id', backend_imports: 'digest',
};
const checks = [
  ...Object.entries(columns).map(([table, projection]) => [table, api.from(table).select(projection).limit(0)]),
  ['backend_read_activity', api.rpc('backend_read_activity', { p_id: id, p_include_strokes: false })],
  ['backend_list_rooms', api.rpc('backend_list_rooms', { p_player_id: id, p_limit: 1 })],
  ['private Storage bucket', api.storage.getBucket(bucket), data => data?.public === false],
];

await Promise.all(checks.map(async ([label, request, validate]) => {
  const { data, error, status } = await request;
  if (error || (validate && !validate(data))) {
    const code = error ? error.code || error.statusCode || status || 'connection failed' : 'bucket must be private';
    console.error(`Failed: ${label} (${code})`);
    process.exitCode = 1;
  }
}));
if (process.exitCode) console.error('Check the network, project URL, server key and applied migrations. See BACKEND_SETUP.md.');
else console.log('Supabase base schema OK. Verified 7 tables, 2 read-only RPCs and private Storage.');

const missing = [];
const publicKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const matches = process.env.VITE_SUPABASE_URL?.replace(/\/$/, '') === url && publicKey?.startsWith('sb_publishable_');
if (!matches) missing.push('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY for the same hosted project.');
const listeners = await api.from('room_listeners').select('activity_id,auth_id,expires_at').limit(0);
if (listeners.error) missing.push('Check the private_room_signals migration (room_listeners).');
try {
  // Inspect the API schema. Never call the write RPC as a probe.
  const schema = await fetch(url + '/rest/v1/', { headers: { apikey: key, accept: 'application/openapi+json' }, redirect: 'error' });
  if (!schema.ok || !(await schema.json()).paths?.['/rpc/backend_take_slot']) {
    missing.push('Verify backend_take_slot in the Data API. The RPC is missing or OpenAPI is disabled.');
  }
  const settings = await fetch(url + '/auth/v1/settings', { headers: { apikey: matches ? publicKey : key }, redirect: 'error' });
  if (!settings.ok || !(await settings.json()).external?.anonymous_users) missing.push('Check the public key and enable Anonymous Sign-Ins.');
} catch { missing.push('Could not read the hosted API schema or Auth settings.'); }
for (const message of missing) console.error(message);
if (missing.length) process.exitCode = 1;
if (!process.exitCode) console.log('Cloud configuration verified. No data written. Test private Broadcast separately with test:server.');
