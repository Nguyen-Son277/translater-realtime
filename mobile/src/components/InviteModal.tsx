import * as Clipboard from 'expo-clipboard';
import { Check, Copy, Share2, X } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { API_BASE_URL } from '../config';
import { useI18n } from '../i18n';
import { colors, radius } from '../theme';

interface InviteModalProps {
  visible: boolean;
  loading: boolean;
  token: string | null;
  error: string;
  onClose: () => void;
}

export function InviteModal({
  visible,
  loading,
  token,
  error,
  onClose,
}: InviteModalProps) {
  const { t, localizeError } = useI18n();
  const [copied, setCopied] = useState(false);

  const inviteUrl = token ? `${API_BASE_URL}/join#token=${token}` : '';

  useEffect(() => {
    if (!visible) setCopied(false);
  }, [visible]);

  const handleCopy = async () => {
    if (!inviteUrl) return;
    await Clipboard.setStringAsync(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleShare = async () => {
    if (!inviteUrl) return;
    try {
      await Share.share({
        message: t('invite.shareMessage', { url: inviteUrl }),
        url: inviteUrl,
      });
    } catch {
      // User dismissed native share sheet.
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>{t('invite.title')}</Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <X size={22} color={colors.muted} />
            </Pressable>
          </View>

          {loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="large" color={colors.forest} />
              <Text style={styles.loadingText}>{t('invite.creating')}</Text>
            </View>
          ) : error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{localizeError(error)}</Text>
            </View>
          ) : inviteUrl ? (
            <>
              <Text style={styles.intro}>{t('invite.intro')}</Text>
              <View style={styles.qrFrame}>
                <QRCode
                  value={inviteUrl}
                  size={196}
                  backgroundColor="#FFFFFF"
                  color={colors.forest}
                />
              </View>

              <View style={styles.linkBox}>
                <Text style={styles.linkText} numberOfLines={2} selectable>
                  {inviteUrl}
                </Text>
              </View>

              <View style={styles.actionsRow}>
                <Pressable
                  onPress={() => void handleCopy()}
                  style={({ pressed }) => [
                    styles.secondaryBtn,
                    pressed && styles.secondaryBtnPressed,
                  ]}
                >
                  {copied ? (
                    <Check size={17} color={colors.success} />
                  ) : (
                    <Copy size={17} color={colors.forestPrimary} />
                  )}
                  <Text
                    style={[
                      styles.secondaryBtnText,
                      copied && styles.copiedText,
                    ]}
                  >
                    {copied ? t('invite.copied') : t('invite.copy')}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => void handleShare()}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    pressed && styles.primaryBtnPressed,
                  ]}
                >
                  <Share2 size={17} color={colors.surface} />
                  <Text style={styles.primaryBtnText}>{t('invite.share')}</Text>
                </Pressable>
              </View>

              <Text style={styles.footnote}>{t('invite.footnote')}</Text>
            </>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(23, 63, 53, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 32,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.ink,
  },
  loadingBox: {
    alignItems: 'center',
    paddingVertical: 40,
    gap: 12,
  },
  loadingText: {
    fontSize: 14,
    color: colors.muted,
  },
  errorBox: {
    backgroundColor: colors.dangerBg,
    borderRadius: radius.md,
    padding: 14,
    marginVertical: 12,
  },
  errorText: {
    fontSize: 14,
    color: colors.dangerText,
  },
  intro: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
    marginBottom: 16,
  },
  qrFrame: {
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    marginBottom: 16,
  },
  linkBox: {
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  linkText: {
    fontSize: 13,
    color: colors.inkSoft,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 13,
  },
  secondaryBtnPressed: {
    backgroundColor: colors.surfaceWarm,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.forestPrimary,
  },
  copiedText: {
    color: colors.success,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.forestPrimary,
    borderRadius: radius.md,
    paddingVertical: 13,
  },
  primaryBtnPressed: {
    backgroundColor: colors.forestPressed,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.surface,
  },
  footnote: {
    marginTop: 14,
    textAlign: 'center',
    fontSize: 12,
    color: colors.mutedLight,
  },
});
