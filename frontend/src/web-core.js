import encoded from './web-core.generated.js';
export const webCoreModule = new WebAssembly.Module(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)));
export const captionCore = new WebAssembly.Instance(webCoreModule).exports;

const encoder = new TextEncoder(), decoder = new TextDecoder();
export function roomReduce(op, fields) {
  const input = encoder.encode(JSON.stringify({ op, ...fields }));
  const ptr = captionCore.room_input(input.length);
  new Uint8Array(captionCore.memory.buffer, ptr, input.length).set(input);
  const length = captionCore.room_reduce();
  return JSON.parse(decoder.decode(new Uint8Array(captionCore.memory.buffer, captionCore.room_output(), length)));
}
