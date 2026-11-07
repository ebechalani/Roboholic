/**
 * Refresh the ino.js fixtures from the oracle: the Arduino IDE's own
 * arduino-cli. For every folder here that holds a sketch.ino, the oracle's
 * sketch.ino.cpp is written next to it as expected.cpp, with the sketch's
 * path in the #line directives replaced by "sketch.ino".
 *
 *   node compiler/test/fixtures/ino/regenerate.mjs [name ...]   only these fixtures
 *   node compiler/test/fixtures/ino/regenerate.mjs --zero1      also (re)import the ZERO1 examples
 *   node compiler/test/fixtures/ino/regenerate.mjs --setup      write the sandbox and install what it needs
 *   node compiler/test/fixtures/ino/regenerate.mjs --jobs 4     run four arduino-cli at a time (default one)
 *
 * It never changes the Arduino IDE's own setup. arduino-cli runs with the
 * config file compiler/.cache/oracle/arduino-cli.yaml, whose data, user,
 * download and build-cache directories all live in that (gitignored)
 * sandbox. `--setup` installs the AVR core 1.8.8 and the libraries the ZERO1
 * examples include into the sandbox, at the versions the compile service pins.
 *
 * Override the location of arduino-cli with ARDUINO_CLI.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const compilerDir = path.resolve(here, '..', '..', '..');
const repoDir = path.resolve(compilerDir, '..');
const sandbox = path.join(compilerDir, '.cache', 'oracle');
const configFile = path.join(sandbox, 'arduino-cli.yaml');
const workDir = path.join(sandbox, 'fixtures');
const zero1Dir = path.join(repoDir, 'src', 'lib', 'arduino-lab', 'examples', 'zero1');
const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
const cli =
  process.env.ARDUINO_CLI ??
  path.join(localAppData, 'Programs', 'Arduino IDE', 'resources', 'app', 'lib', 'backend', 'resources', 'arduino-cli.exe');
const slash = (p) => p.replace(/\\/g, '/');

/** The libraries the ZERO1 examples need, at the versions in compiler/libraries.json. */
const LIBRARIES = [
  'Servo@1.3.0',
  'LiquidCrystal I2C@1.1.2',
  'DHT sensor library@1.4.7',
  'Adafruit Unified Sensor@1.1.15',
  'Adafruit NeoPixel@1.15.5',
  'NewPing@1.9.7',
];

const args = process.argv.slice(2);
const names = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--jobs');

if (!existsSync(cli)) {
  console.error(`arduino-cli was not found at ${cli}.\nInstall the Arduino IDE 2, or point ARDUINO_CLI at arduino-cli.`);
  process.exit(1);
}

function run(argv) {
  const r = spawnSync(cli, ['--config-file', configFile, ...argv], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`arduino-cli ${argv.join(' ')} failed:\n${r.stderr}${r.stdout}`);
  return r.stdout;
}

if (args.includes('--setup')) {
  mkdirSync(sandbox, { recursive: true });
  writeFileSync(
    configFile,
    [
      'board_manager:',
      '    additional_urls: []',
      'build_cache:',
      `    path: ${slash(path.join(sandbox, 'build-cache'))}`,
      'directories:',
      '    builtin:',
      `        libraries: ${slash(path.join(sandbox, 'data', 'libraries'))}`,
      `    data: ${slash(path.join(sandbox, 'data'))}`,
      `    downloads: ${slash(path.join(sandbox, 'downloads'))}`,
      `    user: ${slash(path.join(sandbox, 'user'))}`,
      'updater:',
      '    enable_notification: false',
      '',
    ].join('\n'),
  );
  run(['core', 'update-index']);
  run(['core', 'install', 'arduino:avr@1.8.8']);
  run(['lib', 'update-index']);
  for (const lib of LIBRARIES) run(['lib', 'install', lib]);
  console.log('sandbox ready');
}

if (!existsSync(configFile)) {
  console.error(`No oracle sandbox yet (${configFile}). Run this script once with --setup.`);
  process.exit(1);
}

if (args.includes('--zero1')) {
  for (const file of readdirSync(zero1Dir).filter((f) => f.endsWith('.ino'))) {
    const dir = path.join(here, 'zero1-' + file.replace(/\.ino$/, '').replace(/_/g, '-'));
    mkdirSync(dir, { recursive: true });
    // The checkout may have turned the line ends into CRLF; the editor sends LF.
    writeFileSync(path.join(dir, 'sketch.ino'), readFileSync(path.join(zero1Dir, file), 'latin1').replace(/\r\n/g, '\n'), 'latin1');
  }
}

/** A path as a C string literal, the way arduino-cli writes it into #line. */
const quote = (p) => '"' + p.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

/** The oracle's sketch.ino.cpp for one sketch (bytes kept as latin1), or throws. */
function oracle(name, source) {
  const dir = path.join(workDir, name);
  rmSync(dir, { recursive: true, force: true });
  const sketchDir = path.join(dir, 'sketch');
  const buildDir = path.join(dir, 'build');
  mkdirSync(sketchDir, { recursive: true });
  const ino = path.join(sketchDir, 'sketch.ino');
  writeFileSync(ino, source);
  return new Promise((resolve, reject) => {
    // A sketch that does not compile still leaves its .ino.cpp behind, which is all we want.
    const child = spawn(cli, ['--config-file', configFile, 'compile', '--fqbn', 'arduino:avr:uno', '--build-path', buildDir, sketchDir]);
    const out = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => out.push(d));
    child.on('close', (status) => {
      const cpp = path.join(buildDir, 'sketch', 'sketch.ino.cpp');
      if (!existsSync(cpp)) {
        reject(new Error(`${name}: no sketch.ino.cpp (exit ${status})\n${Buffer.concat(out).toString('utf8')}`));
        return;
      }
      const text = readFileSync(cpp, 'latin1').split(quote(ino)).join('"sketch.ino"');
      resolve({ text, status });
    });
  });
}

const all = readdirSync(here, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(path.join(here, d.name, 'sketch.ino')))
  .map((d) => d.name)
  .sort();
const todo = names.length > 0 ? names : all;

let next = 0;
let failed = 0;
async function worker() {
  while (next < todo.length) {
    const name = todo[next++];
    try {
      const source = readFileSync(path.join(here, name, 'sketch.ino'));
      const { text, status } = await oracle(name, source);
      writeFileSync(path.join(here, name, 'expected.cpp'), text, 'latin1');
      console.log(`${status === 0 ? 'ok      ' : 'no build'} ${name}`);
    } catch (e) {
      failed++;
      console.error(`FAILED   ${e.message}`);
    }
  }
}
// arduino-cli processes that share a build cache trip over each other now and then (a sketch
// then comes out without prototypes), so one at a time unless asked otherwise
const jobs = args.includes('--jobs') ? Number(args[args.indexOf('--jobs') + 1]) : 1;
await Promise.all(Array.from({ length: jobs }, worker));
console.log(`${todo.length - failed}/${todo.length} fixtures written`);
if (failed > 0) process.exit(1);
