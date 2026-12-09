import {
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioStream,
  type AudioStreamBuffer,
} from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { PcmResampler, TARGET_SAMPLE_RATE } from './pcmAudio';
import { generateClientMessageId } from './roomState';

export type MicState = 'idle' | 'starting' | 'listening' | 'stopping';

const MAX_PREBUFFER_PACKETS = 15; // ~600 ms at 40 ms per packet
const KEEP_AWAKE_TAG = 'transqora-mic';
const CAPTURE_TERMINAL_ERRORS = new Set([
  'speech_unavailable',
  'capture_in_use',
  'audio_queue_full',
  'audio_not_started',
  'invalid_audio',
  'capture_busy',
]);

interface CaptureSession {
  id: string;
  phase: 'starting' | 'listening' | 'stopping';
  allowed: boolean;
  requested: boolean;
  prebuffer: ArrayBuffer[];
  resampler: PcmResampler;
  timer: ReturnType<typeof setTimeout> | null;
}

interface UseMicrophoneOptions {
  roomId: string;
  send: (event: Record<string, unknown>) => boolean;
  sendAudio: (buffer: ArrayBuffer) => boolean;
  reconnect: () => void;
}

export interface UseMicrophoneResult {
  mic: MicState;
  level: number;
  notice: string;
  setNotice: (value: string) => void;
  start: () => Promise<void>;
  stop: (notify?: boolean) => Promise<void>;
  handleEvent: (event: Record<string, unknown>) => void;
}

function triggerHaptic(kind: 'start' | 'stop'): void {
  const style =
    kind === 'start'
      ? Haptics.ImpactFeedbackStyle.Medium
      : Haptics.ImpactFeedbackStyle.Light;
  void Haptics.impactAsync(style).catch(() => undefined);
}

export function useMicrophone({
  roomId,
  send,
  sendAudio,
  reconnect,
}: UseMicrophoneOptions): UseMicrophoneResult {
  const [mic, setMic] = useState<MicState>('idle');
  const [level, setLevel] = useState(0);
  const [notice, setNotice] = useState('');

  const sessionRef = useRef<CaptureSession | null>(null);
  const stopRef = useRef<((notify?: boolean) => Promise<void>) | null>(null);
  const streamRef = useRef<{ start: () => Promise<void>; stop: () => void } | null>(null);

  const release = useCallback((current: CaptureSession) => {
    if (current.timer) {
      clearTimeout(current.timer);
      current.timer = null;
    }
    current.allowed = false;
    current.prebuffer = [];
    try {
      streamRef.current?.stop();
    } catch {
      // Ignore native stop errors if stream already stopped.
    }
    void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
    if (sessionRef.current === current) {
      sessionRef.current = null;
      setMic('idle');
      setLevel(0);
    }
  }, []);

  const handleBuffer = useCallback(
    (buffer: AudioStreamBuffer) => {
      const current = sessionRef.current;
      if (!current || current.phase === 'stopping') return;

      const { packets, level: nextLevel } = current.resampler.pushBuffer(
        buffer.data,
        'int16',
        buffer.sampleRate || TARGET_SAMPLE_RATE,
        buffer.channels || 1,
      );

      setLevel((prev) => (Math.abs(prev - nextLevel) < 0.04 ? prev : nextLevel));

      for (const packet of packets) {
        if (sessionRef.current !== current) return;
        if (!current.allowed) {
          if (current.phase === 'starting') {
            if (current.prebuffer.length >= MAX_PREBUFFER_PACKETS) {
              current.prebuffer.shift();
            }
            current.prebuffer.push(packet);
          }
          continue;
        }
        if (!sendAudio(packet)) {
          current.allowed = false;
          release(current);
          reconnect();
          setNotice(
            'Micro đã dừng vì mạng chậm. Âm thanh chưa gửi không được phát lại; hãy kết nối lại rồi nói lại.',
          );
          return;
        }
      }
    },
    [reconnect, release, sendAudio],
  );

  const { stream } = useAudioStream({
    sampleRate: TARGET_SAMPLE_RATE,
    channels: 1,
    encoding: 'int16',
    onBuffer: handleBuffer,
  });
  streamRef.current = stream;

  const stop = useCallback(
    async (notify = true) => {
      const current = sessionRef.current;
      if (!current) return;
      if (!notify) {
        release(current);
        return;
      }
      if (current.phase === 'stopping') return;
      current.phase = 'stopping';
      setMic('stopping');
      setLevel(0);
      triggerHaptic('stop');
      if (current.timer) {
        clearTimeout(current.timer);
        current.timer = null;
      }

      try {
        streamRef.current?.stop();
      } catch {
        // Ignore stop error.
      }
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);

      // Flush remaining samples only for the active authorized session.
      if (current.allowed) {
        const tail = current.resampler.flush();
        if (tail) {
          sendAudio(tail);
        }
      }
      current.allowed = false;
      current.prebuffer = [];

      if (sessionRef.current !== current) return;
      if (!current.requested) {
        release(current);
        return;
      }
      if (!send({ type: 'audio.stop', capture_id: current.id })) {
        release(current);
        reconnect();
        return;
      }

      current.timer = setTimeout(() => {
        if (sessionRef.current !== current) return;
        release(current);
        setNotice(
          'Chưa xác nhận được việc tắt micro. Đang kết nối lại; hãy bấm bắt đầu để nghe tiếp.',
        );
        reconnect();
      }, 5000);
    },
    [reconnect, release, send, sendAudio],
  );
  stopRef.current = stop;

  const handleEvent = useCallback(
    (event: Record<string, unknown>) => {
      const eventType = event.type;
      if (eventType === 'disconnected') {
        if (sessionRef.current) {
          release(sessionRef.current);
          setNotice(
            'Micro đã dừng vì mất kết nối. Phần lời nói chưa gửi có thể bị mất; hãy nói lại sau khi kết nối và bấm bắt đầu.',
          );
        }
        return;
      }

      if (eventType === 'error' && event.code === 'speech_drain_timeout') {
        if (typeof event.detail === 'string') setNotice(event.detail);
        return;
      }

      const current = sessionRef.current;
      const captureId = typeof event.capture_id === 'string' ? event.capture_id : undefined;
      if (captureId && captureId !== current?.id) return;

      if (eventType === 'audio.state') {
        if (!current) return;
        if (!event.recording) {
          release(current);
          return;
        }
        if (current.phase !== 'starting') return;
        if (current.timer) {
          clearTimeout(current.timer);
          current.timer = null;
        }
        current.allowed = true;
        current.phase = 'listening';
        setMic('listening');
        triggerHaptic('start');

        const queued = current.prebuffer;
        current.prebuffer = [];
        for (const packet of queued) {
          if (!sendAudio(packet)) {
            current.allowed = false;
            release(current);
            reconnect();
            setNotice(
              'Micro đã dừng vì mạng chậm. Âm thanh chưa gửi không được phát lại; hãy kết nối lại rồi nói lại.',
            );
            return;
          }
        }
      } else if (eventType === 'error') {
        if (typeof event.detail === 'string') setNotice(event.detail);
        const code = typeof event.code === 'string' ? event.code : '';
        if (current && CAPTURE_TERMINAL_ERRORS.has(code)) {
          release(current);
        }
      }
    },
    [reconnect, release, sendAudio],
  );

  const start = useCallback(async () => {
    if (sessionRef.current) return;
    setNotice('');

    let perm = await getRecordingPermissionsAsync();
    if (!perm.granted) {
      perm = await requestRecordingPermissionsAsync();
    }
    if (!perm.granted) {
      setNotice(
        'Bạn chưa cho phép dùng micro. Hãy cấp quyền micro trong cài đặt thiết bị, rồi bấm Bắt đầu nghe để thử lại.',
      );
      return;
    }

    const current: CaptureSession = {
      id: generateClientMessageId(),
      phase: 'starting',
      allowed: false,
      requested: false,
      prebuffer: [],
      resampler: new PcmResampler(TARGET_SAMPLE_RATE, 1),
      timer: null,
    };
    sessionRef.current = current;
    setMic('starting');

    try {
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
      await stream.start();

      if (sessionRef.current !== current || current.phase !== 'starting') {
        try {
          stream.stop();
        } catch {
          // Ignore stop error.
        }
        return;
      }

      current.requested = true;
      if (!send({ type: 'audio.start', capture_id: current.id })) {
        throw new Error('Chưa kết nối được phòng. Hãy thử lại sau.');
      }

      current.timer = setTimeout(() => {
        if (sessionRef.current !== current || current.phase !== 'starting') return;
        void stopRef.current?.();
        setNotice('Chưa mở được phiên nhận giọng nói. Hãy thử lại.');
      }, 12000);
    } catch (err) {
      if (sessionRef.current !== current) return;
      release(current);
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Chưa mở được phiên nhận giọng nói. Hãy thử lại.';
      setNotice(msg);
      if (current.requested) reconnect();
    }
  }, [reconnect, release, send, stream]);

  // Privacy invariant: always pause microphone on app background/lock, never auto-restart.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active' && sessionRef.current) {
        void stopRef.current?.();
        setNotice(
          'Micro đã tạm dừng khi bạn chuyển ứng dụng hoặc khóa màn hình. Bấm bắt đầu để nghe tiếp.',
        );
      }
    });
    return () => {
      sub.remove();
      const current = sessionRef.current;
      if (current) {
        if (current.requested) {
          send({ type: 'audio.stop', capture_id: current.id });
        }
        release(current);
      }
    };
  }, [roomId, release, send]);

  return { mic, level, notice, setNotice, start, stop, handleEvent };
}
