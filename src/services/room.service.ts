import type { ForestRoom, RoomEntry, RoomList, RoomState, ProjectorState } from '../types/room.types';
import { dto, rpc, type Json } from './api';
export interface CreateRoomInput { p_name:string; p_mode:string; p_max_players?:number; p_request_id:string; p_nickname?:string; p_budget_min?:number; p_budget_max?:number; p_currency?:string; p_settings?:Json; p_join_deadline?:string; p_wish_deadline?:string; p_exchange_at?:string }
export const roomService = {
  create:(input:CreateRoomInput)=>dto<RoomEntry>(rpc('create_room',{...input})),
  join:(code:string,nickname:string)=>dto<RoomEntry>(rpc('join_room',{p_join_code:code.trim().toUpperCase(),p_nickname:nickname})),
  get:(id:string)=>dto<RoomState>(rpc('get_room_state',{p_room_id:id})),
  projector:(id:string)=>dto<ProjectorState>(rpc('get_stage_view',{p_room_id:id})),
  list:(filter:'active'|'history'|'all'='all',cursor?:string)=>dto<RoomList>(rpc('get_my_rooms',{p_filter:filter,p_limit:20,...(cursor?{p_cursor:cursor}:{})})),
  forest:(cursor?:string)=>dto<{rooms:ForestRoom[];next_cursor:string|null}>(rpc('get_my_rooms',{
    p_filter:'active', p_limit:50, p_ornaments:true, ...(cursor?{p_cursor:cursor}:{}),
  })),
  leave:(id:string)=>rpc('leave_room',{p_room_id:id}),
  remove:(id:string,member:string)=>rpc('remove_member',{p_room_id:id,p_member_id:member}),
  lock:(id:string,confirm:boolean)=>rpc('lock_room',{p_room_id:id,p_confirm_under_capacity:confirm}),
  generate:(id:string)=>rpc('generate_assignments',{p_room_id:id}),
  cancel:(id:string)=>rpc('cancel_room',{p_room_id:id,p_confirm:true}),
  archive:(id:string)=>rpc('archive_room',{p_room_id:id}),
  extend:(id:string,deadline:string)=>rpc('extend_wish_deadline',{p_room_id:id,p_new_deadline:deadline}),
  update:(input:{p_room_id:string;p_expected_revision:number;p_patch:Json})=>rpc('update_room_settings',input),
};
