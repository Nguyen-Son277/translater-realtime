import asyncio
import logging
import time
import uuid
from collections import deque
from dataclasses import dataclass

import webrtcvad

from app.captions import LiveTurn

logger = logging.getLogger(__name__)
DRAIN_TIMEOUT = 15.0


@dataclass
class Transcript:
    text: str
    language: str
    confidence: float


class SpeechRecognizer:
    """Serialize model inference without blocking the WebSocket event loop."""

    def __init__(self, settings):
        self.settings = settings
        self.state = "loading" if settings.speech_enabled else "disabled"
        self.model = None
        self.semaphore = asyncio.Semaphore(1)
        self.initializing = None

    async def start(self):
        if self.settings.speech_enabled:
            self.initializing = asyncio.create_task(self.load())

    async def load(self):
        try:
            self.model = await asyncio.to_thread(self.load_sync)
            # Warm up inference before accepting microphone captures.
            await asyncio.to_thread(self.transcribe_sync, b"\x00" * 32000, "en")
            self.state = "ready"
        except Exception:
            self.state = "error"
            logger.exception("Speech model could not be loaded")

    def load_sync(self):
        raise NotImplementedError

    def transcribe_sync(self, pcm, language):
        raise NotImplementedError

    async def transcribe(self, pcm: bytes, language: str | tuple[str, ...] | None) -> Transcript:
        if self.state != "ready":
            raise RuntimeError("speech_unavailable")
        async with self.semaphore:
            return await self.infer(pcm, language)

    async def transcribe_preview(self, pcm: bytes,
                                 language: str | tuple[str, ...] | None) -> Transcript | None:
        # Previews never wait for the shared CPU. A final from either phone
        # must not queue behind a disposable preview from the other phone.
        if self.semaphore.locked():
            return None
        return await self.transcribe(pcm, language)

    async def infer(self, pcm, language):
        return await self.run_sync(self.transcribe_sync, pcm, language)

    async def run_sync(self, func, *args):
        task = asyncio.create_task(asyncio.to_thread(func, *args))
        try:
            return await asyncio.shield(task)
        except asyncio.CancelledError:
            # Cancelling to_thread does not stop model inference. Keep the slot
            # until the inference actually finishes, including during shutdown.
            await task
            raise

    async def close(self):
        if self.initializing:
            await asyncio.gather(self.initializing, return_exceptions=True)


def create_recognizer(settings):
    from app.nemotron import NemotronRecognizer

    return NemotronRecognizer(settings)


@dataclass
class AudioPiece:
    kind: str
    segment_id: str
    pcm: bytes
    turn_id: str = ""
    ends_turn: bool = True


class AudioSegmenter:
    """Accept arbitrary PCM packet boundaries; VAD always receives exact 20 ms frames."""

    frame_bytes = 640

    def __init__(self, vad=None, silence_ms=900, max_ms=6000, preview_ms=1800):
        self.vad = vad or webrtcvad.Vad(2)
        self.silence_ms, self.max_ms, self.preview_ms = silence_ms, max_ms, preview_ms
        self.remainder = bytearray()
        self.preroll = deque(maxlen=10)
        self.frames: list[bytes] = []
        self.voiced = 0
        self.silence = 0
        self.preview_at = 0
        self.segment_id = ""
        self.turn_id = ""
        self.continuation = False

    def feed(self, data: bytes) -> list[AudioPiece]:
        self.remainder.extend(data)
        pieces = []
        while len(self.remainder) >= self.frame_bytes:
            frame = bytes(self.remainder[:self.frame_bytes])
            del self.remainder[:self.frame_bytes]
            voice = self.vad.is_speech(frame, 16000)
            if not self.frames:
                if not voice and not self.turn_id:
                    self.preroll.append(frame)
                    continue
                self.frames = list(self.preroll)
                self.preroll.clear()
                self.segment_id = str(uuid.uuid4())
                self.turn_id = self.turn_id or self.segment_id
                self.preview_at = 0
            self.frames.append(frame)
            self.voiced += int(voice)
            self.silence = 0 if voice else self.silence + 20
            duration = len(self.frames) * 20
            if self.silence >= self.silence_ms or duration >= self.max_ms:
                final = self.flush_segment(ends_turn=self.silence >= self.silence_ms)
                if final:
                    pieces.append(final)
            elif (voice and duration - self.preview_at >= self.preview_ms
                  and self.voiced >= 10):
                pieces.append(AudioPiece("partial", self.segment_id, b"".join(self.frames), self.turn_id, False))
                self.preview_at = duration
        return pieces

    def flush_segment(self, ends_turn=True) -> AudioPiece | None:
        result = None
        if self.voiced >= 10 or (self.continuation and (self.voiced or ends_turn)):
            pcm = b"".join(self.frames) if self.voiced else b""
            result = AudioPiece("final", self.segment_id, pcm, self.turn_id, ends_turn)
        if ends_turn or (not result and not self.continuation):
            self.turn_id, self.silence, self.continuation = "", 0, False
        elif result:
            self.continuation = True
        self.frames, self.voiced, self.preview_at = [], 0, 0
        return result

    def flush(self) -> list[AudioPiece]:
        result = self.flush_segment()
        self.remainder.clear()
        self.preroll.clear()
        return [result] if result else []


class AudioStream:
    """One bounded stream per capture. Finals take priority over disposable previews."""

    def __init__(self, recognizer, connection, room, settings, hub, on_final, capture_id=None,
                 speech_config=None, drafts=None):
        self.recognizer, self.connection, self.room = recognizer, connection, room
        self.settings, self.hub, self.on_final = settings, hub, on_final
        self.capture_id = capture_id
        self.turn = None
        self.drafts = drafts
        self.failed_turn = None
        # Copy interval values once. Admin saves never alter an in-flight capture.
        self.segmenter = AudioSegmenter(
            silence_ms=speech_config.silence_ms if speech_config else settings.speech_silence_ms,
            max_ms=speech_config.max_segment_ms if speech_config else settings.speech_max_segment_ms,
            preview_ms=speech_config.preview_ms if speech_config else settings.speech_preview_ms,
        )
        if getattr(recognizer, "streaming", False):
            # 320 ms encoder chunks; legacy preview interval is for full replays.
            self.segmenter.preview_ms = 320
        self.segment_state = None
        self.state_id = None
        self.finals = deque()
        self.partial = None
        self.wake = asyncio.Event()
        self.stopping = False
        self.processing = False
        self.worker = asyncio.create_task(self.run())

    def offer(self, piece):
        if piece.kind == "partial":
            # Do not catch up on old captions immediately after an inference.
            # The next live window will arrive naturally if the CPU can keep up.
            if self.processing or self.finals or self.stopping:
                return
            self.partial = piece
        else:
            if len(self.finals) >= self.settings.audio_queue_size:
                raise OverflowError("audio_queue_full")
            self.finals.append(piece)
            if self.partial and self.partial.segment_id == piece.segment_id:
                self.partial = None
        self.wake.set()

    def feed(self, data):
        for piece in self.segmenter.feed(data):
            self.offer(piece)

    def speaker_for(self, transcript):
        if self.room.mode == "remote":
            return self.connection.side
        if transcript.confidence < self.settings.language_confidence:
            return None
        if transcript.language == self.room.language_a:
            return "A"
        if transcript.language == self.room.language_b:
            return "B"
        return None

    def detach(self, flush=True):
        if not self.stopping:
            if flush:
                for piece in self.segmenter.flush():
                    # Reserve one final drain slot for the tail. No more audio is
                    # accepted after detach, so a full queue cannot lose the turn.
                    self.finals.append(piece)
            self.partial = None
            self.stopping = True
            self.wake.set()

    async def run(self):
        while True:
            await self.wake.wait()
            if self.finals:
                piece = self.finals.popleft()
            elif self.partial and not self.stopping:
                piece, self.partial = self.partial, None
            elif self.stopping:
                break
            else:
                self.wake.clear()
                continue

            if self.room.mode == "remote":
                language = self.room.language_a if self.connection.side == "A" else self.room.language_b
            else:
                # Shared microphones may contain either room language. The
                # recognizer uses this pair to constrain or validate detection;
                # unrecognized languages must not be assigned to either speaker.
                language = (self.room.language_a, self.room.language_b)
            turn_id = piece.turn_id or piece.segment_id
            if self.failed_turn == turn_id:
                continue
            started = time.monotonic()
            self.processing = True
            try:
                if self.state_id != piece.segment_id:
                    self.state_id = piece.segment_id
                    self.segment_state = (self.recognizer.new_stream()
                                          if getattr(self.recognizer, "streaming", False) else None)
                if self.segment_state is not None and piece.pcm:
                    result = await self.recognizer.stream_piece(
                        self.segment_state, piece.pcm, language, piece.kind == "final")
                    if result is None:
                        continue
                elif piece.kind == "partial":
                    if self.stopping:
                        continue
                    result = await self.recognizer.transcribe_preview(piece.pcm, language)
                    if result is None:
                        continue
                else:
                    result = (await self.recognizer.transcribe(piece.pcm, language)
                              if piece.pcm else Transcript("", "", 0))
                commit = piece.kind == "final"
                ended = commit and piece.ends_turn
                if not commit and (self.stopping or any(p.segment_id == piece.segment_id for p in self.finals)):
                    continue
                if not self.turn:
                    self.turn = LiveTurn(turn_id, self.room, self.connection.user_id, self.hub, self.drafts)
                await self.turn.update(result.text, self.speaker_for(result), commit=commit, final=ended)
                if ended:
                    if self.turn.text:
                        await self.on_final(self.turn.id, self.turn.text, self.turn.speaker)
                    await self.turn.close(clear=not self.turn.text)
                    self.turn = None
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Speech processing failed: room_id=%s", self.room.id)
                if piece.kind == 'final':
                    self.failed_turn = turn_id
                    if self.turn:
                        await self.turn.close(clear=True)
                        self.turn = None
                try:
                    correlated = {"capture_id": self.capture_id} if self.capture_id is not None else {}
                    await self.connection.send({"type": "error", "code": "speech_failed",
                                                "detail": "Không nhận dạng được đoạn nói. Hãy thử lại hoặc nhập chữ.", **correlated})
                except Exception:
                    pass
            finally:
                if piece.kind == "final":
                    self.segment_state = self.state_id = None
                self.processing = False
                logger.info("Speech kind=%s duration_ms=%d", piece.kind,
                            (time.monotonic() - started) * 1000)

    async def stop(self, flush=True):
        self.detach(flush=flush)
        try:
            await asyncio.wait_for(asyncio.shield(self.worker), timeout=DRAIN_TIMEOUT)
        except TimeoutError:
            logger.warning("Audio stream drain timed out, room_id=%s", self.room.id)
            self.worker.cancel()
            try:
                correlated = {"capture_id": self.capture_id} if self.capture_id is not None else {}
                await self.connection.send({"type": "error", "code": "speech_drain_timeout",
                                            "detail": "Một đoạn nói trước chưa xử lý xong do quá tải. Hãy kiểm tra hội thoại và nói lại phần bị thiếu.", **correlated})
            except Exception:
                pass
            # Native inference cannot be interrupted safely. Keep its semaphore and
            # drain slot until it actually returns instead of starting overlapping work.
            await asyncio.gather(self.worker, return_exceptions=True)
        except asyncio.CancelledError:
            self.worker.cancel()
            await asyncio.gather(self.worker, return_exceptions=True)
            raise
        finally:
            self.segment_state = self.state_id = None
            self.finals.clear()
            if self.turn:
                await self.turn.close(clear=True)
                self.turn = None
