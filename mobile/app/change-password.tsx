import { useRouter } from 'expo-router';
import { ArrowLeft, KeyRound, LogOut } from 'lucide-react-native';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../src/auth';
import { PasswordField } from '../src/components/PasswordField';
import { useI18n } from '../src/i18n';
import { colors, radius } from '../src/theme';

export default function ChangePasswordScreen() {
  const { t, localizeError } = useI18n();
  const { user, changePassword, logout } = useAuth();
  const router = useRouter();

  const mustChange = Boolean(user?.must_change_password);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const handleSubmit = async () => {
    setError('');
    setSuccess(false);
    if (currentPassword.length < 8 || newPassword.length < 8 || newPassword.length > 128) {
      setError(t('auth.invalidPassword'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t('auth.passwordMismatch'));
      return;
    }
    if (newPassword === currentPassword) {
      setError(t('password.different'));
      return;
    }

    setBusy(true);
    try {
      await changePassword({
        current_password: currentPassword,
        new_password: newPassword,
        new_password_confirmation: confirmPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(true);
      if (mustChange) {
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
        <View style={styles.header}>
          {!mustChange ? (
            <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
              <ArrowLeft size={20} color={colors.ink} />
              <Text style={styles.backText}>{t('common.back')}</Text>
            </Pressable>
          ) : (
            <View />
          )}
          {mustChange ? (
            <Pressable onPress={() => void logout()} style={styles.logoutBtn} hitSlop={8}>
              <LogOut size={17} color={colors.dangerText} />
              <Text style={styles.logoutText}>{t('common.logout')}</Text>
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <View style={styles.iconCircle}>
              <KeyRound size={24} color={colors.forest} />
            </View>
            <Text style={styles.title}>{t('password.title')}</Text>
            <Text style={styles.subtitle}>{t('password.subtitle')}</Text>

            {mustChange ? (
              <View style={styles.noticeBox}>
                <Text style={styles.noticeText}>{t('password.mustChangeNotice')}</Text>
              </View>
            ) : null}

            <PasswordField
              label={t('password.current')}
              value={currentPassword}
              onChangeText={setCurrentPassword}
              placeholder={t('password.currentPlaceholder')}
              autoComplete="current-password"
              editable={!busy}
            />
            <PasswordField
              label={t('password.new')}
              hint={t('auth.passwordMin')}
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder={t('password.newPlaceholder')}
              autoComplete="new-password"
              editable={!busy}
            />
            <PasswordField
              label={t('password.confirm')}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder={t('password.confirmPlaceholder')}
              autoComplete="new-password"
              editable={!busy}
            />

            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {success ? (
              <View style={styles.successBox}>
                <Text style={styles.successText}>{t('password.success')}</Text>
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
                <Text style={styles.primaryBtnText}>{t('password.submit')}</Text>
              )}
            </Pressable>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  backText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.ink,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  logoutText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.dangerText,
  },
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 32,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 22,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.jadeSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 23,
    fontWeight: '700',
    color: colors.ink,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.muted,
    marginTop: 6,
  },
  noticeBox: {
    marginTop: 14,
    backgroundColor: colors.warningBg,
    borderRadius: radius.md,
    padding: 12,
  },
  noticeText: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.warning,
    fontWeight: '500',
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
  successBox: {
    marginTop: 14,
    backgroundColor: colors.successBg,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  successText: {
    color: colors.success,
    fontSize: 14,
    lineHeight: 20,
  },
  primaryBtn: {
    marginTop: 20,
    backgroundColor: colors.forestPrimary,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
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
});
