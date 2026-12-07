// A checkout can build the UI with Node alone. Refuse a stale prebuilt module.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const rust = new URL('../rust/', import.meta.url);
const digest = createHash('sha256');
for (const name of ['Cargo.toml', 'Cargo.lock', ...readdirSync(new URL('src/', rust)).sort().map(f => 'src/' + f)]) {
  digest.update(name).update('\0').update(readFileSync(new URL(name, rust))).update('\0');
}
export const sourceHash = digest.digest('hex');
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { rustSource } = await import('../src/web-core.generated.js');
  if (rustSource !== sourceHash) throw new Error('Rust browser source has changed: run npm run build:wasm.');
}
