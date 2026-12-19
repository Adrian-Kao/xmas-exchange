// 活動（房間）在伺服器上的完整資料。整份以 JSONB 存在 PostgreSQL，筆畫另存一張表。
// 欄位名稱刻意沿用前端 DTO 的 snake_case，讓回傳給瀏覽器的資料可以直接組出來。

export type GameMode = 'heaven-hell' | 'zhuyin' | 'emoji' | 'keyword' | 'secret-santa' | 'anonymous-wishlist' | 'draw-wishlist';
export type RoomStatus = 'waiting' | 'collecting' | 'drawing' | 'assigned' | 'preparing' | 'revealing' | 'completed' | 'archived' | 'cancelled';
export type SubmissionStatus = 'draft' | 'submitted' | 'locked';
export type GiftType = 'heaven' | 'hell';

export const GAME_MODES: GameMode[] = ['heaven-hell', 'zhuyin', 'emoji', 'keyword', 'secret-santa', 'anonymous-wishlist', 'draw-wishlist'];

export interface Progress {
  wish_submitted_at: string | null;
  assignment_viewed_at: string | null;
  guess_submitted_at: string | null;
  gift_ready_at: string | null;
  exchanged_at: string | null;
  reveal_viewed_at: string | null;
}

export interface MemberRecord {
  id: string;
  player_id: string;
  nickname: string;
  role: 'host' | 'member';
  status: 'active' | 'left' | 'removed';
  is_ready: boolean;
  joined_at: string;
  progress: Progress;
}

export interface WishlistItemRecord {
  id: string;
  product_name: string;
  product_url: string | null;
  // Kept private for rooms with existing uploads.
  image_asset_id?: string | null;
}

export interface DrawingRecord {
  drawing_id: string;
  revision: number;
  canvas_width: 800;
  canvas_height: 500;
  background_color: '#ffffff';
  image_asset_id: string | null;
  submitted_at: string | null;
}

export interface Preferences { interests: string[]; preferred_categories: string[]; avoid_items: string[]; note: string | null }

export type WishPayload =
  | { symbols: string[]; hint: string | null }
  | { emojis: string[]; hint: string | null }
  | { keywords: [string, string, string] }
  | Preferences
  | { items: WishlistItemRecord[] }
  | DrawingRecord;

export interface WishRecord {
  id: string;
  member_id: string;
  answer: string | null;
  status: SubmissionStatus;
  revision: number;
  submitted_at: string | null;
  payload: Record<string, unknown>;
}

export interface AssignmentRecord { id: string; giver_id: string; receiver_id: string }

export interface GuessRecord {
  assignment_id: string;
  guess_text: string | null;
  wishlist_item_id: string | null;
  status: SubmissionStatus;
  revision: number;
  is_correct: boolean | null;
  submitted_at: string | null;
}

export interface SenderGuessRecord { receiver_id: string; guessed_giver_id: string; is_correct: boolean | null }

export interface GiftRecord { id: string; owner_id: string; gift_type: GiftType; gift_number: number; description: string | null; image_asset_id: string | null }

export interface DrawResultRecord { id: string; member_id: string; gift_id: string; gift_type: GiftType; dispensed_at?: string | null; drawn_at: string | null }

export interface EventRecord { type: string; at: string; actor: string | null }

export interface Settings {
  exclude_own_gifts?: boolean;
  heaven_budget_max?: number;
  hell_budget_max?: number;
  max_items_per_member?: number;
  allow_sender_guess?: boolean;
  max_emojis?: number;
  allow_hint?: boolean;
  require_preferences?: boolean;
}

export interface Activity {
  id: string;
  join_code: string;
  host_player_id: string;
  name: string;
  game_mode: GameMode;
  status: RoomStatus;
  /** null＝不限人數（仍受 ROOM_HARD_CAP 保護）；舊房間保留原本的上限。 */
  max_players: number | null;
  budget_min: number | null;
  budget_max: number | null;
  currency: string;
  settings: Settings;
  join_deadline: string | null;
  wish_deadline: string | null;
  exchange_at: string | null;
  locked_at: string | null;
  assigned_at: string | null;
  revealed_at: string | null;
  completed_at: string | null;
  archived_at: string | null;
  revision: number;
  created_at: string;
  members: MemberRecord[];
  wishes: WishRecord[];
  assignments: AssignmentRecord[];
  guesses: GuessRecord[];
  sender_guesses: SenderGuessRecord[];
  gifts: GiftRecord[];
  draws: DrawResultRecord[];
  giver_cursor?: number;
  events: EventRecord[];
}

export interface Stroke { tool: 'pen' | 'eraser'; color: string; width: number; points: { x: number; y: number }[] }
export interface StrokeDocument { version: 1; strokes: Stroke[] }

export interface Player { id: string; display_name: string }

export class GameError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
    this.name = 'GameError';
  }
}

export function fail(code: string): never {
  throw new GameError(code);
}
