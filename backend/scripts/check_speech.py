"""Warm, paced ASR replay through AudioStream. Never print audio or transcripts."""
import argparse
import asyncio
import json
import os
import time
from pathlib import Path
from types import SimpleNamespace

import librosa
import numpy as np

from app.config import LANGUAGES, Settings
from app.nemotron import NemotronRecognizer
from app.speech import AudioStream


class TimedRecognizer(NemotronRecognizer):
    async def run_sync(self, func, *args):
        # Called after acquiring the shared inference semaphore. Capture the time
        # in the thread to include executor scheduling in queue, not inference.
        capture = asyncio.current_task().capture
        offered = capture.offered.get(id(args[1] if func == self.stream_sync else args[0]))

        def timed():
            start = time.monotonic()
            try:
                return func(*args)
            finally:
                capture.inference += time.monotonic() - start
                if offered is not None:
                    capture.queue += start - offered

        return await super().run_sync(timed)


class Capture(AudioStream):
    def offer(self, piece):
        self.offered[id(piece.pcm)] = time.monotonic()
        super().offer(piece)


def distance(source, target):
    row = list(range(len(target) + 1))
    for i, x in enumerate(source, 1):
        new = [i]
        for j, y in enumerate(target, 1):
            new.append(min(new[-1]+1, row[j]+1, row[j-1]+(x != y)))
        row = new
    return row[-1]


async def replay(rec, pcm, language, reference):
    start = time.monotonic()
    first, final, parts = None, None, []

    async def broadcast(_room, event):
        nonlocal first
        if first is None and event['text']:
            first = time.monotonic() - start

    async def finish(_turn, text, _speaker):
        nonlocal final
        final = time.monotonic() - start
        parts.append(text)

    async def failed(_event):
        raise RuntimeError('ASR replay failed')

    room = SimpleNamespace(id='benchmark', language_a=language if language != 'auto' else 'en',
                           language_b='vi', mode='remote' if language != 'auto' else 'shared')
    stream = Capture(rec, SimpleNamespace(side='A', user_id='benchmark', send=failed), room,
                     rec.settings, SimpleNamespace(broadcast=broadcast), finish)
    stream.worker.capture = stream
    stream.offered = {}
    stream.inference = stream.queue = 0.
    duration = len(pcm) / 32000
    for offset in range(0, len(pcm), 640):
        end = min(len(pcm), offset+640)
        await asyncio.sleep(max(0., start + end/32000 - time.monotonic()))
        stream.feed(pcm[offset:end])
    # Register the manual stop tail in the same queue as VAD-triggered finals.
    for piece in stream.segmenter.flush():
        stream.offer(piece)
    await stream.stop(flush=False)
    if stream.failed_turn or not parts:
        raise RuntimeError('No completed transcript; use a sample containing clear speech')
    metrics = dict(first_s=first, final_s=final, queue_s=stream.queue,
                   inference_s=stream.inference, rtf=stream.inference/duration)
    if reference:
        actual = ' '.join(parts).casefold().split()
        expected = reference.casefold().split()
        metrics['wer'] = distance(expected, actual)/len(expected)
        chars = ''.join(expected)
        metrics['cer'] = distance(chars, ''.join(actual))/len(chars)
    return metrics


async def benchmark(args, settings, pcm, reference):
    rec = TimedRecognizer(settings)
    rec.model = await asyncio.to_thread(rec.load_sync)
    rec.state = 'ready'
    await replay(rec, pcm, args.language, reference)  # warm same path incl. VAD and optional caches
    rows = []
    for _ in range(args.repeat):
        rows.extend(await asyncio.gather(*(replay(rec, pcm, args.language, reference)
                                          for _ in range(args.mics))))
    summary = {k: dict(zip(('median', 'p95'), np.percentile([row[k] for row in rows], [50, 95]).round(4), strict=True))
               for k in rows[0]}
    print(json.dumps(dict(streaming=rec.streaming, int8=rec.quantized, threads=settings.speech_cpu_threads,
                          mics=args.mics, samples=len(rows), audio_seconds=len(pcm)/32000,
                          metrics=summary), indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file')
    parser.add_argument('--reference', type=Path, help='UTF-8 transcript of selected audio (not logged)')
    parser.add_argument('--language', default='auto', choices=['auto', *LANGUAGES])
    parser.add_argument('--seconds', type=float, default=6)
    parser.add_argument('--repeat', type=int, default=3)
    parser.add_argument('--mics', type=int, choices=[1, 2], default=1)
    parser.add_argument('--threads', type=int, choices=range(1, 65))
    parser.add_argument('--streaming', action=argparse.BooleanOptionalAction)
    parser.add_argument('--quantize', action=argparse.BooleanOptionalAction)
    args = parser.parse_args()
    if not 0 < args.seconds <= 10 or not 1 <= args.repeat <= 20:
        parser.error('--seconds must be in (0, 10]; --repeat in [1, 20]')
    os.environ['HF_HUB_OFFLINE'] = '1'
    settings = Settings(**{k: v for k, v in [('speech_cpu_threads', args.threads),
                           ('speech_streaming', args.streaming), ('speech_quantize', args.quantize)] if v is not None})
    reference = args.reference.read_text().strip() if args.reference else ''
    audio, _ = librosa.load(args.file, sr=16000, mono=True, duration=args.seconds)
    pcm = (np.clip(audio, -1, 1)*32767).astype('<i2').tobytes()
    asyncio.run(benchmark(args, settings, pcm, reference))


if __name__ == '__main__':
    main()
