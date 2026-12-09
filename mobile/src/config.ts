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

export const LANGUAGES: Record<LanguageCode, { short: string; nativeName: string }> = {
  vi: { short: 'VI', nativeName: 'Tiếng Việt' },
  en: { short: 'EN', nativeName: 'English' },
  ja: { short: 'JA', nativeName: '日本語' },
  ko: { short: 'KO', nativeName: '한국어' },
  zh: { short: 'ZH', nativeName: '中文' },
  fr: { short: 'FR', nativeName: 'Français' },
  de: { short: 'DE', nativeName: 'Deutsch' },
  es: { short: 'ES', nativeName: 'Español' },
};

export const LANGUAGE_CODES = Object.keys(LANGUAGES) as LanguageCode[];
