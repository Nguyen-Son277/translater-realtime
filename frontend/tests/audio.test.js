import assert from 'node:assert/strict';
import { test } from 'node:test';
import { webCoreModule } from '../src/web-core.js';
import { PCM16Resampler } from '../public/audio-resampler.js';

function capture(rate, chunks) {
  const resampler = new PCM16Resampler(rate, webCoreModule);
  const samples = [];
  const send = buffer => samples.push(...new Int16Array(buffer));
  for (const chunk of chunks) resampler.process(Float32Array.from(chunk), send);
  resampler.flush(send);
  resampler.flush(send); // repeated stop requests do not duplicate the tail
  return samples;
}

test('48 kHz and 44.1 kHz produce exactly one second of 16 kHz audio', () => {
  for (const rate of [48000, 44100, 16000]) {
    const input = Float32Array.from({ length: rate }, (_, i) => .5 * Math.sin(i * 2 * Math.PI * 200 / rate));
    const output = capture(rate, [input]);
    assert.equal(output.length, 16000);
    assert.ok(output.some(value => value > 0));
    assert.ok(output.some(value => value < 0));
  }
});

test('audio packet boundaries never change resampled output', () => {
  const input = Float32Array.from({ length: 44100 }, (_, i) => Math.sin(i / 17));
  const expected = capture(44100, [input]);
  const chunks = [];
  for (let start = 0; start < input.length; start += 128) chunks.push(input.subarray(start, start + 128));
  const actual = capture(44100, chunks);
  assert.deepEqual(actual, expected);
});

test('PCM conversion clips and preserves polarity', () => {
  assert.deepEqual(capture(16000, [[2, -2, 0, 1, -1]]), [32767, -32768, 0, 32767, -32768]);
});
