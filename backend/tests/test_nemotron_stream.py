import asyncio
from types import SimpleNamespace

import numpy as np
import pytest

from app.config import Settings
from app.nemotron import NemotronRecognizer
from app.nemotron_stream import StreamState, mel_chunks
from app.speech import AudioPiece, AudioStream, Transcript


@pytest.mark.parametrize('samples', [320, 3999, 4000, 4089, 9137, 28753])
def test_mel_cursor_matches_offline_across_stft_boundaries(samples):
    torch = pytest.importorskip('torch')
    from transformers.models.nemotron_asr_streaming.feature_extraction_nemotron_asr_streaming import (
        NemotronAsrStreamingFeatureExtractor,
    )
    fe = NemotronAsrStreamingFeatureExtractor()
    proc = SimpleNamespace(feature_extractor=fe, num_mel_frames_first_audio_chunk=25,
                           num_mel_frames_per_audio_chunk=32)
    pcm = np.random.default_rng(123).integers(-30000, 30001, size=samples, dtype='<i2')
    reference = fe(pcm.astype(np.float32)/32768, sampling_rate=16000).input_features
    frames, cursor = [], 0
    for end, final in [(samples//2, False), (samples, True)]:
        for chunk, count in mel_chunks(proc, pcm[:end].tobytes(), cursor, final):
            assert chunk.shape[1] == (32 if cursor else 25)
            cursor += count
            frames.append(chunk[:, :count])
    assert cursor == samples // fe.hop_length
    torch.testing.assert_close(torch.cat(frames, dim=1), reference[:, :cursor], atol=3e-5, rtol=1e-4)


async def test_stream_state_isolated_across_capture_segment_and_abort():
    rec = NemotronRecognizer(Settings(_env_file=None, speech_streaming=True))
    rec.state = 'ready'
    states, calls = [], []

    def consume(state, pcm, lang, final):
        if not any(s is state for s in states):
            states.append(state)
        # A dropped preview never advanced this capture's cursor.
        calls.append((next(i for i, s in enumerate(states) if s is state), state.frame, len(pcm), final))
        state.frame = len(pcm)
        return Transcript('ok', lang, 1)

    rec.stream_sync = consume
    room = SimpleNamespace(id='r', mode='remote', language_a='en', language_b='vi')
    events = asyncio.Queue()

    async def broadcast(_, event):
        await events.put(event)

    async def finish(*args):
        pass

    def capture(side):
        return AudioStream(rec, SimpleNamespace(side=side, user_id=side), room, rec.settings,
                           SimpleNamespace(broadcast=broadcast), finish)

    a, b = capture('A'), capture('B')
    for mic in (a, b):
        mic.offer(AudioPiece('partial', 'same-id', bytes(640)))
        await asyncio.wait_for(events.get(), 2)
    assert a.segment_state is not b.segment_state
    async with rec.semaphore:
        a.offer(AudioPiece('partial', 'same-id', bytes(1280)))
        await asyncio.sleep(0)
    a.offer(AudioPiece('final', 'same-id', bytes(1920), 'turn', False))
    await asyncio.wait_for(events.get(), 2)
    a.offer(AudioPiece('final', 'next', bytes(320), 'turn', True))
    await asyncio.gather(a.stop(flush=False), b.stop(flush=False))
    assert [x[1:] for x in calls] == [(0, 640, False), (0, 640, False), (640, 1920, True), (0, 320, True)]
    assert len(states) == 3
    assert a.segment_state is b.segment_state is None


def test_failure_replays_entire_snapshot_and_disables_new_caches(monkeypatch):
    rec = NemotronRecognizer(Settings(_env_file=None, speech_streaming=True))
    state = StreamState(frame=25)
    full = bytes(32000)
    calls = []

    def fail(*args):
        raise RuntimeError('unsupported cache')

    monkeypatch.setattr('app.nemotron.advance', fail)
    rec.transcribe_sync = lambda pcm, lang: calls.append((pcm, lang))
    rec.stream_sync(state, full, 'en', True)
    assert calls == [(full, 'en')]
    assert state.fallback and rec.new_stream() is None
