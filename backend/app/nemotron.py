"""Nemotron segment and optional incremental recognizers."""
import logging
import re
from collections import Counter

import numpy as np

from app.lang_detect import detect_allowed_language
from app.nemotron_stream import StreamState, advance
from app.speech import SpeechRecognizer, Transcript

logger = logging.getLogger(__name__)

# Explicit locales keep app language codes independent of tokenizer defaults.
LOCALES = {
    "vi": "vi-VN", "en": "en-US", "ja": "ja-JP", "ko": "ko-KR",
    "zh": "zh-CN", "fr": "fr-FR", "de": "de-DE", "es": "es-ES",
}
LANGUAGE_TAG = re.compile(r"<([a-z]{2,3})-[A-Z]{2}>")


class NemotronRecognizer(SpeechRecognizer):
    def __init__(self, settings):
        super().__init__(settings)
        self.processor = None
        self.quantized = False
        self.streaming = getattr(settings, "speech_streaming", False)

    def load_sync(self):
        import torch
        from transformers import AutoModelForRNNT, AutoProcessor

        torch.set_num_threads(self.settings.speech_cpu_threads)
        if self.settings.speech_device == "cpu" and hasattr(torch, "set_num_interop_threads"):
            try:
                torch.set_num_interop_threads(1)
            except RuntimeError:
                pass
        options = {"cache_dir": self.settings.speech_download_root}
        self.processor = AutoProcessor.from_pretrained(self.settings.speech_model, **options)
        if self.processor.feature_extractor.sampling_rate != 16000:
            raise ValueError("Speech model must accept 16 kHz audio")
        def fresh_model():
            model = AutoModelForRNNT.from_pretrained(self.settings.speech_model, **options)
            model.to(self.settings.speech_device)
            model.eval()
            return model

        model = fresh_model()
        if self.settings.speech_device == "cpu" and getattr(self.settings, "speech_quantize", False):
            try:
                # Quantize only the heavy Conformer encoder; keeping decoder/joint in FP32
                # preserves streaming RNNT token emission and accuracy at ~100 ms/step.
                target = getattr(model, "encoder", model)
                torch.ao.quantization.quantize_dynamic(target, {torch.nn.Linear}, dtype=torch.qint8, inplace=True)
                self.model = model
                for language in ("en", None):
                    self.transcribe_sync(bytes(32000), language)
                self.quantized = True
            except Exception:
                logger.warning("int8 warm-up failed; restoring FP32 checkpoint", exc_info=True)
                self.model = model = None
            if model is None:
                model = fresh_model()
        return model

    def transcribe_sync(self, pcm: bytes, language: str | tuple[str, ...] | None) -> Transcript:
        import torch

        language, allowed = self.languages(language)
        if len(pcm) % 2:
            raise ValueError("PCM must contain complete 16-bit samples")
        if not pcm:
            return Transcript("", language or "", 0.0)

        audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
        inputs = self.processor(
            audio, sampling_rate=16000, language=LOCALES.get(language, "auto"),
            return_tensors="pt",
        )
        inputs = inputs.to(self.model.device, dtype=self.model.dtype)
        with torch.inference_mode():
            output = self.model.generate(**inputs, return_dict_in_generate=True, max_new_tokens=512)
        return self.decode(output.sequences, language, allowed)

    @staticmethod
    def languages(language):
        allowed = tuple(dict.fromkeys(language)) if isinstance(language, (tuple, list)) else ()
        if isinstance(language, (tuple, list)):
            language = allowed[0] if len(allowed) == 1 else None
        if language == "auto":
            language = None
        if language is not None and language not in LOCALES:
            raise ValueError(f"Unsupported speech language: {language}")
        return language, allowed

    def stream_sync(self, state, pcm, language, final):
        if not state.fallback:
            try:
                prompt, allowed = self.languages(language)
                sequences = advance(self.model, self.processor, state, pcm, LOCALES.get(prompt, "auto"), final)
                return self.decode(sequences, prompt, allowed) if sequences[0] else Transcript("", prompt or "", 0)
            except Exception:
                logger.warning("Streaming unavailable; replaying bounded segment", exc_info=True)
                state.fallback = True
                self.streaming = False
        return self.transcribe_sync(pcm, language)

    def new_stream(self):
        return StreamState() if self.streaming else None

    async def stream_piece(self, state, pcm, language, final):
        if self.state != "ready":
            raise RuntimeError("speech_unavailable")
        if not final and self.semaphore.locked():
            return None
        async with self.semaphore:
            return await self.run_sync(self.stream_sync, state, pcm, language, final)

    @staticmethod
    def _select_tag(tags: list[str], allowed: tuple[str, ...]) -> str:
        if not tags:
            return ""
        if allowed:
            in_room = [tag for tag in tags if tag in allowed]
            if in_room:
                counts = Counter(in_room)
                best_count = max(counts.values())
                for tag in reversed(in_room):
                    if counts[tag] == best_count:
                        return tag
        return tags[-1]

    def decode(self, sequences, language, allowed):
        raw = self.processor.batch_decode(sequences, skip_special_tokens=False)[0]
        text = self.processor.batch_decode(sequences, skip_special_tokens=True)[0].strip()
        # Defensive removal if a tokenizer does not mark language tags as special.
        text = LANGUAGE_TAG.sub("", text).strip()
        if language:
            accepted = language in LOCALES and (not allowed or language in allowed)
            return Transcript(text[:4000], language, 1.0 if accepted else 0.0)

        tag_lang = self._select_tag(LANGUAGE_TAG.findall(raw), allowed)
        text_lang, strong_script = detect_allowed_language(text, allowed)

        if strong_script:
            detected, accepted = text_lang, True
        elif tag_lang and tag_lang in LOCALES and (not allowed or tag_lang in allowed):
            detected, accepted = tag_lang, True
        elif text_lang and not tag_lang:
            detected, accepted = text_lang, True
        else:
            detected = tag_lang
            accepted = detected in LOCALES and (not allowed or detected in allowed)
        return Transcript(text[:4000], detected, 1.0 if accepted else 0.0)
