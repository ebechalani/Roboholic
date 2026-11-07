/**
 * The oracle: build the test corpus with the Arduino IDE's own arduino-cli
 * and store each HEX next to its sketch (test/fixtures/corpus/<name>.hex).
 * The end-to-end tests then require this service to produce the same bytes.
 *
 *   node scripts/oracle.mjs [--only <name>] [--show]
 *
 * It needs the Arduino IDE 2 on this machine, with the AVR core installed.
 * It never changes that installation: it runs arduino-cli with its own
 * config file under compiler/.cache/oracle/service, which reads the IDE's
 * data directory (toolchain, core) and keeps the libraries, downloads and
 * build cache in the sandbox. The libraries are the pinned zips from
 * libraries.json, unpacked the way the IDE's library manager names them.
 *
 * Override the locations with ARDUINO_CLI and ARDUINO_DATA_DIR.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fetchVerified, unzip } from '../lib/archive.js';
import { pinnedLibraries, serviceDir } from '../lib/config.js';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const show = args.includes('--show');

const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
const cli =
  process.env.ARDUINO_CLI ??
  path.join(localAppData, 'Programs', 'Arduino IDE', 'resources', 'app', 'lib', 'backend', 'resources', 'arduino-cli.exe');
const dataDir = process.env.ARDUINO_DATA_DIR ?? path.join(localAppData, 'Arduino15');
const sandbox = path.join(serviceDir, '.cache', 'oracle', 'service');
const corpusDir = path.join(serviceDir, 'test', 'fixtures', 'corpus');
const slash = (p) => p.replace(/\\/g, '/');

if (!existsSync(cli)) {
  console.error(`arduino-cli was not found at ${cli}.\nInstall the Arduino IDE 2, or point ARDUINO_CLI at arduino-cli.`);
  process.exit(1);
}

// 1. The sandbox: our own config, our own copy of the pinned libraries.
mkdirSync(sandbox, { recursive: true });
const configFile = path.join(sandbox, 'arduino-cli.yaml');
writeFileSync(
  configFile,
  [
    'board_manager:',
    '    additional_urls: []',
    'build_cache:',
    `    path: ${slash(path.join(sandbox, 'build-cache'))}`,
    'directories:',
    `    data: ${slash(dataDir)}`,
    `    downloads: ${slash(path.join(sandbox, 'downloads'))}`,
    `    user: ${slash(path.join(sandbox, 'user'))}`,
    'updater:',
    '    enable_notification: false',
    '',
  ].join('\n'),
);
const libraryRoot = path.join(sandbox, 'user', 'libraries');
rmSync(libraryRoot, { recursive: true, force: true });
for (const library of pinnedLibraries) {
  const zip = await fetchVerified({ ...library, cacheDir: path.join(serviceDir, '.cache', 'downloads') });
  unzip(zip, path.join(libraryRoot, library.dir), { strip: 1 });
}

// 2. Every sketch of the corpus through arduino-cli.
const names = readdirSync(corpusDir)
  .filter((file) => file.endsWith('.ino'))
  .map((file) => file.slice(0, -4))
  .filter((name) => !only || name === only)
  .sort();
let failed = 0;
for (const name of names) {
  const work = path.join(sandbox, 'work', name);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(path.join(work, 'sketch'), { recursive: true });
  copyFileSync(path.join(corpusDir, `${name}.ino`), path.join(work, 'sketch', 'sketch.ino'));
  const started = Date.now();
  const run = spawnSync(
    cli,
    ['--config-file', configFile, 'compile', '--fqbn', 'arduino:avr:uno', '--build-path', path.join(work, 'build'), '--verbose', path.join(work, 'sketch')],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  writeFileSync(path.join(work, 'oracle.log'), `${run.stdout}\n--- stderr ---\n${run.stderr}`);
  const hexFile = path.join(work, 'build', 'sketch.ino.hex');
  if (run.status !== 0 || !existsSync(hexFile)) {
    failed += 1;
    console.log(`FAILED   ${name} (exit ${run.status})\n${run.stderr}`);
    continue;
  }
  copyFileSync(hexFile, path.join(corpusDir, `${name}.hex`));
  const used = [...run.stdout.matchAll(/^Using library (.+?) at version (\S+) in folder: (.+?)\s*$/gm)];
  console.log(
    `oracle   ${name}: ${readFileSync(hexFile).length} bytes of hex, ${Date.now() - started} ms` +
      (used.length ? `, libraries: ${used.map((m) => `${m[1]} ${m[2]}`).join(', ')}` : ''),
  );
  if (show) {
    for (const m of used) console.log(`           ${m[1]} ${m[2]} <- ${m[3]}`);
    const link = run.stdout.split(/\r?\n/).find((line) => line.includes('-fuse-linker-plugin'));
    if (link) {
      const objects = [...link.matchAll(/"([^"]+\.(?:o|a))"/g)].map((m) => slash(m[1]).replace(slash(path.join(work, 'build')) + '/', ''));
      console.log(`           link: ${objects.join(' ')}`);
    }
  }
}
process.exit(failed ? 1 : 0);
