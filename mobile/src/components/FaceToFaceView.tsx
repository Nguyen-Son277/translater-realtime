import {
  AudioLines,
  Minimize2,
  RefreshCw,
  WifiOff,
  X,
} from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LANGUAGES } from '../config';
import { useI18n } from '../i18n';
import { colors, radius } from '../theme';
import type { MessageItem, PartialCaption, Room, SpeakerSide } from '../types';
import type { MicState } from '../useMicrophone';
import { MicWaveButton } from './MicWaveButton';

interface SidePanelProps {
  side: SpeakerSide;
  rotated: boolean;
  room: Room;
  messages: MessageItem[];
  partials: PartialCaption[];
  onRetry: (id: string) => Promise<void>;
  onAssign: (id: string, speaker: SpeakerSide) => Promise<void>;
}

function SidePanel({
  side,
  rotated,
  room,
  messages,
  partials,
  onRetry,
  onAssign,
}: SidePanelProps) {
  const { t, localizeError } = useI18n();
  const listRef = useRef<FlatList<MessageItem> | null>(null);
  const myLang = side === 'A' ? room.language_a : room.language_b;
  const lastMsg = messages[messages.length - 1];

  useEffect(() => {
    if (messages.length > 0) {
      const timer = setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 60);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [messages.length, lastMsg?.id, lastMsg?.version]);

  return (
    <View
      style={[
        styles.halfPanel,
        side === 'B' ? styles.halfPanelB : styles.halfPanelA,
        rotated && styles.rotated,
      ]}
    >
      <View style={styles.halfHeader}>
        <View
          style={[
            styles.sidePill,
            side === 'B' ? styles.sidePillB : styles.sidePillA,
          ]}
        >
          <Text
            style={[
              styles.sidePillText,
              side === 'B' ? styles.sidePillTextB : styles.sidePillTextA,
            ]}
          >
            {t('room.speakerLabel', { speaker: side })} · {t(`common.language.${myLang}`)}
          </Text>
        </View>
      </View>

      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(item) => `${side}-${item.id}`}
        contentContainerStyle={[
          styles.halfFeed,
          messages.length === 0 && styles.halfFeedEmpty,
        ]}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          partials.length === 0 ? (
            <Text style={styles.emptyPrompt}>{t('room.speechPrompt')}</Text>
          ) : undefined
        }
        renderItem={({ item }) => {
          const isOtherSpeaker = item.speaker !== null && item.speaker !== side;
          const primaryText =
            isOtherSpeaker && item.translation ? item.translation : item.text;
          const secondaryText =
            isOtherSpeaker && item.translation ? item.text : item.translation;

          return (
            <View
              style={[
                styles.faceCard,
                isOtherSpeaker ? styles.faceCardIncoming : styles.faceCardOwn,
              ]}
            >
              <Text
                style={[
                  styles.facePrimary,
                  isOtherSpeaker && styles.facePrimaryIncoming,
                ]}
              >
                {primaryText}
              </Text>
              {secondaryText ? (
                <Text style={styles.faceSecondary}>{secondaryText}</Text>
              ) : item.status === 'pending' ? (
                <View style={styles.inlineRow}>
                  <ActivityIndicator size="small" color={colors.jade} />
                  <Text style={styles.pendingLabel}>{t('room.translating')}</Text>
                </View>
              ) : null}

              {item.status === 'error' ? (
                <View style={styles.inlineErrorRow}>
                  <Text style={styles.inlineErrorText} numberOfLines={2}>
                    {localizeError(item.error_code) || t('room.translateErrorFallback')}
                  </Text>
                  <Pressable
                    onPress={() => void onRetry(item.id)}
                    style={styles.miniBtn}
                  >
                    <RefreshCw size={12} color={colors.forestPrimary} />
                    <Text style={styles.miniBtnText}>{t('common.retry')}</Text>
                  </Pressable>
                </View>
              ) : null}

              {item.status === 'needs_speaker' ? (
                <View style={styles.assignRow}>
                  <Pressable
                    onPress={() => void onAssign(item.id, 'A')}
                    style={styles.miniChip}
                  >
                    <Text style={styles.miniChipText}>
                      A · {LANGUAGES[room.language_a]?.short}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void onAssign(item.id, 'B')}
                    style={styles.miniChip}
                  >
                    <Text style={styles.miniChipText}>
                      B · {LANGUAGES[room.language_b]?.short}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        }}
      />

      {partials.length > 0 ? (
        <View style={styles.faceLiveBox}>
          {partials.map((p, idx) => {
            const isOther = p.speaker !== null && p.speaker !== undefined && p.speaker !== side;
            const mainCaption = isOther && p.translation ? p.translation : p.text;
            const subCaption = isOther && p.translation ? p.text : p.translation;
            return (
              <View key={p.turn_id || p.segment_id || String(idx)} style={styles.liveItem}>
                <View style={styles.liveHeader}>
                  <AudioLines size={13} color={colors.jade} />
                  <Text style={styles.liveTag}>
                    {p.phase === 'finalizing' ? t('room.finalizing') : t('room.listening')}
                  </Text>
                </View>
                {mainCaption ? <Text style={styles.liveMain}>{mainCaption}</Text> : null}
                {subCaption ? <Text style={styles.liveSub}>{subCaption}</Text> : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

interface FaceToFaceViewProps {
  room: Room;
  messages: MessageItem[];
  partials: PartialCaption[];
  connected: boolean;
  canSpeak: boolean;
  speechStatus?: string;
  mic: MicState;
  level: number;
  notice: string;
  onDismissNotice: () => void;
  onToggleMic: () => void;
  onExit: () => void;
  onRetry: (id: string) => Promise<void>;
  onAssign: (id: string, speaker: SpeakerSide) => Promise<void>;
}

export function FaceToFaceView({
  room,
  messages,
  partials,
  connected,
  canSpeak,
  speechStatus,
  mic,
  level,
  notice,
  onDismissNotice,
  onToggleMic,
  onExit,
  onRetry,
  onAssign,
}: FaceToFaceViewProps) {
  const { t, localizeError } = useI18n();

  const statusHint =
    !connected
      ? t('room.reconnecting')
      : mic === 'listening'
        ? t('room.micListening')
        : speechStatus === 'loading'
          ? t('room.speechPreparing')
          : speechStatus === 'disabled' || speechStatus === 'error'
            ? t('room.speechUnavailable')
            : `${LANGUAGES[room.language_a]?.short} ⇄ ${LANGUAGES[room.language_b]?.short}`;

  return (
    <View style={styles.root}>
      <SidePanel
        side="B"
        rotated
        room={room}
        messages={messages}
        partials={partials}
        onRetry={onRetry}
        onAssign={onAssign}
      />

      <View style={styles.centerBar}>
        {notice ? (
          <View style={styles.centerNotice}>
            <Text style={styles.centerNoticeText} numberOfLines={2}>
              {localizeError(notice)}
            </Text>
            <Pressable onPress={onDismissNotice} hitSlop={8}>
              <X size={15} color={colors.warning} />
            </Pressable>
          </View>
        ) : null}

        <View style={styles.centerControls}>
          <Pressable
            onPress={onExit}
            style={({ pressed }) => [styles.exitBtn, pressed && styles.exitBtnPressed]}
            accessibilityLabel={t('room.exitFaceToFace')}
          >
            <Minimize2 size={17} color={colors.paper} />
          </Pressable>

          <MicWaveButton
            mic={mic}
            level={level}
            canSpeak={canSpeak}
            onPress={onToggleMic}
            compact
          />

          <View style={styles.statusRight}>
            {connected ? (
              <View style={styles.dotOnline} />
            ) : (
              <WifiOff size={13} color={colors.warningBg} />
            )}
            <Text style={styles.statusRightText} numberOfLines={1}>
              {statusHint}
            </Text>
          </View>
        </View>
      </View>

      <SidePanel
        side="A"
        rotated={false}
        room={room}
        messages={messages}
        partials={partials}
        onRetry={onRetry}
        onAssign={onAssign}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  halfPanel: {
    flex: 1,
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 10,
  },
  halfPanelA: {
    backgroundColor: colors.paper,
  },
  halfPanelB: {
    backgroundColor: '#F6F3FA',
  },
  rotated: {
    transform: [{ rotate: '180deg' }],
  },
  halfHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  sidePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  sidePillA: {
    backgroundColor: colors.sharedBadgeBg,
  },
  sidePillB: {
    backgroundColor: colors.remoteBadgeBg,
  },
  sidePillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  sidePillTextA: {
    color: colors.forestPrimary,
  },
  sidePillTextB: {
    color: colors.remoteBadgeText,
  },
  halfFeed: {
    gap: 8,
    paddingBottom: 6,
  },
  halfFeedEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyPrompt: {
    fontSize: 15,
    color: colors.mutedLight,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  faceCard: {
    borderRadius: radius.md,
    padding: 12,
    borderWidth: 1,
  },
  faceCardIncoming: {
    backgroundColor: colors.surface,
    borderColor: colors.jade,
  },
  faceCardOwn: {
    backgroundColor: 'rgba(255,255,255,0.65)',
    borderColor: colors.borderSoft,
  },
  facePrimary: {
    fontSize: 18,
    lineHeight: 25,
    color: colors.ink,
    fontWeight: '600',
  },
  facePrimaryIncoming: {
    fontSize: 20,
    lineHeight: 28,
    color: colors.forest,
    fontWeight: '700',
  },
  faceSecondary: {
    marginTop: 5,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  pendingLabel: {
    fontSize: 12,
    color: colors.muted,
  },
  inlineErrorRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: colors.dangerBg,
    borderRadius: radius.sm,
    padding: 8,
  },
  inlineErrorText: {
    flex: 1,
    fontSize: 12,
    color: colors.dangerText,
  },
  miniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  miniBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.forestPrimary,
  },
  assignRow: {
    marginTop: 8,
    flexDirection: 'row',
    gap: 8,
  },
  miniChip: {
    backgroundColor: colors.jadeSoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  miniChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.forest,
  },
  faceLiveBox: {
    marginTop: 6,
    backgroundColor: '#E8F5F0',
    borderWidth: 1,
    borderColor: '#BCE2D6',
    borderRadius: radius.md,
    padding: 10,
    gap: 4,
  },
  liveItem: {
    gap: 2,
  },
  liveHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  liveTag: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.forest,
  },
  liveMain: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '700',
    color: colors.forest,
  },
  liveSub: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
  },
  centerBar: {
    backgroundColor: colors.forest,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  centerNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: colors.warningBg,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  centerNoticeText: {
    flex: 1,
    fontSize: 12,
    color: colors.warning,
    fontWeight: '500',
  },
  centerControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  exitBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  exitBtnPressed: {
    backgroundColor: 'rgba(255,255,255,0.24)',
  },
  statusRight: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 5,
  },
  dotOnline: {
    width: 7,
    height: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.jade,
  },
  statusRightText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.paper,
    flexShrink: 1,
  },
});
