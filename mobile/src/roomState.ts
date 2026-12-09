import type {
  ConnectionState,
  LanguageCode,
  MessageItem,
  PartialCaption,
  PeerPresence,
  Room,
  RoomMember,
  TranslationProgress,
} from './types.ts';

const MAX_SAFE_COUNTER = 9_007_199_254_740_991;

function isValidCounter(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MAX_SAFE_COUNTER;
}

export function reconnectDelayMs(attempt: number, jitter: number): number {
  const safeAttempt = Math.max(0, Math.min(Math.floor(attempt), 4));
  const base = Math.min(1000 << safeAttempt, 10000);
  const clampedJitter = Math.max(0, Math.min(1, Number.isFinite(jitter) ? jitter : 0));
  return base * (0.8 + clampedJitter * 0.2);
}

export function acceptCaption(previousVersion: number, version: number): boolean {
  return isValidCounter(version) && version > previousVersion;
}

export function acceptProgress(
  messageVersion: number,
  previousSeq: number,
  version: number,
  seq: number,
): boolean {
  return (
    isValidCounter(version) &&
    isValidCounter(seq) &&
    messageVersion === version &&
    seq > previousSeq
  );
}

export function voiceTurnId(message: MessageItem): string | null {
  if (message.source !== 'voice' || !message.client_message_id?.startsWith('audio:')) {
    return null;
  }
  const id = message.client_message_id.slice(6);
  return id || null;
}

export function mergeMessages(
  current: MessageItem[],
  incoming: MessageItem[],
): MessageItem[] {
  const messages = current.slice();
  const index = new Map<string, number>();
  for (let i = 0; i < messages.length; i++) {
    index.set(messages[i].id, i);
  }
  for (const item of incoming) {
    const existingIdx = index.get(item.id);
    if (existingIdx !== undefined) {
      if (messages[existingIdx].version <= item.version) {
        messages[existingIdx] = item;
      }
    } else {
      index.set(item.id, messages.length);
      messages.push(item);
    }
  }
  messages.sort((a, b) => a.sequence - b.sequence);
  return messages;
}

export interface TranslationFeedState {
  messages: MessageItem[];
  progress: Map<string, TranslationProgress>;
}

export type TranslationFeedAction =
  | { type: 'reset' }
  | { type: 'disconnect' }
  | { type: 'upsert'; items: MessageItem[] }
  | {
      type: 'translation.progress';
      room_id: string;
      message_id: string;
      version: number;
      seq: number;
      translation: string;
    };

export function createInitialFeedState(): TranslationFeedState {
  return { messages: [], progress: new Map() };
}

export function reduceTranslationFeed(
  state: TranslationFeedState,
  action: TranslationFeedAction,
): TranslationFeedState {
  switch (action.type) {
    case 'reset':
      return { messages: [], progress: new Map() };
    case 'disconnect':
      return { messages: state.messages, progress: new Map() };
    case 'upsert': {
      const nextProgress = new Map(state.progress);
      for (const m of action.items) {
        const old = nextProgress.get(m.id);
        if (
          old &&
          (m.version > old.version || (m.version === old.version && m.status !== 'pending'))
        ) {
          nextProgress.delete(m.id);
        }
      }
      return {
        messages: mergeMessages(state.messages, action.items),
        progress: nextProgress,
      };
    }
    case 'translation.progress': {
      if (!action.translation) return state;
      const target = state.messages.find(
        (m) =>
          m.id === action.message_id &&
          m.room_id === action.room_id &&
          m.status === 'pending',
      );
      if (!target) return state;
      const prevSeq = state.progress.get(action.message_id)?.seq ?? -1;
      if (!acceptProgress(target.version, prevSeq, action.version, action.seq)) {
        return state;
      }
      const nextProgress = new Map(state.progress);
      nextProgress.set(action.message_id, {
        version: action.version,
        seq: action.seq,
        translation: action.translation,
      });
      return { messages: state.messages, progress: nextProgress };
    }
    default:
      return state;
  }
}

export function applyCaptionEvent(
  current: Record<string, PartialCaption>,
  event: PartialCaption,
  versions: Map<string, number>,
): Record<string, PartialCaption> {
  const id = event.turn_id || event.segment_id;
  const version = event.version ?? 0;
  if (!id || typeof version !== 'number' || !acceptCaption(versions.get(id) ?? -1, version)) {
    return current;
  }
  versions.set(id, event.text ? version : Number.POSITIVE_INFINITY);
  const next = { ...current };
  if (event.text) {
    next[id] = event;
  } else {
    delete next[id];
  }
  return next;
}

export function buildConversationView(
  messages: MessageItem[],
  partials: Record<string, PartialCaption>,
  progress: Map<string, TranslationProgress>,
): { messages: MessageItem[]; partials: Record<string, PartialCaption> } {
  const live: Record<string, PartialCaption> = { ...partials };
  const history: MessageItem[] = [];

  for (const m of messages) {
    const prefix = progress.get(m.id)?.translation || '';
    const turn = voiceTurnId(m);
    if (turn) {
      if (m.status === 'pending') {
        const existing = live[turn] ? { ...live[turn] } : {};
        existing.phase = 'finalizing';
        existing.turn_id = turn;
        existing.text = m.text;
        existing.speaker = m.speaker;
        if (prefix) {
          existing.translation = prefix;
          existing.streaming = true;
        }
        live[turn] = existing;
        continue;
      }
      delete live[turn];
    }
    history.push(prefix ? { ...m, translation: prefix } : m);
  }

  return { messages: history, partials: live };
}

export type SocketCommand =
  | 'snapshot'
  | 'presence'
  | 'message'
  | 'progress'
  | 'members'
  | 'caption'
  | 'pong'
  | 'deleted'
  | 'ignore';

export function classifySocketEvent(
  event: Record<string, unknown>,
  roomId: string,
  receivedSnapshot: boolean,
): SocketCommand {
  switch (event.type) {
    case 'room.snapshot':
      return event.room && typeof event.room === 'object' && Array.isArray(event.messages)
        ? 'snapshot'
        : 'ignore';
    case 'room.presence':
      return Array.isArray(event.members) ? 'presence' : 'ignore';
    case 'message.upsert':
    case 'message.ack': {
      const msg = event.message as { room_id?: unknown } | undefined;
      return msg && msg.room_id === roomId ? 'message' : 'ignore';
    }
    case 'translation.progress':
      return receivedSnapshot && event.room_id === roomId ? 'progress' : 'ignore';
    case 'room.members':
      return Array.isArray(event.members) ? 'members' : 'ignore';
    case 'transcript.partial':
      return 'caption';
    case 'ping':
      return 'pong';
    case 'room.deleted':
      return 'deleted';
    default:
      return 'ignore';
  }
}

export type PeerStatusKey =
  | 'room.peerNotJoined'
  | 'room.peerUnknown'
  | 'room.peerOffline'
  | 'room.peerRecording'
  | 'room.peerOnline';

export interface PeerInfo {
  shared: boolean;
  connected: boolean;
  otherMember: RoomMember | null;
  statusKey: PeerStatusKey;
  ownLanguage: LanguageCode;
  otherLanguage: LanguageCode;
}

export function computePeerInfo(
  room: Room,
  presence: PeerPresence[],
  connection: ConnectionState,
): PeerInfo {
  const sideA = room.side === 'A';
  const otherSide = sideA ? 'B' : 'A';
  const otherMember = room.members.find((m) => m.side === otherSide) ?? null;
  const peerPresence = presence.find((p) => p.side === otherSide);
  const connected = connection === 'connected';

  let statusKey: PeerStatusKey;
  if (!otherMember) {
    statusKey = 'room.peerNotJoined';
  } else if (!connected) {
    statusKey = 'room.peerUnknown';
  } else if (!peerPresence?.online) {
    statusKey = 'room.peerOffline';
  } else if (peerPresence.recording) {
    statusKey = 'room.peerRecording';
  } else {
    statusKey = 'room.peerOnline';
  }

  return {
    shared: room.mode === 'shared',
    connected,
    otherMember,
    statusKey,
    ownLanguage: sideA ? room.language_a : room.language_b,
    otherLanguage: sideA ? room.language_b : room.language_a,
  };
}

export function generateClientMessageId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const rand2 = Math.random().toString(36).slice(2, 10);
  return `mob-${Date.now().toString(36)}-${rand}${rand2}`;
}
