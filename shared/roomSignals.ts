import type { SupabaseClient } from '@supabase/supabase-js';

export interface RoomSignals {
  authorize(token: string): Promise<void>;
  changed(): void;
  status(subscribed: boolean): void;
}

/** The only Realtime payload we accept is a request to read the authenticated API again. */
export function watchSignals(client: SupabaseClient, roomId: string, callbacks: RoomSignals) {
  let closed = false;
  let channel: ReturnType<SupabaseClient['channel']> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const schedule = (ms: number) => {
    clearTimeout(retry);
    if (!closed) retry = setTimeout(() => void connect(), ms);
  };
  async function connect() {
    try {
      const { data } = await client.auth.getSession();
      if (closed) return;
      const session = data.session ?? (await client.auth.signInAnonymously()).data.session;
      if (!session) throw new Error('No realtime session');
      if (closed) return;
      await callbacks.authorize(session.access_token);
      if (closed) return;
      if (channel) {
        const previous = channel;
        channel = undefined;
        await client.removeChannel(previous);
        if (closed) return;
      }
      const current = client.channel('xmas:' + roomId, { config: { private: true } });
      channel = current;
      current.on('broadcast', { event: 'changed' }, () => {
        if (!closed && channel === current) callbacks.changed();
      }).subscribe(status => {
        if (closed || channel !== current) return;
        const ready = status === 'SUBSCRIBED';
        callbacks.status(ready);
        // Reload after joining, including automatic rejoins, to cover missed events.
        if (ready) callbacks.changed();
        schedule(ready ? 60 * 60_000 : 20_000);
      });
    } catch {
      if (closed) return;
      callbacks.status(false);
      schedule(60_000);
    }
  }
  void connect();
  return () => {
    closed = true;
    clearTimeout(retry);
    if (channel) void client.removeChannel(channel);
  };
}
