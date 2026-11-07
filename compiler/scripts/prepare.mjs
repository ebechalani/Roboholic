/**
 * Get the compiler ready.
 *
 *   node scripts/prepare.mjs            on Linux x86_64 (Vercel's install step): build the bundle
 *   node scripts/prepare.mjs --local    on this machine, with the Arduino IDE's own toolchain:
 *                                       build compiler/.cache/local for dev-server.mjs and the tests
 *
 * Options:
 *   --cache <dir>     where downloads are kept and reused (default compiler/.cache/downloads)
 *   --root <dir>      the tree to build (bundle: config.runtimeRoot, local: compiler/.cache/local).
 *                     A bundle must be built at the path it is unpacked to at run time, so change
 *                     this only for experiments.
 *   --out <file>      the packed bundle (default compiler/bundle/avr-bundle.tar.gz)
 *   --no-public       do not copy the bundle to public/avr-bundle.tar.gz
 *
 * Without --local on a machine that cannot run Arduino's Linux toolchain
 * (Windows, macOS, ARM) it says so and exits 0, so that running `npm install`
 * there does not fail. Any real failure exits 1, which fails a Vercel
 * deployment: better no deployment than one without a compiler.
 */
import path from 'node:path';
import { config } from '../lib/config.js';
import { prepareBundle, prepareLocal } from '../lib/prepare.js';

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 && at + 1 < args.length ? path.resolve(args[at + 1]) : undefined;
};
const local = args.includes('--local');
const log = (line) => console.log(`[prepare] ${line}`);

const started = Date.now();
try {
  if (local) {
    const manifest = await prepareLocal({ root: option('--root'), cacheDir: option('--cache'), log });
    log(`done: ${manifest.libraries.length} libraries, core ${manifest.core.version}, in ${Date.now() - started} ms`);
  } else if (process.platform !== 'linux' || process.arch !== 'x64') {
    log(
      `skipped: the bundle holds Arduino's Linux x86_64 toolchain and can only be built on Linux x86_64 ` +
        `(this is ${process.platform}/${process.arch}). For local use run: node scripts/prepare.mjs --local`,
    );
  } else {
    const result = await prepareBundle({
      root: option('--root') ?? config.runtimeRoot,
      cacheDir: option('--cache'),
      outFile: option('--out'),
      publicFile: args.includes('--no-public') ? null : undefined,
      log,
    });
    const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    log(
      `done: ${result.files} files, ${mb(result.unpackedBytes)} unpacked, ${mb(result.packedBytes)} packed, ` +
        `in ${(result.ms / 1000).toFixed(1)} s`,
    );
  }
} catch (error) {
  console.error(`[prepare] failed: ${error instanceof Error ? (error.stack ?? error.message) : error}`);
  process.exit(1);
}
