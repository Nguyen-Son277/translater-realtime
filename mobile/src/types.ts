export type Locale = 'vi' | 'en' | 'zh-CN';

export type LanguageCode = 'vi' | 'en' | 'ja' | 'ko' | 'zh' | 'fr' | 'de' | 'es';

export type RoomMode = 'shared' | 'remote';

export type SpeakerSide = 'A' | 'B';

export type MessageSource = 'voice' | 'text';

export type MessageStatus = 'pending' | 'translated' | 'error' | 'needs_speaker';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'closed';

export interface User {
  id: string;
  username: string;
  name: string;
  email: string | null;
  is_guest: boolean;
  is_admin: boolean;
  must_change_password: boolean;
}

export interface AuthSessionResponse extends User {
  session_token?: string;
  session_expires_at?: string;
}

export interface RoomMember {
  side: SpeakerSide;
  username: string;
  name: string;
}

export interface Room {
  id: string;
  title: string;
  mode: RoomMode;
  language_a: LanguageCode;
  language_b: LanguageCode;
  owner_id: string;
  side: SpeakerSide;
  created_at: string;
  updated_at: string;
  members: RoomMember[];
}

export interface RoomJoinResponse extends Room {
  session_token?: string;
  session_expires_at?: string;
}

export interface RoomInviteResponse {
  token: string;
  expires_at: string;
}

export interface MessageItem {
  id: string;
  sequence: number;
  room_id: string;
  author_id: string;
  client_message_id: string;
  source: MessageSource;
  speaker: SpeakerSide | null;
  source_language: LanguageCode | null;
  target_language: LanguageCode | null;
  text: string;
  translation: string | null;
  status: MessageStatus;
  error_code: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface MessagesPageResponse {
  messages: MessageItem[];
  has_more: boolean;
}

export interface PeerPresence {
  side: SpeakerSide;
  online: boolean;
  recording: boolean;
}

export interface PartialCaption {
  segment_id?: string;
  turn_id?: string;
  version?: number;
  phase?: 'listening' | 'finalizing' | string;
  text?: string;
  speaker?: SpeakerSide | null;
  translation?: string | null;
  streaming?: boolean;
  user_id?: string;
}

export interface TranslationProgress {
  version: number;
  seq: number;
  translation: string;
}

export interface AppConfig {
  languages: Record<string, string>;
  translation_configured: boolean;
  speech: 'ready' | 'loading' | 'disabled' | 'error' | string;
}
