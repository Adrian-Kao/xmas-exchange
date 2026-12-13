import type { Assignment, TargetClue, WishlistItem } from '../types/game.types';
import { dto, rpc } from './api';
export const assignmentService={
  get:(id:string)=>dto<Assignment>(rpc('get_my_assignment',{p_room_id:id})),
  clue:(id:string)=>dto<TargetClue>(rpc('get_my_target_clue',{p_room_id:id})),
  pool:(id:string)=>dto<{items:WishlistItem[]}>(rpc('get_anonymous_wishlist',{p_room_id:id})),
  viewed:(id:string)=>rpc('mark_assignment_viewed',{p_room_id:id}),
};
