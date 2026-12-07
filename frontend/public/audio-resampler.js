// AudioWorklet glue. Rust retains the fractional sample clock across callbacks.
export class PCM16Resampler {
  constructor(inputRate, module) {
    this.core = new WebAssembly.Instance(module).exports;
    if (!this.core.pcm_reset(inputRate)) throw new RangeError('Unsupported microphone sample rate');
    this.capacity = this.core.pcm_capacity();
    this.input = new Float32Array(this.core.memory.buffer, this.core.pcm_input(), this.capacity);
  }
  sendPacket(length, send) {
    if (!length) return;
    // Wasm memory is little-endian. Copy the range into a transferable ArrayBuffer.
    const offset = this.core.pcm_packet();
    send(this.core.memory.buffer.slice(offset, offset + length * 2));
  }
  process(samples, send) {
    for (let offset = 0; offset < samples.length; offset += this.capacity) {
      const block = samples.subarray(offset, offset + this.capacity);
      this.input.set(block);
      this.sendPacket(this.core.pcm_packet_push(block.length), send);
    }
  }
  flush(send) { this.sendPacket(this.core.pcm_flush(), send); }
}
