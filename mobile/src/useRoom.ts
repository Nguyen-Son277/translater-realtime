import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  ApiError,
  apiFetch,
  getAuthToken,
  notifyUnauthorized,
} from './api';
import { WS_BASE_URL } from './config';
import {
  applyCaptionEvent,
  classifySocketEvent,
  createInitialFeedState,
  generateClientMessageId,
  reconnectDelayMs,
  reduceTranslationFeed,
  voiceTurnId,
} from './roomState';
import type {
  ConnectionState,
  MessageItem,
  MessagesPageResponse,
  PartialCaption,
  PeerPresence,
  Room,
  RoomInviteResponse,
  RoomMember,
  SpeakerSide,
} from './types';

type RNWebSocketConstructor = new (
  url: string,
  protocols?: string | string[],
  options?: { headers?: Record<string, string> },
) => WebSocket;

function openAuthenticatedWebSocket(url: string, token: string): WebSocket {
  const WS = WebSocket as unknown as RNWebSocketConstructor;
  return new WS(url, undefined, {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export interface UseRoomResult {
  room: Room | null;
  messages: MessageItem[];
  progress: ReturnType<typeof createInitialFeedState>['progress'];
  partials: Record<string, PartialCaption>;
  presence: PeerPresence[];
  connection: ConnectionState;
  error: string;
  hasMore: boolean;
  loadOlder: () => Promise<void>;
  sendText: (text: string, speaker?: SpeakerSide) => Promise<void>;
  retryMessage: (messageId: string) => Promise<void>;
  assignSpeaker: (messageId: string, speaker: SpeakerSide) => Promise<void>;
  createInvite: () => Promise<RoomInviteResponse>;
  send: (event: Record<string, unknown>) => boolean;
  sendAudio: (buffer: ArrayBuffer) => boolean;
  reconnect: () => void;
}

export function useRoom(
  roomId: string,
  onEvent?: (event: Record<string, unknown>) => void,
): UseRoomResult {
  const [room, setRoom] = useState<Room | null>(null);
  const [{ messages, progress }, dispatch] = useReducer(
    reduceTranslationFeed,
    undefined,
    createInitialFeedState,
  );
  const [partials, setPartials] = useState<Record<string, PartialCaption>>({});
  const [presence, setPresence] = useState<PeerPresence[]>([]);
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);

  const socketRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<(() => void) | null>(null);
  const roomEpochRef = useRef<object | null>(null);
  const messagesRef = useRef<MessageItem[]>([]);
  const activeRoomIdRef = useRef(roomId);
  const callbackRef = useRef(onEvent);

  activeRoomIdRef.current = roomId;
  callbackRef.current = onEvent;
  messagesRef.current = messages;

  const upsert = useCallback((items: MessageItem[]) => {
    const valid = items.filter((item) => item.room_id === activeRoomIdRef.current);
    if (valid.length > 0) {
      dispatch({ type: 'upsert', items: valid });
    }
  }, []);

  useEffect(() => {
    const epoch = {};
    roomEpochRef.current = epoch;

    let disposed = false;
    let terminal = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    let retries = 0;
    let attempt = 0;

    const clearRetry = () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    const clearWatchdog = () => {
      if (watchdogTimer) {
        clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
    };

    const cancelAttempt = () => {
      attempt += 1;
      controller?.abort();
      controller = null;
    };

    const retireSocket = () => {
      clearWatchdog();
      const old = socketRef.current;
      socketRef.current = null;
      if (old) {
        old.onmessage = null;
        old.onclose = null;
        old.onerror = null;
        try {
          old.close();
        } catch {
          // Ignore close errors on already-closed sockets.
        }
      }
    };

    const active = () => !disposed && !terminal;

    setRoom(null);
    dispatch({ type: 'reset' });
    setPartials({});
    setPresence([]);
    messagesRef.current = [];
    setError('');
    setHasMore(false);
    setConnection('connecting');

    const finish = (message: string, expired = false) => {
      terminal = true;
      clearRetry();
      cancelAttempt();
      retireSocket();
      dispatch({ type: 'disconnect' });
      setPresence([]);
      setPartials({});
      setConnection('closed');
      setError(message);
      callbackRef.current?.({ type: 'disconnected' });
      if (expired) {
        notifyUnauthorized();
      }
    };

    const retry = () => {
      if (!active()) return;
      clearRetry();
      cancelAttempt();
      retireSocket();
      dispatch({ type: 'disconnect' });
      setPresence([]);
      setPartials({});
      setConnection('reconnecting');
      callbackRef.current?.({ type: 'disconnected' });
      retryTimer = setTimeout(connect, reconnectDelayMs(retries++, Math.random()));
    };

    const connect = async () => {
      if (!active()) return;
      clearRetry();
      cancelAttempt();
      retireSocket();

      const token = getAuthToken();
      if (!token) {
        finish('Phiên đăng nhập đã hết hạn.', true);
        return;
      }

      const myAttempt = attempt;
      const valid = () => active() && myAttempt === attempt;
      setConnection(retries > 0 ? 'reconnecting' : 'connecting');

      const requestController = new AbortController();
      controller = requestController;
      try {
        const currentRoom = await apiFetch<Room>(`/rooms/${roomId}`, {
          signal: requestController.signal,
        });
        if (!valid()) return;
        setRoom(currentRoom);
      } catch (err) {
        if (!valid()) return;
        if (err instanceof ApiError && [401, 403, 404].includes(err.status)) {
          finish(err.message, err.status === 401);
          return;
        }
        retry();
        return;
      } finally {
        if (controller === requestController) {
          controller = null;
        }
      }

      if (!valid()) return;
      const fromSeq = messagesRef.current[0]?.sequence;
      const wsUrl = `${WS_BASE_URL}/ws/rooms/${roomId}${fromSeq ? `?from_sequence=${fromSeq}` : ''}`;

      let ws: WebSocket;
      try {
        ws = openAuthenticatedWebSocket(wsUrl, token);
      } catch {
        retry();
        return;
      }
      socketRef.current = ws;

      const versions = new Map<string, number>();
      let live: Record<string, PartialCaption> = {};
      let receivedSnapshot = false;

      const receiveMessages = (items: MessageItem[]) => {
        for (const message of items) {
          const turnId = voiceTurnId(message);
          if (turnId && message.status !== 'pending') {
            versions.set(turnId, Number.POSITIVE_INFINITY);
            if (live[turnId]) {
              live = { ...live };
              delete live[turnId];
            }
          }
        }
        setPartials(live);
        upsert(items);
      };

      const isCurrentSocket = () => active() && socketRef.current === ws;

      const armWatchdog = () => {
        clearWatchdog();
        watchdogTimer = setTimeout(() => {
          if (isCurrentSocket()) retry();
        }, 30000);
      };

      armWatchdog();

      ws.onmessage = (event) => {
        if (!isCurrentSocket()) return;
        if (typeof event.data !== 'string') return;
        let payload: Record<string, unknown>;
        try {
          const parsed: unknown = JSON.parse(event.data);
          if (!parsed || typeof parsed !== 'object') return;
          payload = parsed as Record<string, unknown>;
        } catch {
          return;
        }

        const command = classifySocketEvent(payload, roomId, receivedSnapshot);
        if (command === 'snapshot') {
          receivedSnapshot = true;
          setRoom(payload.room as Room);
          receiveMessages(payload.messages as MessageItem[]);
          setHasMore(Boolean(payload.has_more));
          setPresence(Array.isArray(payload.presence) ? (payload.presence as PeerPresence[]) : []);
          setConnection('connected');
          setError('');
          retries = 0;
          armWatchdog();
        } else if (command === 'presence') {
          setPresence(payload.members as PeerPresence[]);
        } else if (command === 'message') {
          receiveMessages([payload.message as MessageItem]);
        } else if (command === 'progress') {
          dispatch({
            type: 'translation.progress',
            room_id: String(payload.room_id),
            message_id: String(payload.message_id),
            version: Number(payload.version),
            seq: Number(payload.seq),
            translation: String(payload.translation ?? ''),
          });
        } else if (command === 'members') {
          const nextMembers = payload.members as RoomMember[];
          setRoom((prev) => (prev ? { ...prev, members: nextMembers } : prev));
        } else if (command === 'caption') {
          live = applyCaptionEvent(live, payload as unknown as PartialCaption, versions);
          setPartials(live);
        } else if (command === 'pong') {
          armWatchdog();
          try {
            ws.send(JSON.stringify({ type: 'pong' }));
          } catch {
            retry();
            return;
          }
        } else if (command === 'deleted') {
          finish('Cuộc hội thoại không còn tồn tại.');
        }

        callbackRef.current?.(payload);
      };

      ws.onclose = (event) => {
        if (!isCurrentSocket()) return;
        if (event.code === 4401) {
          finish('Phiên đăng nhập đã hết hạn.', true);
          return;
        }
        if (event.code === 4403) {
          finish('Bạn không có quyền kết nối phòng từ địa chỉ này.');
          return;
        }
        if (event.code === 4404) {
          finish('Cuộc hội thoại không còn tồn tại.');
          return;
        }
        retry();
      };

      ws.onerror = () => {
        if (isCurrentSocket()) retry();
      };
    };

    reconnectRef.current = retry;

    let lastAppState: string = AppState.currentState ?? 'active';
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (
        lastAppState.match(/inactive|background/) &&
        nextState === 'active' &&
        active() &&
        socketRef.current?.readyState !== WebSocket.OPEN
      ) {
        retries = 0;
        void connect();
      }
      lastAppState = nextState;
    });

    void connect();

    return () => {
      disposed = true;
      clearRetry();
      cancelAttempt();
      if (roomEpochRef.current === epoch) {
        roomEpochRef.current = null;
      }
      retireSocket();
      reconnectRef.current = null;
      appStateSub.remove();
    };
  }, [roomId, upsert]);

  const reconnect = useCallback(() => {
    reconnectRef.current?.();
  }, []);

  const send = useCallback((event: Record<string, unknown>) => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(event));
      return true;
    } catch {
      return false;
    }
  }, []);

  const sendAudio = useCallback((buffer: ArrayBuffer) => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > 256000) return false;
    try {
      ws.send(buffer);
      return true;
    } catch {
      return false;
    }
  }, []);

  const loadOlder = useCallback(async () => {
    if (!messagesRef.current.length) return;
    const epoch = roomEpochRef.current;
    const before = messagesRef.current[0].sequence;
    const page = await apiFetch<MessagesPageResponse>(
      `/rooms/${roomId}/messages?before=${before}&limit=50`,
    );
    if (epoch !== roomEpochRef.current) return;
    upsert(page.messages);
    setHasMore(page.has_more);
  }, [roomId, upsert]);

  const sendText = useCallback(
    async (text: string, speaker?: SpeakerSide) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const clientMessageId = generateClientMessageId();
      const payload: Record<string, unknown> = {
        type: 'text.submit',
        client_message_id: clientMessageId,
        text: trimmed,
      };
      if (speaker) {
        payload.speaker = speaker;
      }
      if (send(payload)) {
        return;
      }
      const created = await apiFetch<MessageItem>(`/rooms/${roomId}/messages`, {
        method: 'POST',
        body: speaker
          ? { client_message_id: clientMessageId, text: trimmed, speaker }
          : { client_message_id: clientMessageId, text: trimmed },
      });
      upsert([created]);
    },
    [roomId, send, upsert],
  );

  const retryMessage = useCallback(
    async (messageId: string) => {
      const updated = await apiFetch<MessageItem>(
        `/rooms/${roomId}/messages/${messageId}/retry`,
        { method: 'POST' },
      );
      upsert([updated]);
    },
    [roomId, upsert],
  );

  const assignSpeaker = useCallback(
    async (messageId: string, speaker: SpeakerSide) => {
      const updated = await apiFetch<MessageItem>(
        `/rooms/${roomId}/messages/${messageId}/speaker`,
        { method: 'POST', body: { speaker } },
      );
      upsert([updated]);
    },
    [roomId, upsert],
  );

  const createInvite = useCallback(async () => {
    return apiFetch<RoomInviteResponse>(`/rooms/${roomId}/invite`, {
      method: 'POST',
    });
  }, [roomId]);

  return {
    room,
    messages,
    progress,
    partials,
    presence,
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
  };
}
