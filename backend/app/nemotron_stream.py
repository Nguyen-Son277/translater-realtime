"""Incremental greedy RNNT for the local Nemotron 3.5 checkpoint (batch size one).

HF's generator-based generate stores decoding progress on the model and blocks on
next(generator). Use the encoder/decoder steps instead. No mutable capture state
is attached to the shared model and no worker waits for more audio.
"""
from dataclasses import dataclass, field

import numpy as np


@dataclass
class StreamState:
    frame: int = 0
    encoder: object = None
    padding: object = None
    decoder: object = None
    prediction: object = None
    tokens: list = field(default_factory=list)
    fallback: bool = False


def mel_chunks(processor, pcm, start, final):
    """Yield new, stable centered frames only; match offline STFT/pre-emphasis.

    PCM is the segmenter's bounded cumulative snapshot, so skipped previews
    cannot create holes. Include the preceding sample for pre-emphasis by
    starting at a whole hop beyond the left half-window.
    """
    import torch.nn.functional as F

    fe = processor.feature_extractor
    hop, half = fe.hop_length, fe.n_fft // 2
    samples = np.frombuffer(pcm, dtype='<i2')
    valid = len(samples) // hop
    if not final:
        valid = min(valid, (len(samples) - half) // hop + 1)
    overlap = half // hop + 1
    while start < valid:
        size = (processor.num_mel_frames_first_audio_chunk if start == 0
                else processor.num_mel_frames_per_audio_chunk)
        count = min(size, valid - start)
        if count < size and not final:
            break
        left = max(0, start - overlap)
        end = (start + count - 1) * hop + max(half, hop)
        audio = samples[left * hop:end].astype(np.float32) / 32768
        features = fe(audio, sampling_rate=16000, return_tensors='pt').input_features
        chunk = features[:, start-left:start-left+count]
        yield F.pad(chunk, (0, 0, 0, size-count)), count
        start += count


def advance(model, processor, state, pcm, locale, final):
    import torch
    from transformers.models.nemotron3_5_asr.generation_nemotron3_5_asr import (
        Nemotron3_5AsrRNNTDecoderCache,
    )

    blank = model.config.blank_token_id
    stride = model.config.encoder_config.subsampling_factor
    prompt = torch.tensor([processor.prompt_dictionary[locale]], device=model.device)
    with torch.inference_mode():
        for mel, count in mel_chunks(processor, pcm, state.frame, final):
            out = model.get_audio_features(
                mel.to(model.device, model.dtype), prompt_ids=prompt,
                num_lookahead_tokens=processor.default_num_lookahead_tokens,
                past_key_values=state.encoder, padding_cache=state.padding,
                use_cache=True, output_attention_mask=False,
            )
            state.encoder, state.padding = out.past_key_values, out.padding_cache
            if state.decoder is None:
                state.decoder = Nemotron3_5AsrRNNTDecoderCache(model.config)
                state.prediction = model.decoder(prompt.new_tensor([[blank]]), cache=state.decoder)
            # Never decode padded encoder frames from a short last chunk.
            before = (state.frame + stride - 1) // stride
            state.frame += count
            valid = (state.frame + stride - 1) // stride - before
            for frame in out.pooler_output[:, :valid].unbind(1):
                for _ in range(model.max_symbols_per_step):
                    token = model.joint(state.prediction, frame[:, None]).argmax(-1)
                    value = token.item()
                    if value == blank:
                        break
                    state.tokens.append(value)
                    state.prediction = model.decoder(token, cache=state.decoder)
    return [state.tokens]
