/**
 * Getting a tree ready: the Linux bundle Vercel's install step builds, and
 * the local build a developer makes on Windows against the Arduino IDE's own
 * toolchain. scripts/prepare.mjs is the command line for both.
 *
 * The bundle holds only what a C++ build for the ATmega328P needs at run
 * time: the C++ front end and the link-time optimiser, the assembler and
 * linker, the avr5 libraries, the headers, core.a and the library objects.
 * `bundleKeeps` is the list; everything else of the 215 MB toolchain is left
 * out, and the WSL checks in the README prove the rest builds the corpus.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fetchVerified, packTarGz, untar, unzip } from './archive.js';
import { buildTree, walk } from './build.js';
import { boardFor, config, pinnedLibraries, serviceDir } from './config.js';
import { program } from './exec.js';
import { compileSketch } from './pipeline.js';
import { loadManifest } from './toolchain.js';

const GCC_VERSION = '7.3.0';

/** Where the Arduino IDE keeps its toolchain and core on this machine (local mode). */
export function localLayout() {
  const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  const arduino15 = process.env.ARDUINO15_DIR ?? path.join(localAppData, 'Arduino15');
  return {
    toolchainDir:
      process.env.ARDUINO_LAB_TOOLCHAIN ?? path.join(arduino15, 'packages', 'arduino', 'tools', 'avr-gcc', config.toolchain.version),
    coreDir: process.env.ARDUINO_LAB_CORE ?? path.join(arduino15, 'packages', 'arduino', 'hardware', 'avr', config.core.version),
  };
}

/** The default download cache: compiler/.cache/downloads (gitignored). */
export const defaultCacheDir = path.join(serviceDir, '.cache', 'downloads');

/** Fetch every pinned library zip and unpack each into `librariesDir/<dir>`. */
async function unpackLibraries(cacheDir, librariesDir, log) {
  rmSync(librariesDir, { recursive: true, force: true });
  for (const library of pinnedLibraries) {
    const zip = await fetchVerified({ url: library.url, sha256: library.sha256, cacheDir, log });
    const dest = path.join(librariesDir, library.dir);
    unzip(zip, dest, { strip: 1 });
    if (!existsSync(path.join(dest, 'library.properties'))) {
      throw new Error(`${library.name}: ${path.basename(zip)} does not unpack to a library folder`);
    }
  }
}

/**
 * Unpack an archive whose single top-level folder is the thing wanted, and
 * move that folder to `dest`.
 */
async function unpackTopFolder(archive, dest, marker, log) {
  const staging = `${dest}.unpack`;
  rmSync(staging, { recursive: true, force: true });
  rmSync(dest, { recursive: true, force: true });
  const started = Date.now();
  const { files, bytes } = await untar(archive, staging);
  const top = readdirSync(staging).filter((name) => statSync(path.join(staging, name)).isDirectory());
  const found = [staging, ...top.map((name) => path.join(staging, name))].find((dir) => existsSync(path.join(dir, marker)));
  if (!found) throw new Error(`${path.basename(archive)} holds no ${marker}`);
  if (found === staging) renameSync(staging, dest);
  else {
    renameSync(found, dest);
    rmSync(staging, { recursive: true, force: true });
  }
  log(`unpacked ${path.basename(archive)}: ${files} files, ${bytes} bytes, ${Date.now() - started} ms`);
}

/**
 * Build the local tree (Windows, or any machine with the IDE's toolchain).
 *
 * @param {{ root?: string, cacheDir?: string, log?: (line: string) => void }} [options]
 * @returns {Promise<object>} the manifest
 */
export async function prepareLocal({ root = path.join(serviceDir, '.cache', 'local'), cacheDir = defaultCacheDir, log = () => {} } = {}) {
  const { toolchainDir, coreDir } = localLayout();
  if (!existsSync(program(path.join(toolchainDir, 'bin'), 'avr-g++'))) {
    throw new Error(`avr-g++ was not found under ${toolchainDir}. Install the Arduino IDE with the AVR core, or set ARDUINO_LAB_TOOLCHAIN.`);
  }
  if (!existsSync(path.join(coreDir, 'cores', 'arduino', 'Arduino.h'))) {
    throw new Error(`The Arduino AVR core ${config.core.version} was not found under ${coreDir}. Set ARDUINO_LAB_CORE.`);
  }
  mkdirSync(root, { recursive: true });
  const librariesDir = path.join(root, 'libraries');
  await unpackLibraries(cacheDir, librariesDir, log);
  const started = Date.now();
  const manifest = await buildTree({ mode: 'local', root, toolchainDir, coreDir, librariesDir, buildDir: path.join(root, 'build'), log });
  log(`local tree ready at ${root} in ${Date.now() - started} ms`);
  return manifest;
}

/** The toolchain files the bundle keeps, by path relative to the toolchain's root. */
export function toolchainKeeps(rel) {
  const gccLib = `lib/gcc/avr/${GCC_VERSION}`;
  const gccExec = `libexec/gcc/avr/${GCC_VERSION}`;
  if (/^bin\/avr-(gcc|g\+\+|gcc-ar|ar|objcopy|size)$/.test(rel)) return true;
  if (/^avr\/bin\/(as|ld|ar)$/.test(rel)) return true;
  if (rel.startsWith(`${gccExec}/`)) {
    return /^(cc1plus|lto1|lto-wrapper|collect2|liblto_plugin\.so(\.0(\.0\.0)?)?)$/.test(rel.slice(gccExec.length + 1));
  }
  if (rel.startsWith(`${gccLib}/`)) {
    const inner = rel.slice(gccLib.length + 1);
    if (inner.startsWith('avr5/')) return true;
    // lto-wrapper runs the driver again with -mmcu=avr5, which reads the family's specs.
    if (inner === 'device-specs/specs-atmega328p' || inner === 'device-specs/specs-avr5') return true;
    if (inner.startsWith('include/') || inner.startsWith('include-fixed/')) return true;
    return false;
  }
  if (rel.startsWith('avr/lib/avr5/')) return true;
  if (/^avr\/lib\/ldscripts\/avr5\./.test(rel)) return true;
  if (rel.startsWith('avr/include/')) {
    const m = /^avr\/include\/avr\/(io[A-Za-z0-9_]*\.h)$/.exec(rel);
    if (m) return m[1] === 'io.h' || m[1] === 'iom328p.h';
    return true;
  }
  return false;
}

/** The core files the bundle keeps: headers of the core, the variant and the bundled libraries. */
function coreKeeps(rel) {
  if (/^cores\/arduino\/[^/]+\.(h|hpp)$/.test(rel)) return true;
  if (/^variants\/[^/]+\/[^/]+\.h$/.test(rel)) return true;
  const lib = /^libraries\/([^/]+)\/(.+)$/.exec(rel);
  if (lib && config.core.libraries.includes(lib[1])) {
    return lib[2] === 'library.properties' || (lib[2].startsWith('src/') && /\.(h|hpp|hh)$/.test(lib[2]));
  }
  return false;
}

/** The pinned library files the bundle keeps: headers and library.properties (objects are prebuilt). */
function libraryKeeps(rel) {
  const inner = rel.replace(/^[^/]+\//, '');
  if (/^(examples|extras|docs|test|tests|\.github)\//.test(inner)) return false;
  return inner === 'library.properties' || /\.(h|hpp|hh)$/.test(inner);
}

/** Everything the bundle holds, by path relative to the tree's root. */
export function bundleKeeps(rel) {
  if (rel === 'manifest.json' || rel === '.ready') return true;
  if (rel.startsWith('avr/')) return toolchainKeeps(rel.slice(4));
  if (rel.startsWith('core/')) return coreKeeps(rel.slice(5));
  if (rel.startsWith('libraries/')) return libraryKeeps(rel.slice(10));
  if (rel.startsWith('build/')) {
    if (rel.endsWith('.d')) return false;
    if (/^build\/[^/]+\/core\/[^/]+\.o$/.test(rel)) return false;
    return rel.endsWith('.a') || rel.endsWith('.o');
  }
  return false;
}

/** A sketch that uses the core and links a library, for checkTree. */
const CHECK_SKETCH = [
  '#include <Wire.h>',
  'void setup() { Serial.begin(9600); Wire.begin(); pinMode(13, OUTPUT); }',
  'void loop() { digitalWrite(13, !digitalRead(13)); Serial.println(millis()); delay(500); }',
  '',
].join('\n');

/**
 * Compile and link a sketch with the tree at `root` through the real
 * pipeline; throws unless a HEX comes out.
 */
export async function checkTree(root, log = () => {}) {
  const toolchain = loadManifest(root);
  const outcome = await compileSketch({
    sketch: CHECK_SKETCH,
    board: boardFor('uno'),
    toolchain,
    limits: { ...config.limits, compileMs: 120_000 },
    jobsDir: path.join(os.tmpdir(), 'arduino-lab-check'),
  });
  if (outcome.kind !== 'ok') {
    throw new Error(`The pruned tree at ${root} cannot build a sketch: ${JSON.stringify(outcome).slice(0, 2000)}`);
  }
  log(`checked  the pruned tree builds a sketch (${outcome.sizes.program} bytes of program) in ${outcome.ms} ms`);
}

/**
 * Build the Linux bundle: download, unpack, build and pack.
 *
 * @param {{ root?: string, cacheDir?: string, outFile?: string, publicFile?: string | null, log?: (line: string) => void }} [options]
 * @returns {Promise<{ outFile: string, files: number, unpackedBytes: number, packedBytes: number, ms: number }>}
 */
export async function prepareBundle({
  root = config.runtimeRoot,
  cacheDir = defaultCacheDir,
  outFile = path.join(serviceDir, 'bundle', 'avr-bundle.tar.gz'),
  publicFile = path.join(serviceDir, 'public', 'avr-bundle.tar.gz'),
  log = () => {},
} = {}) {
  const started = Date.now();
  const gcc = await fetchVerified({ ...config.toolchain, cacheDir, log });
  const core = await fetchVerified({ ...config.core, cacheDir, log });
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const toolchainDir = path.join(root, 'avr');
  const coreDir = path.join(root, 'core');
  const librariesDir = path.join(root, 'libraries');
  await unpackTopFolder(gcc, toolchainDir, 'bin/avr-gcc', log);
  await unpackTopFolder(core, coreDir, 'cores/arduino/Arduino.h', log);
  await unpackLibraries(cacheDir, librariesDir, log);

  const buildStarted = Date.now();
  await buildTree({ mode: 'bundle', root, toolchainDir, coreDir, librariesDir, buildDir: path.join(root, 'build'), log });
  log(`built core and libraries in ${Date.now() - buildStarted} ms`);

  // Prune the tree to exactly what the bundle holds and prove it still builds a sketch, so that a
  // file missing from bundleKeeps fails this install step instead of every request of the deployment.
  const entries = walk(root, { keep: bundleKeeps });
  const kept = new Set(entries);
  for (const rel of walk(root)) if (!kept.has(rel)) rmSync(path.join(root, ...rel.split('/')), { force: true });
  await checkTree(root, log);
  const packStarted = Date.now();
  const { files, bytes } = await packTarGz(root, entries, outFile);
  const packedBytes = statSync(outFile).size;
  log(`packed ${files} files, ${bytes} bytes unpacked -> ${outFile} (${packedBytes} bytes) in ${Date.now() - packStarted} ms`);
  // /api/health reads this copy: it says what the bundle holds without unpacking it.
  copyFileSync(path.join(root, 'manifest.json'), path.join(path.dirname(outFile), 'manifest.json'));
  if (publicFile) {
    mkdirSync(path.dirname(publicFile), { recursive: true });
    copyFileSync(outFile, publicFile);
    log(`copied to ${publicFile}`);
  }
  return { outFile, files, unpackedBytes: bytes, packedBytes, ms: Date.now() - started };
}
