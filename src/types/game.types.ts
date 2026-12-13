import type { GameModeId } from '../data/gameModes';
export type SubmissionStatus = 'draft'|'submitted'|'locked';
export interface Stroke { tool: 'pen'|'eraser'; color: string; width: number; points: { x: number; y: number }[] }
export interface StrokeDocument { version: 1; strokes: Stroke[] }
export interface Preferences { interests: string[]; preferred_categories: string[]; avoid_items: string[]; note: string|null }
export interface WishlistItem { id: string; product_name: string; product_url: string|null }
export interface DrawingPayload { drawing_id: string; revision: number; canvas_width: 800; canvas_height: 500; background_color: '#ffffff'; strokes: StrokeDocument; image_asset_id: string|null }
interface WishBase { id: string; answer: string|null; status: SubmissionStatus; revision: number }
export type OwnWish = WishBase & (
  | { mode: 'zhuyin'; payload: { symbols: string[]; hint: string|null } }
  | { mode: 'emoji'; payload: { emojis: string[]; hint: string|null } }
  | { mode: 'keyword'; payload: { keywords: [string,string,string] } }
  | { mode: 'secret-santa'; payload: Preferences }
  | { mode: 'anonymous-wishlist'; payload: { items: WishlistItem[] } }
  | { mode: 'draw-wishlist'; payload: DrawingPayload }
);
export type TargetClue =
  | { mode: 'zhuyin'; symbols: string[]; hint: string|null }
  | { mode: 'emoji'; emojis: string[]; hint: string|null }
  | { mode: 'keyword'; keywords: [string,string,string] }
  | ({ mode: 'secret-santa' } & Preferences)
  | { mode: 'anonymous-wishlist' }
  | { mode: 'draw-wishlist'; image_asset_id: string };
export interface Assignment { assignment_id: string; receiver: { id: string; nickname: string } }
export interface DrawResult { result_id: string; gift_number: number; label: string }
export type CapsuleKind = 'heaven' | 'hell';
export interface DrawResults { heaven: DrawResult; hell?: DrawResult; drawn_at: string }
export interface CapsuleState { pending: CapsuleKind | null; results: DrawResults | null }
export interface RevealStageState {
  cursor: number;
  total: number;
  giver: string;
  recipient?: string;
  gifts?: { label: string; recipient: string }[];
  clue?: TargetClue;
}
export interface GiftLabel { gift_id: string; gift_type: 'heaven'|'hell'; gift_number: number; label: string; description: string|null; image_asset_id: string|null }
export interface UploadReservation { upload_id: string; bucket: string; object_key: string; expires_at: string; source_revision: number|null; mime_type: string }
export interface MediaCommit { asset_id: string; resource_id: string; committed: true; wish: OwnWish|null }
export interface HistoryAssignment {
  assignment_id: string;
  giver: { id: string; nickname: string };
  receiver: { id: string; nickname: string };
  clue: TargetClue | null;
}
export interface RoomHistory { room_id:string; name:string; mode:GameModeId; status:string; revealed_at:string|null; summary_only:boolean; assignments?:HistoryAssignment[]; gifts?:{label:string;gift_type:'heaven'|'hell';owner:{id:string;nickname:string};recipient:{id:string;nickname:string};image_asset_id:string|null}[]; events?:{type:string;at:string}[] }
