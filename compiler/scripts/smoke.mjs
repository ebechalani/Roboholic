/**
 * Compile the test corpus and compare every HEX with the Arduino IDE's.
 *
 *   node scripts/smoke.mjs                         in this process, with this machine's toolchain
 *                                                  (bundle mode on Linux: unpacked on the first request)
 *   node scripts/smoke.mjs --url <base> --token <Firebase ID token>
 *                                                  against a running service, e.g. a Vercel deployment
 *
 * Prints one line per sketch with its time, the first one marked "cold"
 * (in-process it includes unpacking the bundle), and exits 1 when any HEX
 * differs from test/fixtures/corpus/*.hex or blink-serial.hex.
 */
import http from 'node:http';
import { createRateLimiter } from '../lib/ratelimit.js';
import { createCompileHandler } from '../lib/service.js';
import { corpus, hexRecords } from '../test/helpers.mjs';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
let base = option('--url')?.replace(/\/+$/, '');
const token = option('--token') ?? 'local.smoke.test';

let server;
if (!base) {
  // The real handler and the real toolchain loading; only the token check is left out.
  server = http.createServer(
    createCompileHandler({
      verify: async () => ({ uid: 'smoke' }),
      limiter: createRateLimiter([{ windowMs: 60_000, max: 10_000 }]),
      log: (line) => console.log(`  [service] ${line}`),
    }),
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
}

let failed = 0;
const times = [];
for (const [i, sketch] of corpus().entries()) {
  const started = Date.now();
  const response = await fetch(`${base}/api/compile`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sketch: sketch.ino, board: 'uno' }),
  });
  const json = await response.json().catch(() => ({}));
  const ms = Date.now() - started;
  let verdict;
  if (response.status !== 200 || json.ok !== true) {
    verdict = `FAILED (HTTP ${response.status}: ${JSON.stringify(json.errors ?? json.message ?? json).slice(0, 300)})`;
    failed += 1;
  } else if (JSON.stringify(hexRecords(json.hex)) === JSON.stringify(hexRecords(sketch.hex))) {
    verdict = `same HEX as the IDE (${hexRecords(json.hex).length} records, program ${json.sizes.program} B, data ${json.sizes.data} B)`;
  } else {
    verdict = `DIFFERENT HEX (${hexRecords(json.hex).length} records, the IDE's has ${hexRecords(sketch.hex).length})`;
    failed += 1;
  }
  if (i > 0) times.push(ms);
  console.log(`${i === 0 ? 'cold' : 'warm'} ${String(ms).padStart(6)} ms  ${sketch.name.padEnd(16)} ${verdict}`);
}
if (times.length) {
  const sorted = [...times].sort((a, b) => a - b);
  console.log(`warm requests: min ${sorted[0]} ms, median ${sorted[Math.floor(sorted.length / 2)]} ms, max ${sorted[sorted.length - 1]} ms`);
}
console.log(failed ? `${failed} sketch(es) failed` : 'every HEX is the same as the IDE\'s');
server?.close();
process.exit(failed ? 1 : 0);
