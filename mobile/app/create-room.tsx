import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronDown,
  Smartphone,
  UsersRound,
  X,
} from 'lucide-react-native';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiFetch } from '../src/api';
import { LANGUAGE_CODES, LANGUAGES } from '../src/config';
import { useI18n } from '../src/i18n';
import { colors, radius } from '../src/theme';
import type { LanguageCode, Room, RoomMode } from '../src/types';

export default function CreateRoomScreen() {
  const { t, localizeError } = useI18n();
  const router = useRouter();

  const [mode, setMode] = useState<RoomMode>('shared');
  const [title, setTitle] = useState('');
  const [languageA, setLanguageA] = useState<LanguageCode>('vi');
  const [languageB, setLanguageB] = useState<LanguageCode>('en');
  const [pickerTarget, setPickerTarget] = useState<'A' | 'B' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const sameLanguage = languageA === languageB;

  const handleSwap = () => {
    setLanguageA(languageB);
    setLanguageB(languageA);
  };

  const handleSelectLanguage = (code: LanguageCode) => {
    if (pickerTarget === 'A') {
      setLanguageA(code);
    } else if (pickerTarget === 'B') {
      setLanguageB(code);
    }
    setPickerTarget(null);
  };

  const handleCreate = async () => {
    if (sameLanguage || busy) return;
    setError('');
    setBusy(true);
    try {
      const room = await apiFetch<Room>('/rooms', {
        method: 'POST',
        body: {
          title: title.trim(),
          mode,
          language_a: languageA,
          language_b: languageB,
        },
      });
      router.replace(`/rooms/${room.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Có lỗi xảy ra. Vui lòng thử lại.';
      setError(localizeError(msg));
      setBusy(false);
    }
  };

  const selectedCode = pickerTarget === 'A' ? languageA : languageB;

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
            <Text style={styles.title}>{t('create.title')}</Text>
            <Text style={styles.intro}>{t('create.intro')}</Text>

            <Text style={styles.label}>{t('create.modeLabel')}</Text>
            <View style={styles.modeRow}>
              <Pressable
                onPress={() => setMode('shared')}
                disabled={busy}
                style={[styles.modeCard, mode === 'shared' && styles.modeCardActive]}
              >
                <View style={styles.modeHeader}>
                  <Smartphone
                    size={22}
                    color={mode === 'shared' ? colors.forest : colors.muted}
                  />
                  {mode === 'shared' ? (
                    <View style={styles.checkBadge}>
                      <Check size={13} color={colors.surface} />
                    </View>
                  ) : null}
                </View>
                <Text
                  style={[styles.modeTitle, mode === 'shared' && styles.modeTitleActive]}
                >
                  {t('create.shared')}
                </Text>
                <Text style={styles.modeHint}>{t('create.sharedHint')}</Text>
              </Pressable>

              <Pressable
                onPress={() => setMode('remote')}
                disabled={busy}
                style={[styles.modeCard, mode === 'remote' && styles.modeCardActive]}
              >
                <View style={styles.modeHeader}>
                  <UsersRound
                    size={22}
                    color={mode === 'remote' ? colors.forest : colors.muted}
                  />
                  {mode === 'remote' ? (
                    <View style={styles.checkBadge}>
                      <Check size={13} color={colors.surface} />
                    </View>
                  ) : null}
                </View>
                <Text
                  style={[styles.modeTitle, mode === 'remote' && styles.modeTitleActive]}
                >
                  {t('create.remote')}
                </Text>
                <Text style={styles.modeHint}>{t('create.remoteHint')}</Text>
              </Pressable>
            </View>

            <View style={styles.labelRow}>
              <Text style={styles.labelInline}>{t('create.roomName')}</Text>
              <Text style={styles.optional}>{t('create.optional')}</Text>
            </View>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder={t('create.roomNamePlaceholder')}
              placeholderTextColor={colors.mutedLight}
              maxLength={100}
              editable={!busy}
              style={styles.input}
            />

            <Text style={styles.label}>{t('create.languagePair')}</Text>
            <View style={styles.langPairRow}>
              <Pressable
                onPress={() => setPickerTarget('A')}
                disabled={busy}
                style={styles.langPickerBtn}
              >
                <Text style={styles.langSideLabel}>{t('create.personA')}</Text>
                <View style={styles.langValueRow}>
                  <Text style={styles.langValue} numberOfLines={1}>
                    {t(`common.language.${languageA}`)}
                  </Text>
                  <ChevronDown size={16} color={colors.muted} />
                </View>
              </Pressable>

              <Pressable
                onPress={handleSwap}
                disabled={busy}
                style={({ pressed }) => [
                  styles.swapBtn,
                  pressed && styles.swapBtnPressed,
                ]}
                hitSlop={6}
              >
                <ArrowLeftRight size={18} color={colors.forestPrimary} />
              </Pressable>

              <Pressable
                onPress={() => setPickerTarget('B')}
                disabled={busy}
                style={styles.langPickerBtn}
              >
                <Text style={styles.langSideLabel}>{t('create.personB')}</Text>
                <View style={styles.langValueRow}>
                  <Text style={styles.langValue} numberOfLines={1}>
                    {t(`common.language.${languageB}`)}
                  </Text>
                  <ChevronDown size={16} color={colors.muted} />
                </View>
              </Pressable>
            </View>

            {sameLanguage ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{t('create.differentLanguages')}</Text>
              </View>
            ) : null}

            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Pressable
              onPress={handleCreate}
              disabled={busy || sameLanguage}
              style={({ pressed }) => [
                styles.primaryBtn,
                pressed && !busy && !sameLanguage && styles.primaryBtnPressed,
                (busy || sameLanguage) && styles.disabledBtn,
              ]}
            >
              {busy ? (
                <ActivityIndicator color={colors.surface} />
              ) : (
                <>
                  <Text style={styles.primaryBtnText}>{t('create.submit')}</Text>
                  <ArrowRight size={19} color={colors.surface} />
                </>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal
        visible={pickerTarget !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {t('create.selectLanguage')} ·{' '}
                {pickerTarget === 'A' ? t('create.personA') : t('create.personB')}
              </Text>
              <Pressable onPress={() => setPickerTarget(null)} hitSlop={8}>
                <X size={21} color={colors.muted} />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              {LANGUAGE_CODES.map((code) => {
                const active = code === selectedCode;
                return (
                  <Pressable
                    key={code}
                    onPress={() => handleSelectLanguage(code)}
                    style={({ pressed }) => [
                      styles.langOption,
                      active && styles.langOptionActive,
                      pressed && styles.langOptionPressed,
                    ]}
                  >
                    <View>
                      <Text
                        style={[
                          styles.langOptionName,
                          active && styles.langOptionNameActive,
                        ]}
                      >
                        {t(`common.language.${code}`)}
                      </Text>
                      <Text style={styles.langOptionNative}>
                        {LANGUAGES[code].nativeName} ({LANGUAGES[code].short})
                      </Text>
                    </View>
                    {active ? <Check size={19} color={colors.forest} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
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
    paddingTop: 6,
    paddingBottom: 32,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  title: {
    fontSize: 23,
    fontWeight: '700',
    color: colors.ink,
  },
  intro: {
    fontSize: 14,
    lineHeight: 21,
    color: colors.muted,
    marginTop: 6,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkSoft,
    marginTop: 18,
    marginBottom: 8,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 18,
    marginBottom: 8,
  },
  labelInline: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkSoft,
  },
  optional: {
    fontSize: 12,
    color: colors.mutedLight,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  modeCard: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: 14,
    backgroundColor: colors.paper,
  },
  modeCardActive: {
    borderColor: colors.forest,
    backgroundColor: colors.jadeSoft,
  },
  modeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  checkBadge: {
    width: 20,
    height: 20,
    borderRadius: radius.pill,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    marginBottom: 4,
  },
  modeTitleActive: {
    color: colors.forest,
  },
  modeHint: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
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
  },
  langPairRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  langPickerBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  langSideLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.mutedLight,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  langValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  langValue: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.ink,
  },
  swapBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceWarm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapBtnPressed: {
    backgroundColor: colors.jadeSoft,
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
    marginTop: 22,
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
    opacity: 0.55,
  },
  primaryBtnText: {
    color: colors.surface,
    fontSize: 16,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(23, 63, 53, 0.4)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
    maxHeight: '72%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    marginBottom: 8,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.ink,
  },
  langOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 13,
    paddingHorizontal: 12,
    borderRadius: radius.md,
  },
  langOptionActive: {
    backgroundColor: colors.jadeSoft,
  },
  langOptionPressed: {
    opacity: 0.75,
  },
  langOptionName: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.ink,
  },
  langOptionNameActive: {
    color: colors.forest,
  },
  langOptionNative: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
});
