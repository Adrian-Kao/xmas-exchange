// Public migration types, including private room notification grants. Excludes test-only RPCs.
export type Json = string | number | boolean | null | {
    [key: string]: Json | undefined;
} | Json[];
export type Database = {
    "public": {
        Tables: {
            "room_listeners": {
                Row: { activity_id: string; player_id: string; auth_id: string; expires_at: string };
                Insert: { activity_id: string; player_id: string; auth_id: string; expires_at?: string };
                Update: { activity_id?: string; player_id?: string; auth_id?: string; expires_at?: string };
                Relationships: [{
                    foreignKeyName: "room_listeners_activity_id_player_id_fkey";
                    columns: ["activity_id", "player_id"];
                    isOneToOne: false;
                    referencedRelation: "memberships";
                    referencedColumns: ["activity_id", "player_id"];
                }];
            };
            "activities": {
                Row: {
                    "created_at": string;
                    "data": NonNullable<Json>;
                    "id": string;
                    "join_code": string;
                    "lock_version": number;
                    "updated_at": string;
                };
                ComputedFields: never;
                Insert: {
                    "created_at": string;
                    "data": NonNullable<Json>;
                    "id": string;
                    "join_code": string;
                    "lock_version"?: number;
                    "updated_at": string;
                };
                Update: {
                    "created_at"?: string;
                    "data"?: NonNullable<Json>;
                    "id"?: string;
                    "join_code"?: string;
                    "lock_version"?: number;
                    "updated_at"?: string;
                };
                Relationships: [
                ];
            };
            "backend_imports": {
                Row: {
                    "digest": string;
                    "imported_at": string;
                };
                ComputedFields: never;
                Insert: {
                    "digest": string;
                    "imported_at"?: string;
                };
                Update: {
                    "digest"?: string;
                    "imported_at"?: string;
                };
                Relationships: [
                ];
            };
            "media": {
                Row: {
                    "activity_id": string;
                    "created_at": string;
                    "expires_at": string | null;
                    "file": string;
                    "id": string;
                    "member_id": string;
                    "mime": string;
                    "purpose": string;
                    "resource_id": string;
                    "status": string;
                };
                ComputedFields: never;
                Insert: {
                    "activity_id": string;
                    "created_at": string;
                    "expires_at"?: string | null;
                    "file": string;
                    "id": string;
                    "member_id": string;
                    "mime": string;
                    "purpose": string;
                    "resource_id": string;
                    "status"?: string;
                };
                Update: {
                    "activity_id"?: string;
                    "created_at"?: string;
                    "expires_at"?: string | null;
                    "file"?: string;
                    "id"?: string;
                    "member_id"?: string;
                    "mime"?: string;
                    "purpose"?: string;
                    "resource_id"?: string;
                    "status"?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "media_activity_id_fkey";
                        columns: [
                            "activity_id"
                        ];
                        isOneToOne: false;
                        referencedRelation: "activities";
                        referencedColumns: [
                            "id"
                        ];
                    }
                ];
            };
            "memberships": {
                Row: {
                    "activity_id": string;
                    "created_at": string;
                    "player_id": string;
                };
                ComputedFields: never;
                Insert: {
                    "activity_id": string;
                    "created_at": string;
                    "player_id": string;
                };
                Update: {
                    "activity_id"?: string;
                    "created_at"?: string;
                    "player_id"?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "memberships_activity_id_fkey";
                        columns: [
                            "activity_id"
                        ];
                        isOneToOne: false;
                        referencedRelation: "activities";
                        referencedColumns: [
                            "id"
                        ];
                    },
                    {
                        foreignKeyName: "memberships_player_id_fkey";
                        columns: [
                            "player_id"
                        ];
                        isOneToOne: false;
                        referencedRelation: "players";
                        referencedColumns: [
                            "id"
                        ];
                    }
                ];
            };
            "players": {
                Row: {
                    "created_at": string;
                    "display_name": string;
                    "id": string;
                    "token_hash": string;
                };
                ComputedFields: never;
                Insert: {
                    "created_at": string;
                    "display_name": string;
                    "id": string;
                    "token_hash": string;
                };
                Update: {
                    "created_at"?: string;
                    "display_name"?: string;
                    "id"?: string;
                    "token_hash"?: string;
                };
                Relationships: [
                ];
            };
            "request_keys": {
                Row: {
                    "activity_id": string;
                    "fingerprint": string;
                    "player_id": string;
                    "request_id": string;
                };
                ComputedFields: never;
                Insert: {
                    "activity_id": string;
                    "fingerprint": string;
                    "player_id": string;
                    "request_id": string;
                };
                Update: {
                    "activity_id"?: string;
                    "fingerprint"?: string;
                    "player_id"?: string;
                    "request_id"?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "request_keys_activity_id_fkey";
                        columns: [
                            "activity_id"
                        ];
                        isOneToOne: false;
                        referencedRelation: "activities";
                        referencedColumns: [
                            "id"
                        ];
                    },
                    {
                        foreignKeyName: "request_keys_player_id_fkey";
                        columns: [
                            "player_id"
                        ];
                        isOneToOne: false;
                        referencedRelation: "players";
                        referencedColumns: [
                            "id"
                        ];
                    }
                ];
            };
            "strokes": {
                Row: {
                    "activity_id": string;
                    "data": NonNullable<Json>;
                    "drawing_id": string;
                };
                ComputedFields: never;
                Insert: {
                    "activity_id": string;
                    "data": NonNullable<Json>;
                    "drawing_id": string;
                };
                Update: {
                    "activity_id"?: string;
                    "data"?: NonNullable<Json>;
                    "drawing_id"?: string;
                };
                Relationships: [
                    {
                        foreignKeyName: "strokes_activity_id_fkey";
                        columns: [
                            "activity_id"
                        ];
                        isOneToOne: false;
                        referencedRelation: "activities";
                        referencedColumns: [
                            "id"
                        ];
                    }
                ];
            };
        };
        Views: {
            [_ in never]: never;
        };
        Functions: {
            "backend_take_slot": {
                Args: { p_player_id: string; p_action: string };
                Returns: boolean;
            };
            "backend_abandon_media": {
                Args: {
                    "p_expired_only"?: boolean;
                    "p_id": string;
                };
                Returns: string;
            };
            "backend_commit_activity": {
                Args: {
                    "p_data": Json;
                    "p_expected_version": number;
                    "p_id": string;
                    "p_media_id"?: string;
                    "p_strokes"?: Json;
                };
                Returns: boolean;
            };
            "backend_create_activity": {
                Args: {
                    "p_data": Json;
                    "p_fingerprint": string;
                    "p_player_id": string;
                    "p_request_id": string;
                };
                Returns: string;
            };
            "backend_import_legacy": {
                Args: {
                    "p_bundle": Json;
                    "p_digest": string;
                };
                Returns: boolean;
            };
            "backend_list_rooms": {
                Args: {
                    "p_cursor"?: string;
                    "p_filter"?: string;
                    "p_limit"?: number;
                    "p_player_id": string;
                };
                Returns: Json;
            };
            "backend_read_activity": {
                Args: {
                    "p_id": string;
                    "p_include_strokes"?: boolean;
                };
                Returns: Json;
            };
            "backend_sync_memberships": {
                Args: {
                    "p_data": Json;
                    "p_id": string;
                };
                Returns: undefined;
            };
        };
        Enums: {
            [_ in never]: never;
        };
        CompositeTypes: {
            [_ in never]: never;
        };
    };
};
type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;
type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];
export type Tables<DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"]) | {
    schema: keyof DatabaseWithoutInternals;
}, TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] & DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"]) : never = never> = DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] & DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
    Row: infer R;
} ? R : never : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"]) ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
    Row: infer R;
} ? R : never : never;
export type TablesInsert<DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | {
    schema: keyof DatabaseWithoutInternals;
}, TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] : never = never> = DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
    Insert: infer I;
} ? I : never : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
    Insert: infer I;
} ? I : never : never;
export type TablesUpdate<DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | {
    schema: keyof DatabaseWithoutInternals;
}, TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] : never = never> = DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
    Update: infer U;
} ? U : never : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
    Update: infer U;
} ? U : never : never;
export type Enums<DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"] | {
    schema: keyof DatabaseWithoutInternals;
}, EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"] : never = never> = DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName] : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"] ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions] : never;
export type CompositeTypes<PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"] | {
    schema: keyof DatabaseWithoutInternals;
}, CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"] : never = never> = PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
} ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName] : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"] ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions] : never;
export const Constants = {
    "public": {
        Enums: {}
    }
} as const;
