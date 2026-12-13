import type { CapsuleKind, CapsuleState, DrawResults, GiftLabel } from '../types/game.types';
import { dto,rpc } from './api';
export const heavenHellService={
  labels:(id:string)=>dto<{gifts:GiftLabel[]}>(rpc('get_my_gift_labels',{p_room_id:id})),
  dispense:(id:string,kind:CapsuleKind)=>dto<CapsuleState>(rpc('dispense_capsule',{p_room_id:id,p_gift_type:kind})),
  open:(id:string,kind:CapsuleKind)=>dto<DrawResults>(rpc('draw_heaven_hell',{p_room_id:id,p_gift_type:kind})),
};
