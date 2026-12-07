// Exercise the real AudioWorklet with an oscillator (no microphone permission).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
const assets = new Map([
  ['/audio-worklet.js', '../public/audio-worklet.js'], ['/audio-resampler.js', '../public/audio-resampler.js'],
  ['/web-core.js', '../src/web-core.js'], ['/web-core.generated.js', '../src/web-core.generated.js'],
]);
const server = createServer(async (req, res) => {
  if (req.url === '/') { res.end('<title>Microphone verification</title>'); return; }
  if (!assets.has(req.url)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': 'text/javascript' });
  res.end(await readFile(new URL(assets.get(req.url), import.meta.url)));
});
await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:' + server.address().port);
  const result = await page.evaluate(async () => {
    const { webCoreModule } = await import('/web-core.js');
    const context = new AudioContext({ sampleRate: 44100 });
    await context.audioWorklet.addModule('/audio-worklet.js');
    const node = new AudioWorkletNode(context, 'pcm-processor', { processorOptions: { module: webCoreModule } });
    const oscillator = context.createOscillator();
    oscillator.connect(node).connect(context.destination);
    oscillator.start();
    try {
      return await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('No PCM packet after five seconds')), 5000);
        node.onprocessorerror = () => { clearTimeout(timeout); reject(new Error('AudioWorklet processor failed')); };
        node.port.onmessage = ({ data }) => {
          if (!(data instanceof ArrayBuffer)) return;
          clearTimeout(timeout);
          const pcm = new Int16Array(data);
          resolve([pcm.length, Math.max(...pcm), Math.min(...pcm)]);
        };
      });
    } finally { oscillator.stop(); await context.close(); }
  });
  assert.ok(result[0] >= 1600 && result[1] > 0 && result[2] < 0, 'expected a 100 ms PCM packet with both polarities');
  console.log('Chromium AudioWorklet received ' + result[0] + ' PCM samples from Rust/Wasm.');
} finally { await browser?.close(); server.close(); }
