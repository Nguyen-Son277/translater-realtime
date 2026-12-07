import { PCM16Resampler } from './audio-resampler.js';

class PCMProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.resampler = new PCM16Resampler(sampleRate, options.processorOptions.module);
    this.send = buffer => this.port.postMessage(buffer, [buffer]);
    this.levelSum = 0;
    this.levelCount = 0;
    this.levelWindow = Math.max(512, Math.round(sampleRate * 0.065));
    this.port.onmessage = event => {
      if (event.data === 'flush') {
        this.resampler.flush(this.send);
        this.port.postMessage({ type: 'flushed' });
      }
    };
  }

  process(inputs, outputs) {
    const samples = inputs[0]?.[0];
    if (samples) {
      this.resampler.process(samples, this.send);
      for (let i = 0; i < samples.length; i++) this.levelSum += samples[i] * samples[i];
      this.levelCount += samples.length;
      if (this.levelCount >= this.levelWindow) {
        const rms = Math.sqrt(this.levelSum / this.levelCount);
        this.levelSum = 0;
        this.levelCount = 0;
        this.port.postMessage({ type: 'level', value: Math.min(1, rms * 5.5) });
      }
    }
    for (const output of outputs) for (const channel of output) channel.fill(0);
    return true;
  }
}

registerProcessor('pcm-processor', PCMProcessor);
