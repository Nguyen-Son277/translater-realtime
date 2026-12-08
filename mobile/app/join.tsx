import { useRouter } from 'expo-router';
import { ArrowLeft, ArrowRight, Link2, QrCode } from 'lucide-react-native';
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
import { extractInviteToken } from '../src/api';
import { useAuth } from '../src/auth';
import { useI18n } from '../src/i18n';
import { colors, radius } from '../src/theme';

export default function JoinScreen() {
  const { t, localizeError } = useI18n();
  const { joinWithInvite } = useAuth();
  const router = useRouter();

  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleJoin = async () => {
    setError('');
    const token = extractInviteToken(input);
    if (!token) {
      setError(t('join.emptyToken'));
      return;
    }

    setBusy(true);
    try {
      await joinWithInvite(token);
      router.replace('/(tabs)');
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
          <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
            <ArrowLeft size={20} color={colors.ink} />
            <Text style={styles.backText}>{t('common.back')}</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <View style={styles.iconCircle}>
              <Link2 size={24} color={colors.forest} />
            </View>
            <Text style={styles.title}>{t('join.title')}</Text>
            <Text style={styles.intro}>{t('join.intro')}</Text>

            <Text style={styles.label}>{t('join.fieldLabel')}</Text>
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder={t('join.placeholder')}
              placeholderTextColor={colors.mutedLight}
              autoCapitalize="none"
              autoCorrect={false}
              multiline
              numberOfLines={2}
              editable={!busy}
              style={styles.input}
            />

            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Pressable
              onPress={handleJoin}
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
                  <Text style={styles.primaryBtnText}>{t('join.submit')}</Text>
                  <ArrowRight size={19} color={colors.surface} />
                </>
              )}
            </Pressable>

            <View style={styles.qrNote}>
              <QrCode size={16} color={colors.muted} />
              <Text style={styles.qrNoteText}>{t('join.qrHint')}</Text>
            </View>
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
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  backText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.ink,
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
  intro: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.muted,
    marginTop: 8,
    marginBottom: 18,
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
    backgroundColor: colors.paper,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.ink,
    minHeight: 72,
    textAlignVertical: 'top',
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
    marginTop: 18,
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
  qrNote: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surfaceWarm,
    padding: 12,
    borderRadius: radius.md,
  },
  qrNoteText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
  },
});
