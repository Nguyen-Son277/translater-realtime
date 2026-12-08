import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { Locale } from './types';

const TOKEN_KEY = 'transqora.sessionToken';
const EXPIRES_KEY = 'transqora.sessionExpiresAt';
const LOCALE_KEY = 'transqora.uiLocale';

export interface StoredSession {
  token: string;
  expiresAt: string | null;
}

export async function readSession(): Promise<StoredSession | null> {
  try {
    if (Platform.OS === 'web') {
      const token = await AsyncStorage.getItem(TOKEN_KEY);
      if (!token) return null;
      const expiresAt = await AsyncStorage.getItem(EXPIRES_KEY);
      return { token, expiresAt };
    }
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    if (!token) return null;
    const expiresAt = await SecureStore.getItemAsync(EXPIRES_KEY);
    return { token, expiresAt };
  } catch {
    return null;
  }
}

export async function saveSession(token: string, expiresAt?: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(TOKEN_KEY, token);
    if (expiresAt) {
      await AsyncStorage.setItem(EXPIRES_KEY, expiresAt);
    } else {
      await AsyncStorage.removeItem(EXPIRES_KEY);
    }
    return;
  }
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  if (expiresAt) {
    await SecureStore.setItemAsync(EXPIRES_KEY, expiresAt);
  } else {
    await SecureStore.deleteItemAsync(EXPIRES_KEY).catch(() => undefined);
  }
}

export async function clearSession(): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      await AsyncStorage.multiRemove([TOKEN_KEY, EXPIRES_KEY]);
      return;
    }
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await SecureStore.deleteItemAsync(EXPIRES_KEY);
  } catch {
    // Ignore storage cleanup errors on sign-out.
  }
}

export async function readLocale(): Promise<Locale> {
  try {
    const value = await AsyncStorage.getItem(LOCALE_KEY);
    if (value === 'vi' || value === 'en' || value === 'zh-CN') {
      return value;
    }
  } catch {
    // Fall back to Vietnamese default.
  }
  return 'vi';
}

export async function saveLocale(locale: Locale): Promise<void> {
  try {
    await AsyncStorage.setItem(LOCALE_KEY, locale);
  } catch {
    // Non-fatal preference save failure.
  }
}
