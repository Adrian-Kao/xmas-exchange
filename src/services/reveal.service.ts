import type { RoomHistory } from '../types/game.types';
import { dto, rpc } from './api';

export const revealService = {
  begin: (id: string) => rpc('begin_exchange', { p_room_id: id }),
  reschedule: (id: string, revision: number, date: string) =>
    rpc('reschedule_exchange', { p_room_id: id, p_expected_revision: revision, p_exchange_at: date }),
  advance: (id: string, cursor: number) => rpc('advance_reveal', { p_room_id: id, p_expected_cursor: cursor }),
  history: (id: string) => dto<RoomHistory>(rpc('get_room_history', { p_room_id: id })),
  viewed: (id: string) => rpc('mark_reveal_viewed', { p_room_id: id }),
};
