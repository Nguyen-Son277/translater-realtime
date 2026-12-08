import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ApiError, apiFetch, setAuthToken, setUnauthorizedHandler } from './api';
import { clearSession, readSession, saveSession } from './storage';
import type { AppConfig, AuthSessionResponse, RoomJoinResponse, User } from './types';

interface RegisterPayload {
  username: string;
  name: string;
  email: string;
  password: string;
  password_confirmation: string;
}

interface ChangePasswordPayload {
  current_password: string;
  new_password: string;
  new_password_confirmation: string;
}

interface AuthContextValue {
  user: User | null;
  config: AppConfig | null;
  loading: boolean;
  sessionNotice: string;
  clearSessionNotice: () => void;
  login: (username: string, password: string) => Promise<User>;
  register: (payload: RegisterPayload) => Promise<User>;
  joinWithInvite: (token: string) => Promise<RoomJoinResponse>;
  changePassword: (payload: ChangePasswordPayload) => Promise<User>;
  updateEmail: (email: string) => Promise<User>;
  refreshConfig: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function stripSessionFields(data: AuthSessionResponse): User {
  return {
    id: data.id,
    username: data.username,
    name: data.name,
    email: data.email,
    is_guest: data.is_guest,
    is_admin: data.is_admin,
    must_change_password: data.must_change_password,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState('');

  const refreshConfig = useCallback(async () => {
    try {
      const next = await apiFetch<AppConfig>('/config');
      setConfig(next);
    } catch {
      // Non-fatal: config pill simply remains unavailable until retried.
    }
  }, []);

  const resetAuth = useCallback(async (notice = '') => {
    setAuthToken(null);
    setUser(null);
    setConfig(null);
    if (notice) setSessionNotice(notice);
    await clearSession();
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void resetAuth('Phiên đăng nhập đã hết hạn.');
    });
    return () => setUnauthorizedHandler(null);
  }, [resetAuth]);

  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      try {
        const stored = await readSession();
        if (!stored?.token) {
          return;
        }
        setAuthToken(stored.token);
        const me = await apiFetch<User>('/auth/me');
        if (!active) return;
        setUser(me);
        void refreshConfig();
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          await resetAuth();
        } else {
          // Keep stored token on temporary offline error, require retry or re-login.
          setAuthToken(null);
          setUser(null);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void bootstrap();
    return () => {
      active = false;
    };
  }, [refreshConfig, resetAuth]);

  const login = useCallback(
    async (username: string, password: string): Promise<User> => {
      const res = await apiFetch<AuthSessionResponse>('/auth/login', {
        method: 'POST',
        body: { username: username.trim(), password },
        bearerMode: true,
      });
      if (!res.session_token) {
        throw new ApiError('Có lỗi xảy ra. Vui lòng thử lại.', 500);
      }
      setAuthToken(res.session_token);
      await saveSession(res.session_token, res.session_expires_at);
      const account = stripSessionFields(res);
      setSessionNotice('');
      setUser(account);
      void refreshConfig();
      return account;
    },
    [refreshConfig],
  );

  const register = useCallback(
    async (payload: RegisterPayload): Promise<User> => {
      const res = await apiFetch<AuthSessionResponse>('/auth/register', {
        method: 'POST',
        body: {
          ...payload,
          username: payload.username.trim(),
          name: payload.name.trim(),
          email: payload.email.trim(),
        },
        bearerMode: true,
      });
      if (!res.session_token) {
        throw new ApiError('Có lỗi xảy ra. Vui lòng thử lại.', 500);
      }
      setAuthToken(res.session_token);
      await saveSession(res.session_token, res.session_expires_at);
      const account = stripSessionFields(res);
      setSessionNotice('');
      setUser(account);
      void refreshConfig();
      return account;
    },
    [refreshConfig],
  );

  const joinWithInvite = useCallback(
    async (token: string): Promise<RoomJoinResponse> => {
      const res = await apiFetch<RoomJoinResponse>('/rooms/join', {
        method: 'POST',
        body: { token },
        bearerMode: true,
      });
      if (res.session_token) {
        setAuthToken(res.session_token);
        await saveSession(res.session_token, res.session_expires_at);
        const me = await apiFetch<User>('/auth/me');
        setSessionNotice('');
        setUser(me);
        void refreshConfig();
      }
      return res;
    },
    [refreshConfig],
  );

  const changePassword = useCallback(async (payload: ChangePasswordPayload): Promise<User> => {
    const account = await apiFetch<User>('/auth/password', {
      method: 'POST',
      body: payload,
    });
    setUser(account);
    return account;
  }, []);

  const updateEmail = useCallback(async (email: string): Promise<User> => {
    const account = await apiFetch<User>('/auth/me', {
      method: 'PATCH',
      body: { email: email.trim() },
    });
    setUser(account);
    return account;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST', bearerMode: true });
    } catch {
      // Clear local credentials even if server is unreachable.
    } finally {
      await resetAuth();
    }
  }, [resetAuth]);

  const clearSessionNotice = useCallback(() => setSessionNotice(''), []);

  const value = useMemo(
    () => ({
      user,
      config,
      loading,
      sessionNotice,
      clearSessionNotice,
      login,
      register,
      joinWithInvite,
      changePassword,
      updateEmail,
      refreshConfig,
      logout,
    }),
    [
      user,
      config,
      loading,
      sessionNotice,
      clearSessionNotice,
      login,
      register,
      joinWithInvite,
      changePassword,
      updateEmail,
      refreshConfig,
      logout,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
