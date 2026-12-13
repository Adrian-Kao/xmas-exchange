import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isActiveStatus, type Tx } from './game/logic.ts';
import { fail, type Activity, type Player, type StrokeDocument } from './game/types.ts';
import type { Database, Json } from './database.types.ts';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const EMPTY_STROKES: StrokeDocument = { version: 1, strokes: [] };
const MEDIA_BUCKET = process.env.SUPABASE_MEDIA_BUCKET || 'media';

export interface MediaRecord { id: string; activity_id: string; member_id: string; purpose: 'drawing' | 'wishlist-image' | 'gift-image'; resource_id: string; mime: string; file: string; created_at: string; status?: 'pending' | 'committed' | 'abandoned'; expires_at?: string | null }
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
type RoomPage = { rooms: (Pick<Activity, 'id' | 'name' | 'game_mode' | 'status' | 'created_at' | 'revealed_at'> & { role: 'host' | 'member'; nickname: string })[]; next_cursor: string | null };

export class Store {
  readonly supabase: SupabaseClient<Database>;
  private listeners = new Map<string, Set<() => void>>();
  private queues = new Map<string, Promise<void>>();
  private observed = new Map<string, number>();
  private poller: ReturnType<typeof setInterval>;
  private polling = false;

  constructor() {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
    if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
    this.supabase = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    this.poller = setInterval(() => { void this.pollChanges(); }, 750);
    this.poller.unref();
  }

  async close() { clearInterval(this.poller); this.listeners.clear(); }
  private async pollChanges() {
    if (this.polling || !this.listeners.size) return;
    this.polling = true;
    try {
      const { data, error } = await this.supabase.from('activities').select('id, lock_version').in('id', [...this.listeners.keys()]);
      if (error) throw error;
      for (const row of data ?? []) {
        if (this.observed.get(row.id) !== row.lock_version) {
          this.observed.set(row.id, row.lock_version); this.emit(row.id);
        }
      }
    } catch { console.error('[store] version polling failed; will retry'); }
    finally { this.polling = false; }
  }
  async createPlayer(displayName: string): Promise<{ player: Player; token: string }> {
    const player = { id: randomUUID(), display_name: displayName };
    const token = randomBytes(32).toString('base64url');
    const { error } = await this.supabase.from('players').insert({ id: player.id, token_hash: hashToken(token), display_name: displayName, created_at: new Date().toISOString() });
    if (error) throw error;
    return { player, token };
  }
  async playerByToken(token: unknown): Promise<Player | null> {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const { data, error } = await this.supabase.from('players').select('id, display_name').eq('token_hash', hashToken(token)).maybeSingle();
    if (error) throw error;
    return data ? { id: data.id, display_name: data.display_name } : null;
  }
  private async load(id: string): Promise<Activity | null> {
    const { data, error } = await this.supabase.from('activities').select('data').eq('id', id).maybeSingle();
    if (error) throw error; if (!data) return null;
    return data.data as unknown as Activity;
  }
  async hasActivity(id: string) { return (await this.load(id)) !== null; }
  async activityIdByCode(code: string): Promise<string | null> {
    const { data, error } = await this.supabase.from('activities').select('id').eq('join_code', code).maybeSingle();
    if (error) throw error; return data?.id ?? null;
  }
  async newJoinCode(): Promise<string> {
    for (let attempt = 0; attempt < 20; attempt++) { let code = ''; for (let i = 0; i < 8; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]; if (!(await this.activityIdByCode(code))) return code; }
    return fail('INTERNAL_ERROR');
  }
  async insertActivity(a: Activity, playerId: string, requestId: string, fingerprint: string): Promise<string> {
    const { data, error } = await this.supabase.rpc('backend_create_activity', { p_data: a as unknown as Json, p_player_id: playerId, p_request_id: requestId, p_fingerprint: fingerprint });
    if (error?.message === 'REQUEST_MISMATCH') fail('VALIDATION_FAILED');
    if (error) throw error;
    return data as string;
  }
  async requestKey(playerId: string, requestId: string) { const { data, error } = await this.supabase.from('request_keys').select('fingerprint, activity_id').eq('player_id', playerId).eq('request_id', requestId).maybeSingle(); if (error) throw error; return data ?? undefined; }
  async transact<T>(activityId: string, player: Player, write: boolean, fn: (tx: Tx) => T, options: { strokes?: boolean; mediaId?: string } = {}): Promise<T> {
    // Serialize local writers; PostgreSQL CAS protects against other Node processes.
    const previous = this.queues.get(activityId) ?? Promise.resolve();
    let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    const queued = previous.then(() => gate);
    if (write) { this.queues.set(activityId, queued); await previous; }
    try {
      for (let attempt = 0; attempt < 16; attempt++) {
        const { data, error } = await this.supabase.rpc('backend_read_activity', { p_id: activityId, p_include_strokes: options.strokes ?? false });
        if (error) throw error;
        if (!data) fail('ROOM_NOT_FOUND_OR_FORBIDDEN');
        const snapshot = data as unknown as { activity: Activity; lock_version: number; strokes: Record<string, StrokeDocument> };
        const a = snapshot.activity, pending: Record<string, StrokeDocument> = {};
        const tx: Tx = { player, a, now: new Date().toISOString(),
          getStrokes: id => pending[id] ?? snapshot.strokes[id] ?? EMPTY_STROKES,
          setStrokes: (id, doc) => { pending[id] = doc; } };
        // Callback must remain synchronous and side-effect free: a CAS retry re-evaluates all rules.
        const result = fn(tx);
        if (!write) return result;
        const committed = await this.supabase.rpc('backend_commit_activity', { p_id: activityId,
          p_expected_version: snapshot.lock_version, p_data: a as unknown as Json, p_strokes: pending as unknown as Json,
          ...(options.mediaId ? { p_media_id: options.mediaId } : {}) });
        if (committed.error) throw committed.error;
        if (committed.data) { this.emit(activityId); return result; }
        await new Promise(resolve => setTimeout(resolve, 5 + randomInt(20)));
      }
      return fail('REVISION_CONFLICT');
    } finally {
      release();
      if (write && this.queues.get(activityId) === queued) this.queues.delete(activityId);
    }
  }
  async listRooms(playerId: string, filter: 'all' | 'active' | 'history', cursor: string | null, limit: number) {
    const { data, error } = await this.supabase.rpc('backend_list_rooms', { p_player_id: playerId,
      p_filter: filter, p_limit: limit, ...(cursor ? { p_cursor: cursor } : {}) });
    if (error) throw error;
    return data as unknown as RoomPage;
  }
  // Only fetch rosters for the authenticated player's page. A person may have
  // left between the two reads, so re-check membership before showing names.
  async forest(playerId: string, cursor: string | null, limit: number) {
    const page = await this.listRooms(playerId, 'active', cursor, limit);
    if (!page.rooms.length) return page;
    const { data, error } = await this.supabase.from('activities')
      .select('id, members:data->members, status:data->>status, name:data->>name')
      .in('id', page.rooms.map(r => r.id));
    if (error) throw error;
    const rows = new Map(data.map(row => [row.id, row]));
    const rooms = page.rooms.flatMap(room => {
      const row = rows.get(room.id);
      if (!row || !row.status || !isActiveStatus(row.status) || !Array.isArray(row.members)) return [];
      const members = (row.members as unknown as Activity['members']).filter(m => m.status === 'active');
      if (!members.some(m => m.player_id === playerId)) return [];
      return [{ ...room, name: row.name ?? room.name, status: row.status, ornaments: members.map(m => m.nickname) }];
    });
    return { rooms, next_cursor: page.next_cursor };
  }

  async addMedia(record: MediaRecord) { const { error } = await this.supabase.from('media').insert(record); if (error) throw error; }
  async abandonMedia(id: string, expiredOnly = false) {
    const { data: path, error } = await this.supabase.rpc('backend_abandon_media', { p_id: id, p_expired_only: expiredOnly });
    if (error) throw error;
    if (!path) return false;
    await this.deleteMedia(path as string);
    const result = await this.supabase.from('media').delete().eq('id', id).eq('status', 'abandoned');
    if (result.error) throw result.error;
    return true;
  }
  async media(id: string): Promise<MediaRecord | null> { const { data, error } = await this.supabase.from('media').select('*').eq('id', id).eq('status', 'committed').maybeSingle(); if (error) throw error; return data as MediaRecord | null; }
  async recentUploads(playerId: string, sinceIso: string): Promise<number> { const { data: rows, error } = await this.supabase.from('media').select('activity_id, member_id').gt('created_at', sinceIso); if (error) throw error; let count = 0; for (const row of rows ?? []) { const a = await this.load(row.activity_id); if (a?.members.some(m => m.id === row.member_id && m.player_id === playerId)) count++; } return count; }
  async uploadMedia(path: string, bytes: Uint8Array, contentType: string) { const { error } = await this.supabase.storage.from(MEDIA_BUCKET).upload(path, bytes, { contentType, upsert: false }); if (error) throw error; }
  async downloadMedia(path: string) { const { data, error } = await this.supabase.storage.from(MEDIA_BUCKET).download(path); if (error) throw error; return new Uint8Array(await data.arrayBuffer()); }
  async deleteMedia(path: string) { const { error } = await this.supabase.storage.from(MEDIA_BUCKET).remove([path]); if (error) throw error; }
  onChange(activityId: string, listener: () => void) { let set = this.listeners.get(activityId); if (!set) this.listeners.set(activityId, set = new Set()); set.add(listener); return () => { set!.delete(listener); if (!set!.size) { this.listeners.delete(activityId); this.observed.delete(activityId); } }; }
  private emit(activityId: string) { for (const listener of this.listeners.get(activityId) ?? []) { try { listener(); } catch (error) { console.error(error); } } }
}
