import type { GameModeId } from '../data/gameModes';
import type { CapsuleState, RevealStageState } from './game.types';
export type RoomStatus = 'waiting'|'collecting'|'drawing'|'assigned'|'preparing'|'revealing'|'completed'|'archived'|'cancelled';
export interface Member { id: string; nickname: string; role: 'host'|'member'; is_ready: boolean }
export interface Progress { wish_submitted_at: string|null; assignment_viewed_at: string|null; guess_submitted_at: string|null; gift_ready_at: string|null; exchanged_at: string|null; reveal_viewed_at: string|null }
export interface Room {
  id: string; name: string; game_mode: GameModeId; status: RoomStatus; max_players: number|null;
  budget_min: number|null; budget_max: number|null; currency: string;
  settings: { exclude_own_gifts?: boolean; max_items_per_member?: number; allow_sender_guess?: boolean; max_emojis?: number; allow_hint?: boolean; require_preferences?: boolean; heaven_budget_max?: number; hell_budget_max?: number };
  join_code: string|null; revision: number; join_deadline: string|null; wish_deadline: string|null; exchange_at: string|null;
  locked_at: string|null; assigned_at: string|null; revealed_at: string|null; completed_at: string|null; archived_at: string|null; created_at: string;
}
export interface RoomState {
  room: Room; my_member: Member; members: Member[]; my_progress: Progress;
  my_capsules: CapsuleState | null; reveal_stage: RevealStageState | null;
  progress: { member_count: number; submitted_count: number; drawn_count: number; gift_ready_count: number; exchanged_count: number };
  permissions: { can_submit_wish: boolean; can_draw: boolean; can_reveal: boolean; can_manage: boolean };
}
export interface RoomSummary { id: string; name: string; game_mode: GameModeId; status: RoomStatus; role: 'host'|'member'; nickname: string; created_at: string; revealed_at: string|null }
export interface ProjectorState {
  room: Pick<Room,'id'|'name'|'status'|'revision'|'game_mode'|'revealed_at'>;
  reveal_stage: RevealStageState | null;
}
export interface ForestRoom extends RoomSummary { ornaments: string[] }
export interface RoomList { rooms: RoomSummary[]; next_cursor: string|null }
export interface RoomEntry { room_id: string; join_code?: string; my_member_id: string }
export const phaseNames: Record<RoomStatus,string> = { waiting:'等待加入',collecting:'收集線索',drawing:'搖出扭蛋',assigned:'任務信已送達',preparing:'任務信已送達',revealing:'開箱中',completed:'已揭曉',archived:'已封存',cancelled:'已取消' };
