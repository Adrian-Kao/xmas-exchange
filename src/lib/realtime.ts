import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { watchSignals } from '../../shared/roomSignals';
import { getIdentity, httpJson } from './server';

let client: SupabaseClient | undefined;

export function listen(roomId: string, changed: () => void, status: (live: boolean) => void) {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return () => {};
  client ??= createClient(url, key, {
    auth: { detectSessionInUrl: false, storageKey: 'giftexchange:signal:' + new URL(url).hostname },
  });
  const identity = getIdentity();
  return watchSignals(client, roomId, {
    changed, status,
    async authorize(token) {
      if (!identity || getIdentity()?.token !== identity.token) throw new Error('AUTH_EXPIRED');
      await httpJson('/api/rooms/' + encodeURIComponent(roomId) + '/listen', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ access_token: token }), signal: AbortSignal.timeout(15000),
      });
    },
  });
}
