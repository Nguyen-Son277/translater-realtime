import { useFocusEffect, useRouter } from 'expo-router';
import {
  ArrowLeftRight,
  Clock3,
  Link2,
  MessageCircleMore,
  Plus,
  Search,
  Smartphone,
  Trash2,
  UsersRound,
} from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiFetch } from '../../src/api';
import { useAuth } from '../../src/auth';
import { BrandHeader } from '../../src/components/BrandHeader';
import { useI18n } from '../../src/i18n';
import { colors, radius } from '../../src/theme';
import type { Room } from '../../src/types';

export default function RoomsScreen() {
  const { t, formatLocale, localizeError } = useI18n();
  const { user } = useAuth();
  const router = useRouter();

  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  const loadRooms = useCallback(async (isRefresh = false) => {
    setError('');
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const list = await apiFetch<Room[]>('/rooms');
      setRooms(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Có lỗi xảy ra. Vui lòng thử lại.';
      setError(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadRooms(false);
    }, [loadRooms]),
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter((r) => r.title.toLowerCase().includes(q));
  }, [query, rooms]);

  const formatDate = useCallback(
    (iso: string) => {
      try {
        return new Intl.DateTimeFormat(formatLocale, {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(iso));
      } catch {
        return iso;
      }
    },
    [formatLocale],
  );

  const confirmDelete = (room: Room) => {
    Alert.alert(
      t('rooms.deleteTitle'),
      t('rooms.deleteMessage', { title: room.title }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('rooms.deleteConfirm'),
          style: 'destructive',
          onPress: async () => {
            try {
              await apiFetch(`/rooms/${room.id}`, { method: 'DELETE' });
              setRooms((prev) => prev.filter((item) => item.id !== room.id));
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Có lỗi xảy ra. Vui lòng thử lại.';
              setError(msg);
            }
          },
        },
      ],
    );
  };

  const openRoomPreview = (room: Room) => {
    const pair = `${t(`common.language.${room.language_a}`)} ⇄ ${t(`common.language.${room.language_b}`)}`;
    Alert.alert(
      t('rooms.phase2Title'),
      t('rooms.phase2RoomBody', { title: room.title, pair }),
      [{ text: t('common.close') }],
    );
  };

  const displayName = user?.is_guest
    ? t('common.guest')
    : user?.name || user?.username || '';

  const renderRoom = ({ item }: { item: Room }) => {
    const isShared = item.mode === 'shared';
    const isOwner = user?.id === item.owner_id;
    const statusText =
      item.members.length >= 2
        ? t('rooms.twoPeople')
        : isShared
          ? t('rooms.direct')
          : t('rooms.waiting');

    return (
      <Pressable
        onPress={() => openRoomPreview(item)}
        style={({ pressed }) => [styles.roomCard, pressed && styles.roomCardPressed]}
      >
        <View style={styles.roomTopRow}>
          <View
            style={[
              styles.modeBadge,
              isShared ? styles.sharedBadge : styles.remoteBadge,
            ]}
          >
            {isShared ? (
              <Smartphone size={14} color={colors.forestPrimary} />
            ) : (
              <UsersRound size={14} color={colors.remoteBadgeText} />
            )}
            <Text
              style={[
                styles.modeBadgeText,
                isShared ? styles.sharedBadgeText : styles.remoteBadgeText,
              ]}
            >
              {isShared ? t('rooms.sharedBadge') : t('rooms.remoteBadge')}
            </Text>
          </View>

          {isOwner ? (
            <Pressable
              onPress={() => confirmDelete(item)}
              hitSlop={10}
              style={styles.deleteBtn}
              accessibilityLabel={t('rooms.deleteConfirm')}
            >
              <Trash2 size={17} color={colors.mutedLight} />
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.roomTitle} numberOfLines={2}>
          {item.title}
        </Text>

        <View style={styles.langRow}>
          <Text style={styles.langChip}>{t(`common.language.${item.language_a}`)}</Text>
          <ArrowLeftRight size={14} color={colors.jade} />
          <Text style={styles.langChip}>{t(`common.language.${item.language_b}`)}</Text>
        </View>

        <View style={styles.roomBottomRow}>
          <View style={styles.metaItem}>
            <Clock3 size={13} color={colors.mutedLight} />
            <Text style={styles.metaText}>{formatDate(item.updated_at)}</Text>
          </View>
          <Text style={styles.statusText}>{statusText}</Text>
        </View>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <BrandHeader
          size={30}
          subtitle={t('rooms.greeting', { name: displayName })}
        />
        <View style={styles.headerActions}>
          <Pressable
            onPress={() => router.push('/join')}
            style={({ pressed }) => [
              styles.headerBtn,
              pressed && styles.headerBtnPressed,
            ]}
          >
            <Link2 size={16} color={colors.forestPrimary} />
            <Text style={styles.headerBtnText}>{t('rooms.joinBtn')}</Text>
          </Pressable>
        </View>
      </View>

      {user?.is_guest ? (
        <View style={styles.guestBanner}>
          <Text style={styles.guestBannerText}>{t('rooms.guestNotice')}</Text>
        </View>
      ) : null}

      <View style={styles.searchRow}>
        <View style={styles.searchWrap}>
          <Search size={17} color={colors.mutedLight} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('rooms.searchPlaceholder')}
            placeholderTextColor={colors.mutedLight}
            style={styles.searchInput}
            clearButtonMode="while-editing"
          />
        </View>
        {!user?.is_guest ? (
          <Pressable
            onPress={() =>
              Alert.alert(t('rooms.phase2Title'), t('rooms.phase2CreateBody'), [
                { text: t('common.close') },
              ])
            }
            style={({ pressed }) => [
              styles.createBtn,
              pressed && styles.createBtnPressed,
            ]}
          >
            <Plus size={18} color={colors.surface} />
            <Text style={styles.createBtnText}>{t('rooms.createBtn')}</Text>
          </Pressable>
        ) : null}
      </View>

      {error ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>{localizeError(error)}</Text>
          <Pressable onPress={() => void loadRooms(false)}>
            <Text style={styles.retryText}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      ) : null}

      {loading && !refreshing ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.forest} />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={renderRoom}
          contentContainerStyle={[
            styles.listContent,
            filtered.length === 0 && styles.emptyListContent,
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadRooms(true)}
              tintColor={colors.forest}
              colors={[colors.forest]}
            />
          }
          ListHeaderComponent={
            rooms.length > 0 ? (
              <Text style={styles.countLabel}>
                {t('rooms.count', { count: filtered.length })}
              </Text>
            ) : undefined
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <View style={styles.emptyIconWrap}>
                <MessageCircleMore size={28} color={colors.forest} />
              </View>
              <Text style={styles.emptyTitle}>
                {query.trim() ? t('rooms.notFoundTitle') : t('rooms.emptyTitle')}
              </Text>
              <Text style={styles.emptyHint}>
                {query.trim() ? t('rooms.notFoundHint') : t('rooms.emptyHint')}
              </Text>
            </View>
          }
        />
      )}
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
    paddingTop: 10,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceTint,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  headerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  headerBtnPressed: {
    backgroundColor: colors.surfaceWarm,
  },
  headerBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.forestPrimary,
  },
  guestBanner: {
    marginHorizontal: 16,
    marginTop: 12,
    backgroundColor: colors.warningBg,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  guestBannerText: {
    fontSize: 13,
    color: colors.warning,
    fontWeight: '500',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
  },
  searchWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: colors.ink,
  },
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.forestPrimary,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    height: 44,
  },
  createBtnPressed: {
    backgroundColor: colors.forestPressed,
  },
  createBtnText: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '700',
  },
  errorBanner: {
    marginHorizontal: 16,
    marginTop: 6,
    backgroundColor: colors.dangerBg,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  errorBannerText: {
    flex: 1,
    color: colors.dangerText,
    fontSize: 14,
  },
  retryText: {
    color: colors.forestPrimary,
    fontWeight: '700',
    fontSize: 14,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 24,
  },
  emptyListContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  countLabel: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.6,
    color: colors.mutedLight,
    textTransform: 'uppercase',
    marginBottom: 10,
    marginLeft: 2,
  },
  roomCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    shadowColor: '#173F35',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  roomCardPressed: {
    backgroundColor: colors.surfaceTint,
  },
  roomTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  modeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  sharedBadge: {
    backgroundColor: colors.sharedBadgeBg,
  },
  remoteBadge: {
    backgroundColor: colors.remoteBadgeBg,
  },
  modeBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  sharedBadgeText: {
    color: colors.forestPrimary,
  },
  remoteBadgeText: {
    color: colors.remoteBadgeText,
  },
  deleteBtn: {
    padding: 4,
  },
  roomTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.ink,
    marginBottom: 8,
  },
  langRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  langChip: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSoft,
    backgroundColor: colors.paper,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  roomBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
    paddingTop: 10,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaText: {
    fontSize: 12,
    color: colors.mutedLight,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
  },
  emptyBox: {
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingVertical: 40,
  },
  emptyIconWrap: {
    width: 60,
    height: 60,
    borderRadius: radius.pill,
    backgroundColor: colors.jadeSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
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
});
