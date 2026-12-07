"""Private stdio adapter for Rust: only tensor inference stays in Python.

One long-lived model. Rust owns room identity, audio buffering, VAD and turns.
No network listener, session cookies, SQLite access, or translation credentials.
"""

import base64
import json
import logging
import os
import sys
from types import SimpleNamespace

# Model libraries occasionally print diagnostics to stdout. Keep the protocol
# on its own descriptor so diagnostics never corrupt a reply.
protocol = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
os.dup2(2, 1)


def reply(**payload):
    print(json.dumps(payload, ensure_ascii=False), file=protocol)


def flag(name, default="false"):
    return os.getenv(name, default).lower() in ("true", "1", "on", "yes")


def main():
    from app.nemotron import NemotronRecognizer

    device = os.getenv("SPEECH_DEVICE", "cpu")
    settings = SimpleNamespace(
        speech_enabled=True,
        speech_model=os.getenv("SPEECH_MODEL", "nvidia/nemotron-3.5-asr-streaming-0.6b"),
        speech_cpu_threads=int(os.getenv("SPEECH_CPU_THREADS", "4")),
        speech_device=device,
        speech_download_root=os.getenv("SPEECH_DOWNLOAD_ROOT", "./models"),
        speech_quantize=flag("SPEECH_QUANTIZE", "true" if device == "cpu" else "false"),
        speech_streaming=flag("SPEECH_STREAMING", "true"),
    )
    model = NemotronRecognizer(settings)
    model.model = model.load_sync()
    model.transcribe_sync(bytes(32000), "en")
    reply(ready=True)
    states = {}
    for line in sys.stdin.buffer:
        try:
            request = json.loads(line)
            pcm = base64.b64decode(request["pcm"], validate=True)
            if len(pcm) > 320000 or len(pcm) % 2:
                raise ValueError("invalid pcm")
            segment = request["segment"]
            if model.streaming and pcm and not request["final"]:
                # A disconnected capture may never submit a final packet. Bound
                # abandoned caches; a cache miss can replay the cumulative PCM.
                if segment not in states and len(states) >= 16:
                    del states[next(iter(states))]
                state = states.setdefault(segment, model.new_stream())
                result = model.stream_sync(state, pcm, request["language"], False)
            else:
                # Run full-context decoding on final commits so streaming lookahead
                # lag never clips the final syllable, punctuation, or language tag.
                states.pop(segment, None)
                result = model.transcribe_sync(pcm, request["language"])
            reply(text=result.text, language=result.language, confidence=result.confidence)
        except Exception:
            logging.exception("Speech inference failed")
            reply(error="speech_failed")


if __name__ == "__main__":
    main()
