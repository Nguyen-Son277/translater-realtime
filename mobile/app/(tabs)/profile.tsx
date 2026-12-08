import { useRouter } from 'expo-router';
import {
  ChevronRight,
  KeyRound,
  LogOut,
  RefreshCw,
  Server,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../src/auth';
import { LanguagePicker } from '../../src/components/LanguagePicker';
import { API_BASE_URL } from '../../src/config';
import { useI18n } from '../../src/i18n';
import { colors, radius } from '../../src/theme';

export default function ProfileScreen() {
  const { t, localizeError } = useI18n();
  const { user, config, updateEmail, refreshConfig, logout } = useAuth();
  const router = useRouter();

  const [email, setEmail] = useState(user?.email || '');
  const [savingEmail, setSavingEmail] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [emailSaved, setEmailSaved] = useState(false);
  const [refreshingCfg, setRefreshingCfg] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    setEmail(user?.email || '');
  }, [user?.email]);

  const roleLabel = user?.is_guest
    ? t('common.guest')
    : user?.is_admin
      ? t('common.admin')
      : t('common.member');

  const speechStatusText =
    config?.speech === 'ready'
      ? t('profile.statusReady')
      : config?.speech === 'loading'
        ? t('profile.statusLoading')
        : config?.speech === 'disabled'
          ? t('profile.statusDisabled')
          : t('profile.statusUnavailable');

  const translationStatusText = config?.translation_configured
    ? t('profile.statusReady')
    : t('profile.statusUnavailable');

  const handleSaveEmail = async () => {
    setEmailError('');
    setEmailSaved(false);
    const next = email.trim();
    if (!next || !next.includes('@') || !next.includes('.')) {
      setEmailError(t('auth.invalidEmail'));
      return;
    }
    setSavingEmail(true);
    try {
      await updateEmail(next);
      setEmailSaved(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Có lỗi xảy ra. Vui lòng thử lại.';
      setEmailError(localizeError(msg));
    } finally {
      setSavingEmail(false);
    }
  };

  const handleRefreshConfig = async () => {
    setRefreshingCfg(true);
    try {
      await refreshConfig();
    } finally {
      setRefreshingCfg(false);
    }
  };

  const confirmLogout = () => {
    Alert.alert(
      t('profile.logoutConfirmTitle'),
      user?.is_guest ? t('profile.guestLogoutBody') : t('profile.logoutConfirmBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.logout'),
          style: 'destructive',
          onPress: async () => {
            setLoggingOut(true);
            try {
              await logout();
              router.replace('/(auth)/login');
            } finally {
              setLoggingOut(false);
            }
          },
        },
      ],
    );
  };

  const initial = (user?.name || user?.username || 'T').slice(0, 1).toUpperCase();

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>{t('profile.title')}</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.userCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initial}</Text>
          </View>
          <View style={styles.userInfo}>
            <Text style={styles.userName}>{user?.name || user?.username}</Text>
            <Text style={styles.userHandle}>@{user?.username}</Text>
          </View>
          <View style={styles.roleBadge}>
            <Text style={styles.roleBadgeText}>{roleLabel}</Text>
          </View>
        </View>

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>{t('profile.languageSection')}</Text>
          <LanguagePicker />
        </View>

        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>{t('profile.serverSection')}</Text>
            <Pressable
              onPress={handleRefreshConfig}
              disabled={refreshingCfg}
              hitSlop={8}
              style={styles.refreshBtn}
            >
              <RefreshCw size={15} color={colors.forestPrimary} />
            </Pressable>
          </View>

          <View style={styles.infoRow}>
            <View style={styles.infoLabelWrap}>
              <Server size={15} color={colors.muted} />
              <Text style={styles.infoLabel}>{t('profile.serverUrl')}</Text>
            </View>
            <Text style={styles.infoValue} numberOfLines={1}>
              {API_BASE_URL.replace(/^https?:\/\//, '')}
            </Text>
          </View>

          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>{t('profile.speechStatus')}</Text>
            <View
              style={[
                styles.statusPill,
                config?.speech === 'ready' ? styles.pillOk : styles.pillWarn,
              ]}
            >
              <Text
                style={[
                  styles.statusPillText,
                  config?.speech === 'ready' ? styles.pillOkText : styles.pillWarnText,
                ]}
              >
                {speechStatusText}
              </Text>
            </View>
          </View>

          <View style={[styles.infoRow, styles.infoRowLast]}>
            <Text style={styles.infoLabel}>{t('profile.translationStatus')}</Text>
            <View
              style={[
                styles.statusPill,
                config?.translation_configured ? styles.pillOk : styles.pillWarn,
              ]}
            >
              <Text
                style={[
                  styles.statusPillText,
                  config?.translation_configured ? styles.pillOkText : styles.pillWarnText,
                ]}
              >
                {translationStatusText}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>{t('profile.accountSection')}</Text>
          {user?.is_guest ? (
            <Text style={styles.guestHint}>{t('profile.guestAccountHint')}</Text>
          ) : (
            <>
              <Text style={styles.fieldLabel}>{t('common.email')}</Text>
              <TextInput
                value={email}
                onChangeText={(value) => {
                  setEmail(value);
                  setEmailError('');
                  setEmailSaved(false);
                }}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder={t('auth.emailPlaceholder')}
                placeholderTextColor={colors.mutedLight}
                editable={!savingEmail}
                style={styles.input}
              />

              {emailError ? (
                <Text style={styles.errorText}>{emailError}</Text>
              ) : null}
              {emailSaved ? (
                <Text style={styles.successText}>{t('profile.emailUpdated')}</Text>
              ) : null}

              <Pressable
                onPress={handleSaveEmail}
                disabled={savingEmail}
                style={({ pressed }) => [
                  styles.saveBtn,
                  pressed && !savingEmail && styles.saveBtnPressed,
                  savingEmail && styles.disabledBtn,
                ]}
              >
                {savingEmail ? (
                  <ActivityIndicator size="small" color={colors.surface} />
                ) : (
                  <Text style={styles.saveBtnText}>{t('common.save')}</Text>
                )}
              </Pressable>

              <Pressable
                onPress={() => router.push('/change-password')}
                style={({ pressed }) => [
                  styles.linkRow,
                  pressed && styles.linkRowPressed,
                ]}
              >
                <View style={styles.linkLeft}>
                  <KeyRound size={18} color={colors.forestPrimary} />
                  <Text style={styles.linkText}>{t('profile.changePassword')}</Text>
                </View>
                <ChevronRight size={18} color={colors.mutedLight} />
              </Pressable>
            </>
          )}
        </View>

        <Pressable
          onPress={confirmLogout}
          disabled={loggingOut}
          style={({ pressed }) => [
            styles.logoutBtn,
            pressed && !loggingOut && styles.logoutBtnPressed,
            loggingOut && styles.disabledBtn,
          ]}
        >
          {loggingOut ? (
            <ActivityIndicator size="small" color={colors.danger} />
          ) : (
            <>
              <LogOut size={18} color={colors.danger} />
              <Text style={styles.logoutText}>{t('common.logout')}</Text>
            </>
          )}
        </Pressable>

        <Text style={styles.versionFooter}>{t('profile.appVersion')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  header: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 14,
    backgroundColor: colors.surfaceTint,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.ink,
  },
  scroll: {
    padding: 16,
    paddingBottom: 32,
    gap: 14,
  },
  userCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.paper,
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.ink,
  },
  userHandle: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
  roleBadge: {
    backgroundColor: colors.jadeSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  roleBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.forest,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: colors.mutedLight,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  refreshBtn: {
    padding: 4,
    marginBottom: 10,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    gap: 12,
  },
  infoRowLast: {
    borderBottomWidth: 0,
    paddingBottom: 2,
  },
  infoLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  infoLabel: {
    fontSize: 14,
    color: colors.muted,
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
    flexShrink: 1,
    textAlign: 'right',
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  pillOk: {
    backgroundColor: colors.successBg,
  },
  pillWarn: {
    backgroundColor: colors.warningBg,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  pillOkText: {
    color: colors.success,
  },
  pillWarnText: {
    color: colors.warning,
  },
  guestHint: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkSoft,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.ink,
  },
  errorText: {
    marginTop: 8,
    fontSize: 13,
    color: colors.dangerText,
  },
  successText: {
    marginTop: 8,
    fontSize: 13,
    color: colors.success,
  },
  saveBtn: {
    marginTop: 12,
    backgroundColor: colors.forestPrimary,
    borderRadius: radius.md,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  saveBtnPressed: {
    backgroundColor: colors.forestPressed,
  },
  saveBtnText: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '700',
  },
  disabledBtn: {
    opacity: 0.6,
  },
  linkRow: {
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  linkRowPressed: {
    opacity: 0.7,
  },
  linkLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  linkText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.ink,
  },
  logoutBtn: {
    backgroundColor: colors.dangerBg,
    borderRadius: radius.md,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 50,
  },
  logoutBtnPressed: {
    opacity: 0.85,
  },
  logoutText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.danger,
  },
  versionFooter: {
    textAlign: 'center',
    fontSize: 12,
    color: colors.mutedLight,
    marginTop: 4,
  },
});
