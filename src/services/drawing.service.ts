import type { OwnWish, StrokeDocument } from '../types/game.types';
import { dto,json,rpc } from './api';
import { mediaService } from './media.service';
export interface DrawingSave {drawing_id:string;revision:number;wish:OwnWish & {mode:'draw-wishlist'}}
export const drawingService={
  save:(room:string,revision:number,strokes:StrokeDocument,userId:string)=>dto<DrawingSave>(rpc('save_drawing',{p_room_id:room,p_expected_revision:revision,p_strokes:json(strokes)},userId)),
  submit:(room:string,drawing:string,revision:number,png:Blob)=>mediaService.upload(room,'drawing',drawing,revision,png),
};
