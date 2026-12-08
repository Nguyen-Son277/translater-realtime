import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ApiError,
  apiFetch,
  extractInviteToken,
  getAuthToken,
  setAuthToken,
  setUnauthorizedHandler,
} from '../src/api.ts';
import { DEFAULT_API_URL, normalizeBaseUrl, toWebSocketBaseUrl } from '../src/config.ts';
import { localizeErrorMessage } from '../src/errors.ts';

test('config normalizes base URL and converts to WebSocket URL', () => {
  assert.equal(normalizeBaseUrl(''), DEFAULT_API_URL);
  assert.equal(normalizeBaseUrl('https://translate.nguyenminhson.me///'), 'https://translate.nguyenminhson.me');
  assert.equal(toWebSocketBaseUrl('https://translate.nguyenminhson.me/'), 'wss://translate.nguyenminhson.me');
  assert.equal(toWebSocketBaseUrl('http://127.0.0.1:8010/'), 'ws://127.0.0.1:8010');
});

test('extractInviteToken handles full invite URLs, fragments, query params and raw tokens', () => {
  assert.equal(
    extractInviteToken('https://translate.nguyenminhson.me/join#token=abcDEF1234567890_xyz'),
    'abcDEF1234567890_xyz',
  );
  assert.equal(
    extractInviteToken('transqora://join?token=query_token_9876543210'),
    'query_token_9876543210',
  );
  assert.equal(extractInviteToken('#token=frag_token_1234567890'), 'frag_token_1234567890');
  assert.equal(extractInviteToken('  raw_token_value_123456  '), 'raw_token_value_123456');
  assert.equal(extractInviteToken('   '), '');
});

test('localizeErrorMessage translates backend Vietnamese messages and error codes', () => {
  const vnMsg = 'Tên đăng nhập hoặc mật khẩu chưa đúng.';
  assert.equal(localizeErrorMessage(vnMsg, 'vi'), vnMsg);
  assert.equal(localizeErrorMessage(vnMsg, 'en'), 'Incorrect username or password.');
  assert.equal(localizeErrorMessage(vnMsg, 'zh-CN'), '用户名或密码不正确。');

  assert.equal(localizeErrorMessage('not_configured', 'vi'), 'Dịch thuật chưa được cấu hình.');
  assert.equal(localizeErrorMessage('timeout', 'en'), 'Translation timed out, please try again.');
  assert.equal(localizeErrorMessage('unknown_custom_error', 'en'), 'unknown_custom_error');
});

test('apiFetch attaches Bearer token, X-Auth-Mode header, parses 204 and triggers 401 handler', async () => {
  const originalFetch = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  let unauthorizedCount = 0;

  setUnauthorizedHandler(() => {
    unauthorizedCount += 1;
  });

  try {
    // 1. Login with bearerMode sends X-Auth-Mode: bearer and no Authorization header.
    setAuthToken(null);
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ id: 'u1', session_token: 'tok-1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const loginRes = await apiFetch<{ id: string; session_token: string }>('/auth/login', {
      method: 'POST',
      body: { username: 'demo', password: 'password-123' },
      bearerMode: true,
      baseUrl: 'https://example.test',
    });
    assert.equal(loginRes.session_token, 'tok-1');
    assert.equal(calls[0].url, 'https://example.test/api/auth/login');
    const h0 = calls[0].init?.headers as Record<string, string>;
    assert.equal(h0['X-Auth-Mode'], 'bearer');
    assert.equal(h0.Authorization, undefined);

    // 2. Authenticated GET sends Authorization: Bearer <token>.
    setAuthToken('tok-1');
    assert.equal(getAuthToken(), 'tok-1');
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(null, { status: 204 });
    }) as typeof fetch;

    const delRes = await apiFetch('/rooms/r1', {
      method: 'DELETE',
      baseUrl: 'https://example.test',
    });
    assert.equal(delRes, null);
    const h1 = calls[1].init?.headers as Record<string, string>;
    assert.equal(h1.Authorization, 'Bearer tok-1');

    // 3. 401 on protected endpoint invokes unauthorizedHandler and throws ApiError(401).
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ detail: 'Vui lòng đăng nhập để tiếp tục.' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;

    await assert.rejects(
      () => apiFetch('/rooms', { baseUrl: 'https://example.test' }),
      (err: unknown) => err instanceof ApiError && err.status === 401,
    );
    assert.equal(unauthorizedCount, 1);

    // 4. 401 on /auth/me does NOT trigger unauthorizedHandler loop.
    await assert.rejects(
      () => apiFetch('/auth/me', { baseUrl: 'https://example.test' }),
      (err: unknown) => err instanceof ApiError && err.status === 401,
    );
    assert.equal(unauthorizedCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
    setAuthToken(null);
    setUnauthorizedHandler(null);
  }
});
