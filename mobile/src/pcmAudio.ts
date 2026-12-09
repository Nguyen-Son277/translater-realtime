export const TARGET_SAMPLE_RATE = 16000;
export const DEFAULT_PACKET_SAMPLES = 640; // 40 ms at 16 kHz (1,280 bytes)
export const MAX_PACKET_BYTES = 32000;

export function floatToInt16Sample(value: number): number {
  const clamped = value < -1 ? -1 : value > 1 ? 1 : value;
  const scaled = Math.floor(clamped * (clamped < 0 ? 32768 : 32767) + 0.5);
  return scaled < -32768 ? -32768 : scaled > 32767 ? 32767 : scaled;
}

export function computeRmsLevel(samples: ArrayLike<number>, isInt16 = false): number {
  const len = samples.length;
  if (len === 0) return 0;
  let sumSq = 0;
  const scale = isInt16 ? 1 / 32768 : 1;
  for (let i = 0; i < len; i++) {
    const v = samples[i] * scale;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / len);
  if (rms < 0.004) return 0;
  return Math.min(1, rms * 4.5);
}

function encodeInt16LE(samples: number[]): ArrayBuffer {
  const buf = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(i * 2, samples[i], true);
  }
  return buf;
}

/**
 * Streaming resampler & packetizer producing headerless 16 kHz mono 16-bit
 * signed little-endian PCM (s16le) packets compatible with rust/server audio.rs.
 * Algorithm mirrors frontend/rust/src/lib.rs Resampler.
 */
export class PcmResampler {
  private inputRate: number;
  private channels: number;
  private ratio: number;
  private remaining: number;
  private sum: number;
  private readonly packetSamples: number;
  private buffered: number[];

  constructor(
    inputSampleRate = TARGET_SAMPLE_RATE,
    channels = 1,
    packetSamples = DEFAULT_PACKET_SAMPLES,
  ) {
    this.packetSamples = Math.max(
      160,
      Math.min(packetSamples, Math.floor(MAX_PACKET_BYTES / 2)),
    );
    this.inputRate = TARGET_SAMPLE_RATE;
    this.channels = 1;
    this.ratio = 1;
    this.remaining = 1;
    this.sum = 0;
    this.buffered = [];
    this.reset(inputSampleRate, channels);
  }

  reset(inputSampleRate: number, channels = 1): void {
    const safeRate =
      Number.isFinite(inputSampleRate) && inputSampleRate >= 8000 && inputSampleRate <= 768000
        ? inputSampleRate
        : TARGET_SAMPLE_RATE;
    const safeChannels = Number.isInteger(channels) && channels >= 1 && channels <= 8 ? channels : 1;
    this.inputRate = safeRate;
    this.channels = safeChannels;
    this.ratio = safeRate / TARGET_SAMPLE_RATE;
    this.remaining = this.ratio;
    this.sum = 0;
    this.buffered = [];
  }

  private pushMonoFloatSample(sample: number): void {
    let available = 1.0;
    while (available > 1e-9) {
      const weight = available < this.remaining ? available : this.remaining;
      this.sum += sample * weight;
      available -= weight;
      this.remaining -= weight;
      if (this.remaining < 1e-9) {
        const avg = this.sum / this.ratio;
        this.buffered.push(floatToInt16Sample(avg));
        this.sum = 0;
        this.remaining = this.ratio;
      }
    }
  }

  private drainPackets(): ArrayBuffer[] {
    const packets: ArrayBuffer[] = [];
    while (this.buffered.length >= this.packetSamples) {
      const chunk = this.buffered.splice(0, this.packetSamples);
      packets.push(encodeInt16LE(chunk));
    }
    return packets;
  }

  pushFloat32(samples: Float32Array, channels = this.channels): {
    packets: ArrayBuffer[];
    level: number;
  } {
    const ch = Math.max(1, channels);
    const frameCount = Math.floor(samples.length / ch);
    if (frameCount === 0) return { packets: [], level: 0 };

    let sumSq = 0;
    for (let f = 0; f < frameCount; f++) {
      let mono = 0;
      if (ch === 1) {
        mono = samples[f];
      } else {
        const base = f * ch;
        for (let c = 0; c < ch; c++) {
          mono += samples[base + c];
        }
        mono /= ch;
      }
      sumSq += mono * mono;
      this.pushMonoFloatSample(mono);
    }

    const rms = Math.sqrt(sumSq / frameCount);
    const level = rms < 0.004 ? 0 : Math.min(1, rms * 4.5);
    return { packets: this.drainPackets(), level };
  }

  pushInt16(samples: Int16Array, channels = this.channels): {
    packets: ArrayBuffer[];
    level: number;
  } {
    const ch = Math.max(1, channels);
    const frameCount = Math.floor(samples.length / ch);
    if (frameCount === 0) return { packets: [], level: 0 };

    // Fast path: already 16 kHz mono int16 — copy directly without float resampling.
    if (this.inputRate === TARGET_SAMPLE_RATE && ch === 1) {
      const level = computeRmsLevel(samples, true);
      for (let i = 0; i < frameCount; i++) {
        this.buffered.push(samples[i]);
      }
      return { packets: this.drainPackets(), level };
    }

    let sumSq = 0;
    for (let f = 0; f < frameCount; f++) {
      let mono = 0;
      if (ch === 1) {
        mono = samples[f] / 32768;
      } else {
        const base = f * ch;
        for (let c = 0; c < ch; c++) {
          mono += samples[base + c];
        }
        mono = mono / (ch * 32768);
      }
      sumSq += mono * mono;
      this.pushMonoFloatSample(mono);
    }

    const rms = Math.sqrt(sumSq / frameCount);
    const level = rms < 0.004 ? 0 : Math.min(1, rms * 4.5);
    return { packets: this.drainPackets(), level };
  }

  pushBuffer(
    buffer: ArrayBuffer,
    encoding: 'int16' | 'float32',
    sampleRate: number,
    channels: number,
  ): { packets: ArrayBuffer[]; level: number } {
    if (
      sampleRate > 0 &&
      channels > 0 &&
      (sampleRate !== this.inputRate || channels !== this.channels)
    ) {
      this.reset(sampleRate, channels);
    }
    if (encoding === 'float32') {
      const len = Math.floor(buffer.byteLength / 4);
      if (len === 0) return { packets: [], level: 0 };
      return this.pushFloat32(new Float32Array(buffer, 0, len), channels);
    }
    const len = Math.floor(buffer.byteLength / 2);
    if (len === 0) return { packets: [], level: 0 };
    return this.pushInt16(new Int16Array(buffer, 0, len), channels);
  }

  flush(): ArrayBuffer | null {
    if (this.buffered.length === 0) return null;
    const remainder = this.buffered.splice(0, this.buffered.length);
    return encodeInt16LE(remainder);
  }
}
