import { API_BASE_URL } from './config.ts';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

let currentToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  currentToken = token && token.trim() ? token.trim() : null;
}

export function getAuthToken(): string | null {
  return currentToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function notifyUnauthorized(): void {
  unauthorizedHandler?.();
}

export function extractInviteToken(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  try {
    const parsed = new URL(value);
    const hash = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash;
    const fromHash = new URLSearchParams(hash).get('token');
    if (fromHash) return fromHash.trim();
    const fromQuery = parsed.searchParams.get('token');
    if (fromQuery) return fromQuery.trim();
  } catch {
    // Plain token or partial fragment string.
  }
  const match = value.match(/(?:^|[#?&])token=([^&#\s]+)/i);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1]).trim();
    } catch {
      return match[1].trim();
    }
  }
  return value;
}

export interface ApiFetchOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  body?: unknown;
  headers?: Record<string, string>;
  bearerMode?: boolean;
  timeoutMs?: number;
  baseUrl?: string;
  signal?: AbortSignal;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const {
    method = 'GET',
    body,
    headers: extraHeaders,
    bearerMode = false,
    timeoutMs = 15000,
    baseUrl = API_BASE_URL,
    signal,
  } = options;

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...extraHeaders,
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (bearerMode) {
    headers['X-Auth-Mode'] = 'bearer';
  }
  if (currentToken && !headers.Authorization && !headers.authorization) {
    headers.Authorization = `Bearer ${currentToken}`;
  }

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    throw new ApiError('Không kết nối được máy chủ. Nội dung của bạn vẫn được giữ lại.', 0);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }

  if (response.status === 204) {
    return null as T;
  }

  let parsed: unknown = {};
  try {
    parsed = await response.json();
  } catch {
    parsed = {};
  }

  if (!response.ok) {
    const detail = extractErrorDetail(parsed);
    if (
      response.status === 401 &&
      path !== '/auth/me' &&
      !path.startsWith('/auth/login') &&
      !path.startsWith('/auth/register')
    ) {
      unauthorizedHandler?.();
    }
    throw new ApiError(detail || 'Có lỗi xảy ra. Vui lòng thử lại.', response.status);
  }

  return parsed as T;
}

function extractErrorDetail(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  const detail = (body as { detail?: unknown }).detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) =>
        item && typeof item === 'object' && 'msg' in item
          ? String((item as { msg?: unknown }).msg || '').replace(/^Value error, /, '')
          : '',
      )
      .filter(Boolean)
      .join(' ');
  }
  return '';
}
