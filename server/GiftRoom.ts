// Colyseus 房間：一個交換禮物活動對應一個房間。
// - 只有活動中的成員能連進來（onAuth 檢查身分 token 與成員資格）。
// - 房間內所有操作走 room.request('rpc')，在伺服器上依序執行，不會互相打架。
// - 活動有變動時，主動推送每個人「自己能看的」房間狀態（秘密資料不會廣播給別人）。
import { Room, ServerError, type AuthContext, type Client } from '@colyseus/core';
import * as game from './game/logic.ts';
import type { Player } from './game/types.ts';
import { callRpc } from './rpc.ts';
import type { Store } from './store.ts';

type GiftClient = Client & { auth: { player: Player; projector: boolean } };

export class GiftRoom extends Room {
  static store: Store;
  activityId = '';
  private unsubscribe: (() => void) | null = null;
  private sends = new WeakMap<GiftClient, number>();

  async onCreate(options: { activityId?: unknown }) {
    if (typeof options.activityId !== 'string') throw new ServerError(400, 'VALIDATION_FAILED');
    if (!await GiftRoom.store.hasActivity(options.activityId)) throw new ServerError(403, 'ROOM_NOT_FOUND_OR_FORBIDDEN');
    this.activityId = options.activityId;
    this.autoDispose = true;
    this.unsubscribe = GiftRoom.store.onChange(this.activityId, () => this.pushState());
    this.onMessage('rpc', async (client: GiftClient, message: { name?: unknown; args?: unknown }) => {
      if (client.auth.projector && message?.name !== 'get_stage_view') return { error:{code:'ROOM_NOT_FOUND_OR_FORBIDDEN'} };
      return callRpc(GiftRoom.store, client.auth.player, message?.name, message?.args, this.activityId);
    });
  }

  async onAuth(_client: Client, options: unknown, context: AuthContext) {
    const player = await GiftRoom.store.playerByToken(context.token);
    if (!player) throw new ServerError(401, 'AUTH_EXPIRED');
    try {
      await GiftRoom.store.transact(this.activityId, player, false, tx => game.member(tx));
    } catch {
      throw new ServerError(403, 'ROOM_NOT_FOUND_OR_FORBIDDEN');
    }
    return { player, projector:game.isObject(options) && options.view === 'stage' };
  }

  async onJoin(client: GiftClient) {
    await this.sendState(client);
  }

  async onDrop(client: GiftClient) {
    // 手機切到背景或網路不穩時，保留 30 秒讓同一個連線自動接回。
    try { await this.allowReconnection(client, 30); }
    catch { /* Reconnection expired or the room was disposed; no persistent state is lost. */ }
  }

  async onReconnect(client: GiftClient) {
    await this.sendState(client);
  }

  onDispose() {
    this.unsubscribe?.();
  }

  private async sendState(client: GiftClient) {
    const generation = (this.sends.get(client) ?? 0) + 1;
    this.sends.set(client, generation);
    const result = await callRpc(GiftRoom.store, client.auth.player, client.auth.projector?'get_stage_view':'get_room_state', { p_room_id: this.activityId });
    if (this.sends.get(client) !== generation) return;
    client.send('state', result);
    // 被移出或離開活動後，不再保留連線。
    if (result.error?.code === 'ROOM_NOT_FOUND_OR_FORBIDDEN') client.leave();
  }

  private pushState() {
    for (const client of this.clients) void this.sendState(client as GiftClient);
  }
}
