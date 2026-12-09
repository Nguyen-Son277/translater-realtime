import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
} from 'expo-camera';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Flashlight,
  Link2,
  QrCode,
  RefreshCw,
} from 'lucide-react-native';
import React, { useRef, useState } from 'react';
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

type JoinTab = 'scan' | 'paste';

export default function JoinScreen() {
  const { t, localizeError } = useI18n();
  const { joinWithInvite } = useAuth();
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();

  const [tab, setTab] = useState<JoinTab>('scan');
  const [input, setInput] = useState('');
  const [torch, setTorch] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const scanLockRef = useRef(false);

  const submitToken = async (rawValue: string) => {
    setError('');
    const token = extractInviteToken(rawValue);
    if (!token) {
      setError(t('join.emptyToken'));
      return;
    }

    setBusy(true);
    try {
      const room = await joinWithInvite(token);
      router.replace(`/rooms/${room.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Có lỗi xảy ra. Vui lòng thử lại.';
      setError(localizeError(msg));
    } finally {
      setBusy(false);
    }
  };

  const handleBarcodeScanned = (result: BarcodeScanningResult) => {
    if (scanLockRef.current || busy) return;
    scanLockRef.current = true;
    setScanned(true);
    void submitToken(result.data);
  };

  const resetScanner = () => {
    scanLockRef.current = false;
    setScanned(false);
    setError('');
  };

  const switchTab = (next: JoinTab) => {
    setTab(next);
    setError('');
    if (next === 'scan') {
      scanLockRef.current = false;
      setScanned(false);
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

        <View style={styles.tabWrap}>
          <View style={styles.segment}>
            <Pressable
              onPress={() => switchTab('scan')}
              style={[styles.segmentBtn, tab === 'scan' && styles.segmentBtnActive]}
            >
              <QrCode
                size={16}
                color={tab === 'scan' ? colors.forest : colors.muted}
              />
              <Text
                style={[styles.segmentText, tab === 'scan' && styles.segmentTextActive]}
              >
                {t('join.tabScan')}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => switchTab('paste')}
              style={[styles.segmentBtn, tab === 'paste' && styles.segmentBtnActive]}
            >
              <Link2
                size={16}
                color={tab === 'paste' ? colors.forest : colors.muted}
              />
              <Text
                style={[styles.segmentText, tab === 'paste' && styles.segmentTextActive]}
              >
                {t('join.tabPaste')}
              </Text>
            </Pressable>
          </View>
        </View>

        {tab === 'scan' ? (
          <View style={styles.scanContainer}>
            {!permission ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="large" color={colors.forest} />
              </View>
            ) : !permission.granted ? (
              <View style={styles.permissionCard}>
                <View style={styles.iconCircle}>
                  <Camera size={26} color={colors.forest} />
                </View>
                <Text style={styles.title}>{t('join.cameraTitle')}</Text>
                <Text style={styles.intro}>
                  {permission.canAskAgain ? t('join.cameraBody') : t('join.cameraDenied')}
                </Text>
                {permission.canAskAgain ? (
                  <Pressable
                    onPress={() => void requestPermission()}
                    style={({ pressed }) => [
                      styles.primaryBtn,
                      pressed && styles.primaryBtnPressed,
                    ]}
                  >
                    <Camera size={18} color={colors.surface} />
                    <Text style={styles.primaryBtnText}>{t('join.grantCamera')}</Text>
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={() => switchTab('paste')}
                    style={({ pressed }) => [
                      styles.primaryBtn,
                      pressed && styles.primaryBtnPressed,
                    ]}
                  >
                    <Link2 size={18} color={colors.surface} />
                    <Text style={styles.primaryBtnText}>{t('join.tabPaste')}</Text>
                  </Pressable>
                )}
              </View>
            ) : (
              <View style={styles.cameraCard}>
                <View style={styles.cameraViewport}>
                  <CameraView
                    style={StyleSheet.absoluteFill}
                    facing="back"
                    enableTorch={torch}
                    barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                    onBarcodeScanned={scanned || busy ? undefined : handleBarcodeScanned}
                  />
                  <View style={styles.reticleOverlay} pointerEvents="none">
                    <View style={styles.reticleFrame} />
                  </View>

                  <Pressable
                    onPress={() => setTorch((prev) => !prev)}
                    style={[styles.torchBtn, torch && styles.torchBtnActive]}
                  >
                    <Flashlight
                      size={17}
                      color={torch ? colors.forest : colors.surface}
                    />
                    <Text
                      style={[
                        styles.torchBtnText,
                        torch && styles.torchBtnTextActive,
                      ]}
                    >
                      {torch ? t('join.torchOn') : t('join.torchOff')}
                    </Text>
                  </Pressable>

                  {busy ? (
                    <View style={styles.busyOverlay}>
                      <ActivityIndicator size="large" color={colors.surface} />
                      <Text style={styles.busyOverlayText}>{t('join.scanning')}</Text>
                    </View>
                  ) : null}
                </View>

                <Text style={styles.scanHint}>{t('join.scanInstruction')}</Text>

                {error ? (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                {scanned && !busy ? (
                  <Pressable
                    onPress={resetScanner}
                    style={({ pressed }) => [
                      styles.retryScanBtn,
                      pressed && styles.primaryBtnPressed,
                    ]}
                  >
                    <RefreshCw size={17} color={colors.surface} />
                    <Text style={styles.primaryBtnText}>{t('join.scanAgain')}</Text>
                  </Pressable>
                ) : null}
              </View>
            )}
          </View>
        ) : (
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
                onPress={() => void submitToken(input)}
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
            </View>
          </ScrollView>
        )}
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
  tabWrap: {
    paddingHorizontal: 20,
    marginBottom: 14,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.tabBg,
    borderRadius: radius.md,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.sm,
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
  scanContainer: {
    flex: 1,
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 22,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  cameraCard: {
    flex: 1,
  },
  cameraViewport: {
    flex: 1,
    minHeight: 320,
    maxHeight: 440,
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: '#0E241E',
    position: 'relative',
  },
  reticleOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reticleFrame: {
    width: 220,
    height: 220,
    borderRadius: radius.xl,
    borderWidth: 3,
    borderColor: colors.jade,
    backgroundColor: 'transparent',
  },
  torchBtn: {
    position: 'absolute',
    bottom: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15, 36, 30, 0.72)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  torchBtnActive: {
    backgroundColor: colors.jadeSoft,
  },
  torchBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.surface,
  },
  torchBtnTextActive: {
    color: colors.forest,
  },
  busyOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(15, 36, 30, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  busyOverlayText: {
    color: colors.surface,
    fontSize: 16,
    fontWeight: '600',
  },
  scanHint: {
    marginTop: 14,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
  },
  retryScanBtn: {
    marginTop: 14,
    backgroundColor: colors.forestPrimary,
    borderRadius: radius.md,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  scroll: {
    paddingHorizontal: 20,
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
    fontSize: 22,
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
});
