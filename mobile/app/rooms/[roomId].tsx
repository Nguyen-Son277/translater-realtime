import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  ArrowLeftRight,
  AudioLines,
  ChevronUp,
  FlipVertical2,
  Link2,
  RefreshCw,
  Send,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../src/auth';
import { FaceToFaceView } from '../../src/components/FaceToFaceView';
import { InviteModal } from '../../src/components/InviteModal';
import { MicWaveButton } from '../../src/components/MicWaveButton';
import { LANGUAGES } from '../../src/config';
import { useI18n } from '../../src/i18n';
import { buildConversationView, computePeerInfo } from '../../src/roomState';
import { colors, radius } from '../../src/theme';
import type { MessageItem, PartialCaption, Room, SpeakerSide } from '../../src/types';
import { useMicrophone } from '../../src/useMicrophone';
import { useRoom } from '../../src/useRoom';

interface MessageCardProps {
  message: MessageItem;
  room: Room;
  formatLocale: string;
  onRetry: (id: string) => Promise<void>;
  onAssign: (id: string, speaker: SpeakerSide) => Promise<void>;
}

function MessageCard({
  message,
  room,
  formatLocale,
  onRetry,
  onAssign,
}: MessageCardProps) {
  const { t, localizeError } = useI18n();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const runAction = async (cb: () => Promise<void>) => {
    setBusy(true);
    setActionError('');
    try {
      await cb();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Có lỗi xảy ra. Vui lòng thử lại.';
      setActionError(localizeError(msg));
    } finally {
      setBusy(false);
    }
  };

  const isShared = room.mode === 'shared';
  const isSideB = message.speaker === 'B';
  const isMine = !isShared && message.speaker === room.side;
  const member = room.members.find((m) => m.side === message.speaker);
  const memberName = member?.name || member?.username;

  const speakerLabel = message.speaker
    ? t('room.speakerLabel', { speaker: message.speaker }) +
      (!isShared && memberName ? ` · ${memberName}` : '')
    : t('room.unknownSpeaker');

  const otherSide: SpeakerSide = message.speaker === 'A' ? 'B' : 'A';
  const canSwap =
    isShared &&
    Boolean(message.speaker) &&
    (message.status === 'translated' || message.status === 'error');

  const timeLabel = useMemo(() => {
    try {
      return new Date(message.created_at).toLocaleTimeString(formatLocale, {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }, [formatLocale, message.created_at]);

  const targetShort = message.target_language
    ? LANGUAGES[message.target_language]?.short
    : '';
  const sourceShort = message.source_language
    ? LANGUAGES[message.source_language]?.short
    : '';

  const highlightTranslation = !isShared && !isMine && Boolean(message.translation);

  return (
    <View
      style={[
        styles.msgCard,
        isSideB ? styles.msgCardB : styles.msgCardA,
        !isShared && isMine && styles.msgCardMine,
      ]}
    >
      <View style={styles.msgHeader}>
        <Text
          style={[
            styles.msgSpeaker,
            isSideB ? styles.msgSpeakerB : styles.msgSpeakerA,
          ]}
        >
          {speakerLabel}
        </Text>
        <Text style={styles.msgTime}>{timeLabel}</Text>
      </View>

      {highlightTranslation ? (
        <>
          <Text style={styles.msgPrimary}>{message.translation}</Text>
          <View style={styles.msgSubBlock}>
            {sourceShort ? <Text style={styles.langTag}>{sourceShort}</Text> : null}
            <Text style={styles.msgSecondary}>{message.text}</Text>
          </View>
        </>
      ) : (
        <>
          <Text style={styles.msgPrimary}>{message.text}</Text>
          {message.translation ? (
            <View style={styles.msgTranslationBlock}>
              <Text style={styles.langTag}>
                {message.status === 'pending'
                  ? `${t('room.translating')} · ${targetShort}`
                  : targetShort}
              </Text>
              <Text style={styles.msgTranslated}>{message.translation}</Text>
            </View>
          ) : message.status === 'pending' ? (
            <View style={styles.pendingRow}>
              <ActivityIndicator size="small" color={colors.jade} />
              <Text style={styles.pendingText}>{t('room.translating')}</Text>
            </View>
          ) : null}
        </>
      )}

      {message.status === 'error' ? (
        <View style={styles.msgErrorBox}>
          <Text style={styles.msgErrorText}>
            {localizeError(message.error_code) || t('room.translateErrorFallback')}
          </Text>
          <Pressable
            onPress={() => void runAction(() => onRetry(message.id))}
            disabled={busy}
            style={styles.inlineActionBtn}
          >
            <RefreshCw size={13} color={colors.forestPrimary} />
            <Text style={styles.inlineActionText}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      ) : null}

      {message.status === 'needs_speaker' && isShared ? (
        <View style={styles.assignRow}>
          <Text style={styles.assignPrompt}>{t('room.chooseSpeaker')}</Text>
          <View style={styles.assignBtns}>
            <Pressable
              onPress={() => void runAction(() => onAssign(message.id, 'A'))}
              disabled={busy}
              style={styles.chipBtn}
            >
              <Text style={styles.chipBtnText}>
                A · {LANGUAGES[room.language_a]?.short}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void runAction(() => onAssign(message.id, 'B'))}
              disabled={busy}
              style={styles.chipBtn}
            >
              <Text style={styles.chipBtnText}>
                B · {LANGUAGES[room.language_b]?.short}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {canSwap ? (
        <Pressable
          onPress={() => void runAction(() => onAssign(message.id, otherSide))}
          disabled={busy}
          style={styles.swapSpeakerBtn}
        >
          <ArrowLeftRight size={13} color={colors.muted} />
          <Text style={styles.swapSpeakerText}>
            {t('room.swapSpeaker', { side: otherSide })}
          </Text>
        </Pressable>
      ) : null}

      {actionError ? <Text style={styles.actionError}>{actionError}</Text> : null}
    </View>
  );
}

export default function RoomScreen() {
  const params = useLocalSearchParams<{ roomId: string }>();
  const roomId = Array.isArray(params.roomId) ? params.roomId[0] : params.roomId || '';
  const router = useRouter();
  const { t, formatLocale, localizeError } = useI18n();
  const { config, refreshConfig } = useAuth();

  const [draftText, setDraftText] = useState('');
  const [sharedSpeaker, setSharedSpeaker] = useState<SpeakerSide>('A');
  const [faceToFace, setFaceToFace] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState('');

  const listRef = useRef<FlatList<MessageItem> | null>(null);
  const nearBottomRef = useRef(true);
  const micEventHandlerRef = useRef<((event: Record<string, unknown>) => void) | null>(null);

  const handleRoomEvent = useCallback(
    (event: Record<string, unknown>) => {
      if (event.type === 'room.deleted') {
        router.replace('/(tabs)');
      }
      micEventHandlerRef.current?.(event);
    },
    [router],
  );

  const state = useRoom(roomId, handleRoomEvent);
  const {
    room,
    connection,
    error,
    hasMore,
    loadOlder,
    sendText,
    retryMessage,
    assignSpeaker,
    createInvite,
    send,
    sendAudio,
    reconnect,
  } = state;

  const microphone = useMicrophone({ roomId, send, sendAudio, reconnect });
  micEventHandlerRef.current = microphone.handleEvent;
  const { mic, level, notice, setNotice, start: startMic, stop: stopMic } = microphone;

  // Poll /api/config while ASR is still warming up so the mic unlocks automatically.
  useEffect(() => {
    void refreshConfig();
  }, [connection, refreshConfig]);

  useEffect(() => {
    if (config?.speech !== 'loading') return undefined;
    const timer = setInterval(() => {
      void refreshConfig();
    }, 3000);
    return () => clearInterval(timer);
  }, [config?.speech, refreshConfig]);

  const conversation = useMemo(
    () => buildConversationView(state.messages, state.partials, state.progress),
    [state.messages, state.partials, state.progress],
  );

  const activePartials = useMemo<PartialCaption[]>(
    () => Object.values(conversation.partials),
    [conversation.partials],
  );

  const lastMessage = conversation.messages[conversation.messages.length - 1];
  useEffect(() => {
    if (!faceToFace && nearBottomRef.current && conversation.messages.length > 0) {
      const timer = setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 60);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [faceToFace, conversation.messages.length, lastMessage?.id, lastMessage?.version]);

  const toggleMic = useCallback(() => {
    if (mic === 'listening') {
      void stopMic();
    } else if (mic === 'idle') {
      void startMic();
    }
  }, [mic, startMic, stopMic]);

  const toggleFaceToFace = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    setFaceToFace((prev) => !prev);
  }, []);

  const handleLoadOlder = async () => {
    if (loadingOlder) return;
    setLoadingOlder(true);
    try {
      await loadOlder();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Có lỗi xảy ra. Vui lòng thử lại.';
      setSendError(localizeError(msg));
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleOpenInvite = async () => {
    setInviteOpen(true);
    setInviteLoading(true);
    setInviteError('');
    setInviteToken(null);
    try {
      const res = await createInvite();
      setInviteToken(res.token);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Có lỗi xảy ra. Vui lòng thử lại.';
      setInviteError(msg);
    } finally {
      setInviteLoading(false);
    }
  };

  const handleSend = async () => {
    if (!room || sending) return;
    const text = draftText.trim();
    if (!text) return;
    setSending(true);
    setSendError('');
    try {
      await sendText(text, room.mode === 'shared' ? sharedSpeaker : undefined);
      setDraftText('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Có lỗi xảy ra. Vui lòng thử lại.';
      setSendError(localizeError(msg));
    } finally {
      setSending(false);
    }
  };

  if (error) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.centerState}>
          <Text style={styles.centerError}>{localizeError(error)}</Text>
          <Pressable
            onPress={() => router.replace('/(tabs)')}
            style={styles.backHomeBtn}
          >
            <Text style={styles.backHomeBtnText}>{t('common.back')}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (!room) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.forest} />
          <Text style={styles.centerLoading}>{t('room.opening')}</Text>
        </View>
      </SafeAreaView>
    );
  }

  const peer = computePeerInfo(room, state.presence, connection);
  const canSpeak = peer.connected && config?.speech === 'ready';
  const canInvite = !peer.shared && room.side === 'A' && room.members.length < 2;

  if (peer.shared && faceToFace) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <FaceToFaceView
          room={room}
          messages={conversation.messages}
          partials={activePartials}
          connected={peer.connected}
          canSpeak={canSpeak}
          speechStatus={config?.speech}
          mic={mic}
          level={level}
          notice={notice}
          onDismissNotice={() => setNotice('')}
          onToggleMic={toggleMic}
          onExit={toggleFaceToFace}
          onRetry={retryMessage}
          onAssign={assignSpeaker}
        />
      </SafeAreaView>
    );
  }

  const micHint =
    mic === 'listening'
      ? t('room.micListening')
      : config?.speech === 'loading'
        ? t('room.speechPreparing')
        : config?.speech === 'disabled' || config?.speech === 'error'
          ? t('room.speechUnavailable')
          : t('room.speechPrompt');

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.header}>
          <Pressable
            onPress={() => router.replace('/(tabs)')}
            style={styles.headerBack}
            hitSlop={8}
          >
            <ArrowLeft size={21} color={colors.ink} />
          </Pressable>

          <View style={styles.headerCenter}>
            <Text style={styles.roomTitle} numberOfLines={1}>
              {room.title}
            </Text>
            <Text style={styles.roomSubtitle} numberOfLines={1}>
              {LANGUAGES[room.language_a]?.short} ⇄ {LANGUAGES[room.language_b]?.short} ·{' '}
              {peer.shared
                ? t('room.oneSharedDevice')
                : t('room.youArePerson', { side: room.side })}
            </Text>
          </View>

          <View style={styles.headerRight}>
            <View
              style={[
                styles.connPill,
                peer.connected ? styles.connPillOnline : styles.connPillOffline,
              ]}
            >
              {peer.connected ? (
                <View style={styles.connDot} />
              ) : (
                <WifiOff size={12} color={colors.warning} />
              )}
              <Text
                style={[
                  styles.connText,
                  peer.connected ? styles.connTextOnline : styles.connTextOffline,
                ]}
              >
                {peer.connected ? t('room.connected') : t('room.reconnecting')}
              </Text>
            </View>

            {peer.shared ? (
              <Pressable
                onPress={toggleFaceToFace}
                style={({ pressed }) => [
                  styles.faceBtn,
                  pressed && styles.faceBtnPressed,
                ]}
                accessibilityLabel={t('room.faceToFace')}
              >
                <FlipVertical2 size={15} color={colors.forestPrimary} />
                <Text style={styles.faceBtnText}>180°</Text>
              </Pressable>
            ) : canInvite ? (
              <Pressable
                onPress={() => void handleOpenInvite()}
                style={({ pressed }) => [
                  styles.inviteBtn,
                  pressed && styles.inviteBtnPressed,
                ]}
              >
                <Link2 size={14} color={colors.surface} />
                <Text style={styles.inviteBtnText}>{t('room.inviteBtn')}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {!peer.connected ? (
          <View style={styles.bannerWarn}>
            <WifiOff size={14} color={colors.warning} />
            <Text style={styles.bannerWarnText}>{t('room.disconnectedBanner')}</Text>
          </View>
        ) : null}

        {config && !config.translation_configured ? (
          <View style={styles.bannerWarn}>
            <Text style={styles.bannerWarnText}>
              {t('room.translationNotConfigured')}
            </Text>
          </View>
        ) : null}

        {!peer.shared ? (
          <View style={styles.peerBar}>
            <View style={styles.peerStatusLeft}>
              <View
                style={[
                  styles.peerDot,
                  peer.statusKey === 'room.peerOnline' ||
                  peer.statusKey === 'room.peerRecording'
                    ? styles.peerDotOnline
                    : styles.peerDotOffline,
                ]}
              />
              <Text style={styles.peerName} numberOfLines={1}>
                {peer.otherMember?.name ||
                  peer.otherMember?.username ||
                  t('room.peerDefault')}
                : <Text style={styles.peerStatusValue}>{t(peer.statusKey)}</Text>
              </Text>
            </View>
            {room.members.length >= 2 ? (
              <Text style={styles.memberBadge}>{t('room.twoPeople')}</Text>
            ) : null}
          </View>
        ) : null}

        {!peer.shared && room.members.length < 2 ? (
          <View style={styles.bannerInfo}>
            <Text style={styles.bannerInfoText}>{t('room.waitingPeerBanner')}</Text>
          </View>
        ) : null}

        <FlatList
          ref={listRef}
          data={conversation.messages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[
            styles.feedContent,
            conversation.messages.length === 0 && styles.feedEmpty,
          ]}
          onScroll={(e) => {
            const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
            nearBottomRef.current =
              contentSize.height - contentOffset.y - layoutMeasurement.height < 90;
          }}
          scrollEventThrottle={100}
          ListHeaderComponent={
            hasMore ? (
              <Pressable
                onPress={() => void handleLoadOlder()}
                disabled={loadingOlder}
                style={styles.loadOlderBtn}
              >
                <ChevronUp size={15} color={colors.forestPrimary} />
                <Text style={styles.loadOlderText}>
                  {loadingOlder ? t('room.loadingOlder') : t('room.loadOlder')}
                </Text>
              </Pressable>
            ) : undefined
          }
          ListEmptyComponent={
            activePartials.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>{t('room.emptyTitle')}</Text>
                <Text style={styles.emptyHint}>{t('room.emptyHint')}</Text>
              </View>
            ) : undefined
          }
          renderItem={({ item }) => (
            <MessageCard
              message={item}
              room={room}
              formatLocale={formatLocale}
              onRetry={retryMessage}
              onAssign={assignSpeaker}
            />
          )}
        />

        {activePartials.length > 0 ? (
          <View style={styles.liveBox}>
            {activePartials.map((partial, idx) => {
              const targetLang =
                partial.speaker === 'A' ? room.language_b : room.language_a;
              return (
                <View
                  key={partial.turn_id || partial.segment_id || String(idx)}
                  style={styles.partialItem}
                >
                  <View style={styles.partialHeader}>
                    <AudioLines size={14} color={colors.jade} />
                    <Text style={styles.partialLabel}>
                      {partial.speaker
                        ? `${t('room.speakerLabel', { speaker: partial.speaker })} · `
                        : ''}
                      {partial.phase === 'finalizing'
                        ? t('room.finalizing')
                        : t('room.listening')}
                    </Text>
                  </View>
                  {partial.text ? (
                    <Text style={styles.partialText}>{partial.text}</Text>
                  ) : null}
                  {partial.translation ? (
                    <View style={styles.partialTransBox}>
                      <Text style={styles.partialTransTag}>
                        {partial.streaming ? t('room.translating') : t('room.draft')} ·{' '}
                        {LANGUAGES[targetLang]?.short}
                      </Text>
                      <Text style={styles.partialTransText}>
                        {partial.translation}
                      </Text>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}

        {notice ? (
          <View style={styles.noticeBanner}>
            <Text style={styles.noticeText}>{localizeError(notice)}</Text>
            <Pressable onPress={() => setNotice('')} hitSlop={8}>
              <X size={16} color={colors.warning} />
            </Pressable>
          </View>
        ) : null}

        <View style={styles.composerWrap}>
          {sendError ? <Text style={styles.composerError}>{sendError}</Text> : null}

          <View style={styles.micBar}>
            <MicWaveButton
              mic={mic}
              level={level}
              canSpeak={canSpeak}
              onPress={toggleMic}
            />
            <View style={styles.micMetaRow}>
              <ShieldCheck size={13} color={colors.mutedLight} />
              <Text style={styles.micMetaText} numberOfLines={1}>
                {micHint}
              </Text>
            </View>
          </View>

          {peer.shared ? (
            <View style={styles.speakerSwitchRow}>
              <Text style={styles.speakerSwitchLabel}>{t('room.speakingAs')}</Text>
              <View style={styles.speakerPills}>
                <Pressable
                  onPress={() => setSharedSpeaker('A')}
                  style={[
                    styles.speakerPill,
                    sharedSpeaker === 'A' && styles.speakerPillActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.speakerPillText,
                      sharedSpeaker === 'A' && styles.speakerPillTextActive,
                    ]}
                  >
                    A · {LANGUAGES[room.language_a]?.short}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setSharedSpeaker('B')}
                  style={[
                    styles.speakerPill,
                    sharedSpeaker === 'B' && styles.speakerPillActiveB,
                  ]}
                >
                  <Text
                    style={[
                      styles.speakerPillText,
                      sharedSpeaker === 'B' && styles.speakerPillTextActiveB,
                    ]}
                  >
                    B · {LANGUAGES[room.language_b]?.short}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          <View style={styles.inputRow}>
            <TextInput
              value={draftText}
              onChangeText={setDraftText}
              placeholder={t('room.inputPlaceholder')}
              placeholderTextColor={colors.mutedLight}
              multiline
              maxLength={4000}
              editable={!sending}
              style={styles.textInput}
            />

            <Pressable
              onPress={() => void handleSend()}
              disabled={sending || !draftText.trim()}
              style={({ pressed }) => [
                styles.sendBtn,
                pressed && styles.sendBtnPressed,
                (sending || !draftText.trim()) && styles.sendBtnDisabled,
              ]}
            >
              {sending ? (
                <ActivityIndicator size="small" color={colors.surface} />
              ) : (
                <Send size={18} color={colors.surface} />
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      <InviteModal
        visible={inviteOpen}
        loading={inviteLoading}
        token={inviteToken}
        error={inviteError}
        onClose={() => setInviteOpen(false)}
      />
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
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 14,
  },
  centerLoading: {
    fontSize: 15,
    color: colors.muted,
  },
  centerError: {
    fontSize: 16,
    color: colors.dangerText,
    textAlign: 'center',
    lineHeight: 23,
  },
  backHomeBtn: {
    backgroundColor: colors.forestPrimary,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  backHomeBtnText: {
    color: colors.surface,
    fontWeight: '700',
    fontSize: 15,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.surfaceTint,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  headerBack: {
    padding: 4,
  },
  headerCenter: {
    flex: 1,
    minWidth: 0,
  },
  roomTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  roomSubtitle: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  connPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  connPillOnline: {
    backgroundColor: colors.successBg,
  },
  connPillOffline: {
    backgroundColor: colors.warningBg,
  },
  connDot: {
    width: 7,
    height: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.jade,
  },
  connText: {
    fontSize: 11,
    fontWeight: '700',
  },
  connTextOnline: {
    color: colors.success,
  },
  connTextOffline: {
    color: colors.warning,
  },
  faceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.jadeSoft,
    borderWidth: 1,
    borderColor: '#BFE4D9',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  faceBtnPressed: {
    opacity: 0.75,
  },
  faceBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.forest,
  },
  inviteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.forestPrimary,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  inviteBtnPressed: {
    backgroundColor: colors.forestPressed,
  },
  inviteBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.surface,
  },
  bannerWarn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.warningBg,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  bannerWarnText: {
    flex: 1,
    fontSize: 13,
    color: colors.warning,
    fontWeight: '500',
  },
  bannerInfo: {
    backgroundColor: colors.jadeSoft,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  bannerInfoText: {
    fontSize: 13,
    color: colors.forest,
    fontWeight: '500',
  },
  peerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.surfaceWarm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  peerStatusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
  },
  peerDot: {
    width: 8,
    height: 8,
    borderRadius: radius.pill,
  },
  peerDotOnline: {
    backgroundColor: colors.jade,
  },
  peerDotOffline: {
    backgroundColor: colors.mutedLight,
  },
  peerName: {
    fontSize: 13,
    color: colors.muted,
    flex: 1,
  },
  peerStatusValue: {
    fontWeight: '700',
    color: colors.ink,
  },
  memberBadge: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
  },
  feedContent: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 10,
  },
  feedEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  loadOlderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 7,
    marginBottom: 8,
  },
  loadOlderText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.forestPrimary,
  },
  emptyBox: {
    alignItems: 'center',
    paddingHorizontal: 28,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
  },
  emptyHint: {
    fontSize: 14,
    lineHeight: 21,
    color: colors.muted,
    textAlign: 'center',
    marginTop: 6,
  },
  msgCard: {
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
  },
  msgCardA: {
    backgroundColor: colors.surface,
    borderColor: colors.borderSoft,
  },
  msgCardB: {
    backgroundColor: '#FAF7FD',
    borderColor: '#E4DCEF',
  },
  msgCardMine: {
    borderColor: '#C9DFD6',
    backgroundColor: '#F3FAF7',
  },
  msgHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  msgSpeaker: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  msgSpeakerA: {
    color: colors.forestPrimary,
  },
  msgSpeakerB: {
    color: colors.remoteBadgeText,
  },
  msgTime: {
    fontSize: 11,
    color: colors.mutedLight,
  },
  msgPrimary: {
    fontSize: 16,
    lineHeight: 23,
    color: colors.ink,
    fontWeight: '500',
  },
  msgSubBlock: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
    gap: 3,
  },
  msgSecondary: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
  },
  msgTranslationBlock: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
    gap: 3,
  },
  langTag: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: colors.jade,
    textTransform: 'uppercase',
  },
  msgTranslated: {
    fontSize: 16,
    lineHeight: 23,
    color: colors.forest,
    fontWeight: '600',
  },
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  pendingText: {
    fontSize: 13,
    color: colors.muted,
  },
  msgErrorBox: {
    marginTop: 10,
    backgroundColor: colors.dangerBg,
    borderRadius: radius.sm,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  msgErrorText: {
    flex: 1,
    fontSize: 13,
    color: colors.dangerText,
  },
  inlineActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  inlineActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.forestPrimary,
  },
  assignRow: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
    gap: 8,
  },
  assignPrompt: {
    fontSize: 13,
    color: colors.muted,
    fontWeight: '600',
  },
  assignBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  chipBtn: {
    backgroundColor: colors.jadeSoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  chipBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.forest,
  },
  swapSpeakerBtn: {
    marginTop: 8,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
  },
  swapSpeakerText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
  },
  actionError: {
    marginTop: 6,
    fontSize: 12,
    color: colors.dangerText,
  },
  liveBox: {
    marginHorizontal: 14,
    marginBottom: 8,
    backgroundColor: '#EFF7F4',
    borderWidth: 1,
    borderColor: '#C5E4DA',
    borderRadius: radius.lg,
    padding: 12,
    gap: 8,
  },
  partialItem: {
    gap: 4,
  },
  partialHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  partialLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.forest,
  },
  partialText: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.ink,
  },
  partialTransBox: {
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#D6ECE4',
  },
  partialTransTag: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.jade,
  },
  partialTransText: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.forest,
    fontWeight: '600',
    marginTop: 2,
  },
  noticeBanner: {
    marginHorizontal: 12,
    marginBottom: 8,
    backgroundColor: colors.warningBg,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  noticeText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    color: colors.warning,
    fontWeight: '500',
  },
  composerWrap: {
    backgroundColor: colors.surfaceTint,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
  },
  composerError: {
    fontSize: 12,
    color: colors.dangerText,
    paddingHorizontal: 4,
  },
  micBar: {
    alignItems: 'center',
    gap: 6,
  },
  micMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  micMetaText: {
    fontSize: 12,
    color: colors.muted,
  },
  speakerSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  speakerSwitchLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
  },
  speakerPills: {
    flexDirection: 'row',
    gap: 6,
  },
  speakerPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.tabBg,
  },
  speakerPillActive: {
    backgroundColor: colors.forestPrimary,
  },
  speakerPillActiveB: {
    backgroundColor: colors.remoteBadgeText,
  },
  speakerPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.muted,
  },
  speakerPillTextActive: {
    color: colors.surface,
  },
  speakerPillTextActiveB: {
    color: colors.surface,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  textInput: {
    flex: 1,
    minHeight: 42,
    maxHeight: 100,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 15,
    color: colors.ink,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    backgroundColor: colors.forestPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnPressed: {
    backgroundColor: colors.forestPressed,
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
});
