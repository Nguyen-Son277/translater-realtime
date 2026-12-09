import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeRmsLevel,
  floatToInt16Sample,
  PcmResampler,
  TARGET_SAMPLE_RATE,
} from '../src/pcmAudio.ts';

function collectInt16(packets: ArrayBuffer[]): number[] {
  const out: number[] = [];
  for (const packet of packets) {
    assert.equal(packet.byteLength % 2, 0);
    const view = new DataView(packet);
    for (let i = 0; i < packet.byteLength; i += 2) {
      out.push(view.getInt16(i, true));
    }
  }
  return out;
}

test('48 kHz and 44.1 kHz one-second inputs produce exactly 16,000 samples', () => {
  for (const rate of [48000, 44100]) {
    const resampler = new PcmResampler(rate, 1, 640);
    const input = new Float32Array(rate);
    for (let i = 0; i < rate; i++) {
      input[i] = Math.sin((2 * Math.PI * 440 * i) / rate) * 0.5;
    }
    const { packets, level } = resampler.pushFloat32(input, 1);
    const tail = resampler.flush();
    if (tail) packets.push(tail);
    const samples = collectInt16(packets);
    assert.equal(samples.length, TARGET_SAMPLE_RATE, `rate=${rate}`);
    assert.ok(level > 0.5, `expected audible level for sine wave at ${rate}`);
  }
});

test('chunk boundaries never alter resampled output', () => {
  const rate = 44100;
  const input = new Float32Array(4410);
  for (let i = 0; i < input.length; i++) {
    input[i] = Math.cos((2 * Math.PI * 300 * i) / rate) * 0.6;
  }

  const whole = new PcmResampler(rate, 1, 640);
  const wholePackets = whole.pushFloat32(input, 1).packets;
  const wholeTail = whole.flush();
  if (wholeTail) wholePackets.push(wholeTail);

  const chunked = new PcmResampler(rate, 1, 640);
  const chunkedPackets: ArrayBuffer[] = [];
  for (let offset = 0; offset < input.length; offset += 257) {
    const slice = input.subarray(offset, Math.min(offset + 257, input.length));
    chunkedPackets.push(...chunked.pushFloat32(slice, 1).packets);
  }
  const chunkedTail = chunked.flush();
  if (chunkedTail) chunkedPackets.push(chunkedTail);

  assert.deepEqual(collectInt16(wholePackets), collectInt16(chunkedPackets));
});

test('16 kHz mono int16 fast-path preserves exact little-endian samples', () => {
  const resampler = new PcmResampler(16000, 1, 160);
  const input = new Int16Array(320);
  for (let i = 0; i < input.length; i++) {
    input[i] = (i - 160) * 100;
  }
  const { packets } = resampler.pushBuffer(input.buffer, 'int16', 16000, 1);
  assert.equal(packets.length, 2);
  assert.equal(packets[0].byteLength, 320);
  assert.deepEqual(collectInt16(packets), Array.from(input));
});

test('stereo downmixes cleanly to mono and floatToInt16Sample clips bounds', () => {
  assert.equal(floatToInt16Sample(2.5), 32767);
  assert.equal(floatToInt16Sample(-2.5), -32768);
  assert.equal(floatToInt16Sample(0), 0);

  const resampler = new PcmResampler(16000, 2, 160);
  // Left = +0.5, Right = -0.5 -> Mono average = 0
  const stereo = new Float32Array(320 * 2);
  for (let f = 0; f < 320; f++) {
    stereo[f * 2] = 0.5;
    stereo[f * 2 + 1] = -0.5;
  }
  const { packets, level } = resampler.pushFloat32(stereo, 2);
  const samples = collectInt16(packets);
  assert.equal(samples.length, 320);
  assert.ok(samples.every((s) => s === 0));
  assert.equal(level, 0);
  assert.equal(computeRmsLevel(new Int16Array(160), true), 0);
});
