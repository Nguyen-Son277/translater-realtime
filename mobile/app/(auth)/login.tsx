import { useRouter } from 'expo-router';
import { ArrowRight, Link2, LockKeyhole } from 'lucide-react-native';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../src/auth';
import { BrandHeader } from '../../src/components/BrandHeader';
import { LanguagePicker } from '../../src/components/LanguagePicker';
import { PasswordField } from '../../src/components/PasswordField';
import { useI18n } from '../../src/i18n';
import { colors, radius } from '../../src/theme';

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,32}$/;

export default function LoginScreen() {
  const { t, localizeError } = useI18n();
  const { login, register, sessionNotice, clearSessionNotice } = useAuth();
  const router = useRouter();

  const [isRegister, setIsRegister] = useState(false);
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const switchMode = (nextRegister: boolean) => {
    if (busy) return;
    setIsRegister(nextRegister);
    setError('');
    clearSessionNotice();
  };

  const handleSubmit = async () => {
    setError('');
    clearSessionNotice();
    const trimmedUser = username.trim();

    if (!USERNAME_RE.test(trimmedUser)) {
      setError(t('auth.invalidUsername'));
      return;
    }
    if (isRegister) {
      if (!name.trim() || name.trim().length > 100) {
        setError(t('auth.invalidName'));
        return;
      }
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !trimmedEmail.includes('@') || !trimmedEmail.includes('.')) {
        setError(t('auth.invalidEmail'));
        return;
      }
    }
    if (password.length < 8 || password.length > 128) {
      setError(t('auth.invalidPassword'));
      return;
    }
    if (isRegister && password !== confirmPassword) {
      setError(t('auth.passwordMismatch'));
      return;
    }

    setBusy(true);
    try {
      const account = isRegister
        ? await register({
            username: trimmedUser,
            name: name.trim(),
            email: email.trim(),
            password,
            password_confirmation: confirmPassword,
          })
        : await login(trimmedUser, password);

      if (account.must_change_password) {
        router.replace('/change-password');
      } else {
        router.replace('/(tabs)');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Có lỗi xảy ra. Vui lòng thử lại.';
      setError(localizeError(msg));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.topBar}>
            <BrandHeader size={32} />
            <LanguagePicker compact />
          </View>

          <View style={styles.card}>
            <Text style={styles.eyebrow}>{t('auth.eyebrow')}</Text>
            <Text style={styles.heading}>
              {isRegister ? t('auth.registerTitle') : t('auth.loginTitle')}
            </Text>
            <Text style={styles.intro}>
              {isRegister ? t('auth.registerIntro') : t('auth.loginIntro')}
            </Text>

            {sessionNotice ? (
              <View style={styles.noticeBox}>
                <Text style={styles.noticeText}>{localizeError(sessionNotice)}</Text>
              </View>
            ) : null}

            <View style={styles.segment}>
              <Pressable
                style={[styles.segmentBtn, !isRegister && styles.segmentBtnActive]}
                onPress={() => switchMode(false)}
                disabled={busy}
              >
                <Text style={[styles.segmentText, !isRegister && styles.segmentTextActive]}>
                  {t('auth.login')}
                </Text>
              </Pressable>
              <Pressable
                style={[styles.segmentBtn, isRegister && styles.segmentBtnActive]}
                onPress={() => switchMode(true)}
                disabled={busy}
              >
                <Text style={[styles.segmentText, isRegister && styles.segmentTextActive]}>
                  {t('auth.register')}
                </Text>
              </Pressable>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>{t('common.username')}</Text>
              <TextInput
                value={username}
                onChangeText={setUsername}
                placeholder={t('auth.usernamePlaceholder')}
                placeholderTextColor={colors.mutedLight}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                editable={!busy}
                style={styles.input}
              />
            </View>

            {isRegister ? (
              <>
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>{t('auth.name')}</Text>
                  <TextInput
                    value={name}
                    onChangeText={setName}
                    placeholder={t('auth.namePlaceholder')}
                    placeholderTextColor={colors.mutedLight}
                    autoComplete="name"
                    editable={!busy}
                    style={styles.input}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>{t('common.email')}</Text>
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    placeholder={t('auth.emailPlaceholder')}
                    placeholderTextColor={colors.mutedLight}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    editable={!busy}
                    style={styles.input}
                  />
                </View>
              </>
            ) : null}

            <PasswordField
              label={t('auth.password')}
              hint={t('auth.passwordMin')}
              value={password}
              onChangeText={setPassword}
              placeholder={t('auth.passwordPlaceholder')}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              editable={!busy}
            />

            {isRegister ? (
              <PasswordField
                label={t('auth.confirm')}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder={t('auth.confirmPlaceholder')}
                autoComplete="new-password"
                editable={!busy}
              />
            ) : null}

            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Pressable
              onPress={handleSubmit}
              disabled={busy}
              style={({ pressed }) => [
                styles.primaryBtn,
                pressed && !busy && styles.primaryBtnPressed,
                busy && styles.disabledBtn,
              ]}
            >
              {busy ? (
                <ActivityIndicator color={colors.surface} />
              ) : (
                <>
                  <Text style={styles.primaryBtnText}>
                    {isRegister ? t('auth.register') : t('auth.login')}
                  </Text>
                  <ArrowRight size={19} color={colors.surface} />
                </>
              )}
            </Pressable>
          </View>

          <View style={styles.guestCard}>
            <Text style={styles.guestHint}>{t('auth.guestDivider')}</Text>
            <Pressable
              onPress={() => router.push('/join')}
              disabled={busy}
              style={({ pressed }) => [
                styles.secondaryBtn,
                pressed && styles.secondaryBtnPressed,
              ]}
            >
              <Link2 size={18} color={colors.forestPrimary} />
              <Text style={styles.secondaryBtnText}>{t('auth.joinAsGuest')}</Text>
            </Pressable>
          </View>

          <View style={styles.footerNote}>
            <LockKeyhole size={15} color={colors.muted} />
            <Text style={styles.footerText}>{t('auth.privacyNote')}</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  flex: {
    flex: 1,
  },
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    shadowColor: '#173F35',
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.4,
    color: colors.mutedLight,
    marginBottom: 6,
  },
  heading: {
    fontSize: 26,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.5,
  },
  intro: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.muted,
    marginTop: 6,
  },
  noticeBox: {
    marginTop: 14,
    backgroundColor: colors.warningBg,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  noticeText: {
    color: colors.warning,
    fontSize: 14,
    fontWeight: '500',
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.tabBg,
    borderRadius: radius.md,
    padding: 4,
    marginTop: 18,
    marginBottom: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  segmentBtnActive: {
    backgroundColor: colors.surface,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.muted,
  },
  segmentTextActive: {
    color: colors.forest,
  },
  fieldGroup: {
    marginTop: 14,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkSoft,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.ink,
  },
  errorBox: {
    marginTop: 14,
    backgroundColor: colors.dangerBg,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    color: colors.dangerText,
    fontSize: 14,
    lineHeight: 20,
  },
  primaryBtn: {
    marginTop: 20,
    backgroundColor: colors.forestPrimary,
    borderRadius: radius.md,
    paddingVertical: 14,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 50,
  },
  primaryBtnPressed: {
    backgroundColor: colors.forestPressed,
  },
  disabledBtn: {
    opacity: 0.6,
  },
  primaryBtnText: {
    color: colors.surface,
    fontSize: 16,
    fontWeight: '700',
  },
  guestCard: {
    marginTop: 16,
    backgroundColor: colors.surfaceWarm,
    borderRadius: radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  guestHint: {
    fontSize: 14,
    color: colors.muted,
    textAlign: 'center',
    marginBottom: 10,
  },
  secondaryBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
  },
  secondaryBtnPressed: {
    backgroundColor: colors.paper,
  },
  secondaryBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.forestPrimary,
  },
  footerNote: {
    marginTop: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  footerText: {
    fontSize: 13,
    color: colors.muted,
  },
});
