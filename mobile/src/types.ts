export type Locale = 'vi' | 'en' | 'zh-CN';

export type LanguageCode = 'vi' | 'en' | 'ja' | 'ko' | 'zh' | 'fr' | 'de' | 'es';

export type RoomMode = 'shared' | 'remote';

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
  side: 'A' | 'B';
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
  side: 'A' | 'B';
  created_at: string;
  updated_at: string;
  members: RoomMember[];
}

export interface RoomJoinResponse extends Room {
  session_token?: string;
  session_expires_at?: string;
}

export interface AppConfig {
  languages: Record<string, string>;
  translation_configured: boolean;
  speech: 'ready' | 'loading' | 'disabled' | 'error' | string;
}
