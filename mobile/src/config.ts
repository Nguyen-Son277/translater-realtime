import type { LanguageCode } from './types';

export const DEFAULT_API_URL = 'https://translate.nguyenminhson.me';

export function normalizeBaseUrl(raw?: string | null): string {
  const value = (raw || '').trim().replace(/\/+$/, '');
  return value || DEFAULT_API_URL;
}

export function toWebSocketBaseUrl(httpBaseUrl: string): string {
  const normalized = normalizeBaseUrl(httpBaseUrl);
  if (normalized.startsWith('https://')) {
    return `wss://${normalized.slice('https://'.length)}`;
  }
  if (normalized.startsWith('http://')) {
    return `ws://${normalized.slice('http://'.length)}`;
  }
  return normalized;
}

export const API_BASE_URL = normalizeBaseUrl(process.env.EXPO_PUBLIC_API_URL);
export const WS_BASE_URL = toWebSocketBaseUrl(API_BASE_URL);

export const LANGUAGES: Record<
  LanguageCode,
  { name: string; short: string; nativeName: string }
> = {
  vi: { name: 'Tiếng Việt', short: 'VI', nativeName: 'Tiếng Việt' },
  en: { name: 'English', short: 'EN', nativeName: 'English' },
  ja: { name: '日本語', short: 'JA', nativeName: '日本語' },
  ko: { name: '한국어', short: 'KO', nativeName: '한국어' },
  zh: { name: '中文', short: 'ZH', nativeName: '中文' },
  fr: { name: 'Français', short: 'FR', nativeName: 'Français' },
  de: { name: 'Deutsch', short: 'DE', nativeName: 'Deutsch' },
  es: { name: 'Español', short: 'ES', nativeName: 'Español' },
};

export const LANGUAGE_CODES = Object.keys(LANGUAGES) as LanguageCode[];
