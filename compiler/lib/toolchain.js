/**
 * Where the compiler, the core and the libraries are.
 *
 * Two layouts, chosen by platform:
 *
 *  - bundle (Linux, i.e. Vercel): everything lives in one tree under
 *    `config.runtimeRoot` (/tmp/arduino-lab). It is built there by
 *    scripts/prepare.mjs at install time, packed into bundle/avr-bundle.tar.gz,
 *    and unpacked back to the same path by the first request of a function
 *    instance. The paths inside are therefore the same at build and at run
 *    time.
 *  - local (Windows, or ARDUINO_LAB_LOCAL=1): the toolchain and core the
 *    Arduino IDE installed under Arduino15 are used in place, and the
 *    libraries, core.a and library objects are built into compiler/.cache/local
 *    by `node scripts/prepare.mjs --local`.
 *
 * Both are described by a manifest.json at the root of the tree, written by
 * the build (lib/build.js), which is the only thing this module reads.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, createWriteStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { untar } from './archive.js';
import { config, serviceDir } from './config.js';
import { program } from './exec.js';

/** 'bundle' on Linux unless ARDUINO_LAB_LOCAL=1 is set; 'local' everywhere else. */
export function toolchainMode() {
  if (process.env.ARDUINO_LAB_LOCAL === '1') return 'local';
  return process.platform === 'linux' ? 'bundle' : 'local';
}

/** The root of the tree for `mode`. */
export function rootFor(mode = toolchainMode()) {
  if (process.env.ARDUINO_LAB_ROOT) return path.resolve(process.env.ARDUINO_LAB_ROOT);
  return mode === 'bundle' ? config.runtimeRoot : path.join(serviceDir, '.cache', 'local');
}

/** Name of the file that marks a tree as complete, written last by the build and by the unpack. */
export const READY_MARKER = '.ready';

/**
 * Read a manifest and turn it into the object the pipeline works with.
 *
 * @param {string} root
 * @returns {Toolchain}
 */
export function loadManifest(root) {
  const manifest = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  if (manifest.format !== 1) throw new Error(`manifest.json at ${root} has format ${manifest.format}; expected 1`);
  const binDir = manifest.toolchain.binDir;
  const libraries = manifest.libraries.map((lib) => ({ ...lib }));
  const byName = new Map(libraries.map((lib) => [lib.name, lib]));
  const byHeader = new Map();
  for (const lib of libraries) for (const header of lib.headers) if (!byHeader.has(header)) byHeader.set(header, lib);
  return {
    mode: manifest.mode,
    root,
    toolchainDir: manifest.toolchain.dir,
    toolchainVersion: manifest.toolchain.version,
    binDir,
    coreDir: manifest.core.dir,
    coreVersion: manifest.core.version,
    boards: manifest.boards,
    libraries,
    /** Absolute path of a compiler program by its name, e.g. 'avr-g++'. */
    program: (name) => program(binDir, name),
    /** The library that provides a header, or undefined. */
    libraryForHeader: (header) => byHeader.get(header),
    /** The library with that name, or undefined. */
    libraryByName: (name) => byName.get(name),
    /** Directories a sketch may read from, besides its own job directory. */
    allowedDirs: [manifest.toolchain.dir, manifest.core.dir, ...libraries.map((lib) => lib.path)],
    /** The same directories with the short names shown in messages. */
    messageRoots: [
      { dir: manifest.core.dir, label: 'core' },
      { dir: manifest.toolchain.dir, label: 'avr' },
      ...libraries.map((lib) => ({ dir: lib.path, label: lib.dir })),
    ],
    /** Every header a sketch may include, for the missing-file hint. */
    headers: libraries.flatMap((lib) => lib.headers),
  };
}

/** True when `root` holds a complete tree. */
export function isReady(root) {
  return existsSync(path.join(root, READY_MARKER)) && existsSync(path.join(root, 'manifest.json'));
}

/**
 * Where the packed bundle is, in order of preference: ARDUINO_LAB_BUNDLE, the
 * file packaged with the function, the copy served by this deployment, and
 * the copy served on the project's production domain (a deployment's own URL
 * may be behind Vercel's deployment protection; the production domain is not).
 */
function bundleSources() {
  const sources = [];
  if (process.env.ARDUINO_LAB_BUNDLE) sources.push({ file: path.resolve(process.env.ARDUINO_LAB_BUNDLE) });
  sources.push({ file: path.join(serviceDir, 'bundle', 'avr-bundle.tar.gz') });
  for (const host of [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]) {
    if (host && !sources.some((source) => source.url === `https://${host}/avr-bundle.tar.gz`)) {
      sources.push({ url: `https://${host}/avr-bundle.tar.gz` });
    }
  }
  return sources;
}

/** How long fetching the bundle over the network may take. */
const FETCH_TIMEOUT_MS = 30_000;

/**
 * Unpack the bundle into `root` (bundle mode). Unpacks into a sibling
 * directory first and renames it into place, so a half-unpacked tree is
 * never mistaken for a complete one. Another instance that got there first
 * wins; this one then uses what it finds.
 */
async function unpackBundle(root, log) {
  if (isReady(root)) return;
  const sources = bundleSources();
  let file = null;
  let downloaded = null;
  for (const source of sources) {
    if (source.file && existsSync(source.file)) {
      file = source.file;
      break;
    }
    if (source.url) {
      const target = path.join(os.tmpdir(), `avr-bundle-${process.pid}.tar.gz`);
      log(`toolchain: fetching ${source.url}`);
      try {
        const response = await fetch(source.url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
        if (!response.ok || !response.body) {
          log(`toolchain: ${source.url} answered ${response.status}`);
          continue;
        }
        await pipeline(Readable.fromWeb(response.body), createWriteStream(target));
      } catch (error) {
        rmSync(target, { force: true });
        log(`toolchain: ${source.url} failed: ${error instanceof Error ? error.message : error}`);
        continue;
      }
      file = downloaded = target;
      break;
    }
  }
  if (!file) {
    throw new Error(
      `The toolchain bundle was not found (looked for ${sources.map((s) => s.file ?? s.url).join(', ')}). Run node scripts/prepare.mjs.`,
    );
  }
  const staging = `${root}.unpacking-${process.pid}`;
  rmSync(staging, { recursive: true, force: true });
  const started = Date.now();
  try {
    const { files, bytes } = await untar(file, staging);
    if (!existsSync(path.join(staging, 'manifest.json'))) throw new Error(`${file} holds no manifest.json`);
    mkdirSync(path.dirname(root), { recursive: true });
    if (existsSync(root) && !isReady(root)) rmSync(root, { recursive: true, force: true });
    try {
      if (!existsSync(root)) renameSync(staging, root);
    } catch (error) {
      // Another process renamed its own copy into place first: use that one.
      if (!isReady(root)) throw error;
    }
    log(`toolchain: unpacked ${files} files, ${bytes} bytes to ${root} in ${Date.now() - started} ms`);
  } finally {
    rmSync(staging, { recursive: true, force: true });
    if (downloaded) rmSync(downloaded, { force: true });
  }
}

let loading = null;

/**
 * The toolchain, ready to use. Unpacks the bundle on the first call in
 * bundle mode; in local mode the tree must already have been built. The
 * result is cached for the life of the process; a failure is not, so a
 * later request can try again.
 *
 * @param {{ log?: (line: string) => void }} [options]
 * @returns {Promise<Toolchain>}
 */
export function getToolchain({ log = () => {} } = {}) {
  if (!loading) {
    loading = (async () => {
      const mode = toolchainMode();
      const root = rootFor(mode);
      if (mode === 'bundle') await unpackBundle(root, log);
      if (!isReady(root)) {
        throw new Error(
          mode === 'local'
            ? `No local toolchain build at ${root}. Run: node scripts/prepare.mjs --local`
            : `The toolchain at ${root} is incomplete.`,
        );
      }
      const toolchain = loadManifest(root);
      if (!existsSync(toolchain.program('avr-g++'))) throw new Error(`avr-g++ is missing from ${toolchain.binDir}`);
      return toolchain;
    })().catch((error) => {
      loading = null;
      throw error;
    });
  }
  return loading;
}

/**
 * @typedef {object} Toolchain
 * @property {'bundle' | 'local'} mode
 * @property {string} root
 * @property {string} toolchainDir
 * @property {string} toolchainVersion
 * @property {string} binDir
 * @property {string} coreDir
 * @property {string} coreVersion
 * @property {Record<string, { coreArchive: string }>} boards
 * @property {Library[]} libraries
 * @property {(name: string) => string} program
 * @property {(header: string) => Library | undefined} libraryForHeader
 * @property {(name: string) => Library | undefined} libraryByName
 * @property {string[]} allowedDirs
 * @property {{ dir: string, label: string }[]} messageRoots
 * @property {string[]} headers
 */

/**
 * @typedef {object} Library
 * @property {string} name          as in library.properties ("DHT sensor library")
 * @property {string} version
 * @property {string} dir           folder name ("DHT_sensor_library")
 * @property {string} path          absolute path of the library
 * @property {string} includeDir    absolute path passed with -I (the root, or src/)
 * @property {string[]} headers     the headers a sketch includes to get it
 * @property {Record<string, string[]>} objects  per board: the library's object files in link order
 * @property {string[]} needs       names of the libraries its sources include, in discovery order
 * @property {boolean} bundled      true for the core's own libraries
 */
