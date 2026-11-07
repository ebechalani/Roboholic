/**
 * Building what a sketch links against: core.a and the object files of every
 * library, the way arduino-cli builds them, once, at install time.
 *
 * arduino-cli compiles a library's sources in a fixed order (each directory's
 * entries sorted by name, subdirectories walked in place) and lists the
 * objects on the link line in that same order; the order changes the bytes
 * of the HEX, so `walk` reproduces it. What a library's sources include from
 * other libraries is discovered here too, with the same first-missing-header
 * loop arduino-cli runs, and recorded in the manifest so that a request only
 * has to look it up.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseDeps } from './safety.js';
import { compilerFor, coreIncludes, cxxFlags } from './commands.js';
import { config, pinnedLibraries } from './config.js';
import { program, run, scrubbedEnv } from './exec.js';
import { READY_MARKER } from './toolchain.js';

/** Byte-wise string order, as Go sorts directory entries. */
const byBytes = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The files under `dir`, relative to it with forward slashes, in arduino-cli's
 * order: each directory's entries by name, a subdirectory's files in place of
 * its name. Non-recursive: files of `dir` only.
 *
 * @param {string} dir
 * @param {{ recursive?: boolean, keep?: (rel: string) => boolean }} [options]
 * @returns {string[]}
 */
export function walk(dir, { recursive = true, keep = () => true } = {}) {
  const out = [];
  const visit = (abs, rel) => {
    const names = readdirSync(abs).sort(byBytes);
    for (const name of names) {
      const childAbs = path.join(abs, name);
      const childRel = rel ? `${rel}/${name}` : name;
      const stat = statSync(childAbs);
      if (stat.isDirectory()) {
        if (recursive) visit(childAbs, childRel);
      } else if (stat.isFile() && keep(childRel)) {
        out.push(childRel);
      }
    }
  };
  visit(dir, '');
  return out;
}

const isSource = (rel) => /\.(cpp|c|S)$/.test(rel);
const isHeader = (rel) => /\.(h|hpp|hh)$/.test(rel) && !rel.includes('/');

/**
 * The key=value pairs of a library.properties file.
 *
 * @param {string} libPath
 * @returns {Record<string, string>}
 */
export function readLibraryProperties(libPath) {
  const file = path.join(libPath, 'library.properties');
  const props = {};
  if (!existsSync(file)) return props;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Za-z_][\w.-]*)\s*=\s*(.*)$/.exec(line);
    if (m) props[m[1]] = m[2].trim();
  }
  return props;
}

/**
 * How a library is laid out and what it is made of.
 *
 * Recursive layout (a `src/` folder): every source under src/, `-Isrc`.
 * Flat layout: the sources in the root and in `utility/`, `-I` the root and,
 * for the library's own files, `-Iutility` as well.
 *
 * @param {string} libPath
 * @returns {{ includeDir: string, ownIncludes: string[], sources: { src: string, rel: string }[], headers: string[] }}
 */
export function libraryLayout(libPath) {
  const props = readLibraryProperties(libPath);
  const srcDir = path.join(libPath, 'src');
  const recursive = existsSync(srcDir) && statSync(srcDir).isDirectory();
  const includeDir = recursive ? srcDir : libPath;
  const ownIncludes = [includeDir];
  let sources;
  if (recursive) {
    sources = walk(srcDir, { keep: isSource }).map((rel) => ({ src: path.join(srcDir, rel), rel }));
  } else {
    sources = walk(libPath, { recursive: false, keep: isSource }).map((rel) => ({ src: path.join(libPath, rel), rel }));
    const utility = path.join(libPath, 'utility');
    if (existsSync(utility) && statSync(utility).isDirectory()) {
      ownIncludes.push(utility);
      for (const rel of walk(utility, { recursive: false, keep: isSource })) {
        sources.push({ src: path.join(utility, rel), rel: `utility/${rel}` });
      }
    }
  }
  // The headers a sketch resolves the library by: `includes=` when the library says, else its own.
  const headers = props.includes
    ? props.includes.split(',').map((s) => s.trim()).filter(Boolean)
    : walk(includeDir, { recursive: false, keep: isHeader });
  return { includeDir, ownIncludes, sources, headers, props };
}

/** Run up to `width` tasks at a time; rejects with the first failure. */
async function pool(items, width, task) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await task(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
  return results;
}

/**
 * The compiler at build time: where the programs and the core are.
 *
 * @typedef {object} BuildTools
 * @property {string} binDir
 * @property {string} coreDir
 * @property {string} tmpDir     scratch space for the compiler's own temporary files
 * @property {(line: string) => void} log
 */

function toolEnv(tools) {
  return scrubbedEnv({ tmpDir: tools.tmpDir, binDir: tools.binDir });
}

/** Compile one file; throws with the compiler's output when it fails. */
async function compileFile(tools, board, { src, obj, includes }) {
  const which = compilerFor(src, board);
  if (!which) throw new Error(`Cannot compile ${src}: not a .cpp, .c or .S file`);
  mkdirSync(path.dirname(obj), { recursive: true });
  const result = await run(program(tools.binDir, which.tool), [...which.flags, ...includes, src, '-o', obj], {
    cwd: path.dirname(obj),
    env: toolEnv(tools),
    timeoutMs: 180_000,
    limits: false,
  });
  if (result.code !== 0) {
    throw new Error(`${which.tool} failed on ${src} (exit ${result.code}${result.timedOut ? ', timed out' : ''}):\n${result.stderr}`);
  }
}

/**
 * Build core.a for a board: every source of cores/arduino and of the variant,
 * archived one object at a time in ASCII order of file name.
 *
 * @param {BuildTools} tools
 * @param {object} board
 * @param {string} outDir
 * @returns {Promise<string>} the archive's path
 */
export async function buildCore(tools, board, outDir) {
  const roots = [path.join(tools.coreDir, 'cores', 'arduino'), path.join(tools.coreDir, 'variants', board.variant)];
  const includes = coreIncludes(tools.coreDir, board);
  const jobs = [];
  for (const root of roots) {
    for (const rel of walk(root, { keep: isSource })) {
      jobs.push({ src: path.join(root, rel), obj: path.join(outDir, `${rel}.o`), rel: `${rel}.o`, includes });
    }
  }
  mkdirSync(outDir, { recursive: true });
  const started = Date.now();
  await pool(jobs, os.cpus().length || 2, (job) => compileFile(tools, board, job));
  const archive = path.join(outDir, 'core.a');
  rmSync(archive, { force: true });
  for (const job of [...jobs].sort((a, b) => byBytes(a.rel, b.rel))) {
    const result = await run(program(tools.binDir, 'avr-gcc-ar'), ['rcs', archive, job.obj], {
      cwd: outDir,
      env: toolEnv(tools),
      timeoutMs: 60_000,
      limits: false,
    });
    if (result.code !== 0) throw new Error(`avr-gcc-ar failed on ${job.obj}:\n${result.stderr}`);
  }
  tools.log(`core     ${jobs.length} objects -> core.a (${statSync(archive).size} bytes) in ${Date.now() - started} ms`);
  return archive;
}

/**
 * The libraries of a tree before they are built: the core's bundled ones and
 * the pinned ones unpacked under `librariesDir`.
 *
 * @param {string} coreDir
 * @param {string} librariesDir
 * @returns {import('./toolchain.js').Library[]} without objects and needs yet
 */
export function listLibraries(coreDir, librariesDir) {
  const libraries = [];
  for (const dir of config.core.libraries) {
    const libPath = path.join(coreDir, 'libraries', dir);
    const layout = libraryLayout(libPath);
    libraries.push({
      name: layout.props.name ?? dir,
      version: layout.props.version ?? config.core.version,
      dir,
      path: libPath,
      includeDir: layout.includeDir,
      headers: layout.headers,
      objects: {},
      needs: [],
      bundled: true,
    });
  }
  for (const pinned of pinnedLibraries) {
    const libPath = path.join(librariesDir, pinned.dir);
    if (!existsSync(libPath)) throw new Error(`Library ${pinned.name} is not unpacked at ${libPath}`);
    const layout = libraryLayout(libPath);
    const headers = layout.headers.length ? layout.headers : pinned.headers;
    const expected = [...pinned.headers].sort().join(',');
    if ([...headers].sort().join(',') !== expected) {
      throw new Error(`${pinned.name}: libraries.json lists headers ${expected} but the library provides ${headers.join(',')}`);
    }
    libraries.push({
      name: layout.props.name ?? pinned.name,
      version: layout.props.version ?? pinned.version,
      dir: pinned.dir,
      path: libPath,
      includeDir: layout.includeDir,
      headers,
      objects: {},
      needs: [],
      bundled: false,
    });
  }
  return libraries;
}

/**
 * Find the first header a preprocessing of `file` cannot find, with the
 * include directories given, or null when every include resolves. Mirrors
 * the pass arduino-cli runs to detect libraries: the preprocessor stops at
 * the first missing header, so one library is found per pass.
 *
 * @param {BuildTools} tools
 * @param {object} board
 * @param {string} file
 * @param {string[]} includes
 * @param {string} workDir
 * @returns {Promise<string | null>}
 */
export async function firstMissingHeader(tools, board, file, includes, workDir) {
  mkdirSync(workDir, { recursive: true });
  const depsFile = path.join(workDir, 'probe.d');
  rmSync(depsFile, { force: true });
  const flags = cxxFlags(board).filter((flag) => flag !== '-c' && flag !== '-MMD');
  const result = await run(
    program(tools.binDir, 'avr-g++'),
    ['-x', 'c++', '-M', '-MG', '-MF', depsFile, '-MT', 'probe', ...flags, ...includes, file],
    { cwd: workDir, env: toolEnv(tools), timeoutMs: 60_000, limits: false },
  );
  if (result.code !== 0 || !existsSync(depsFile)) return null;
  for (const dep of parseDeps(readFileSync(depsFile, 'utf8'))) {
    if (!existsSync(path.resolve(workDir, dep))) return dep;
  }
  return null;
}

/**
 * Which libraries the sources of `lib` include, in the order arduino-cli
 * discovers them: file by file, one missing header per preprocessor pass.
 * Writes `lib.needs`.
 */
async function discoverNeeds(tools, board, lib, libraries, workDir) {
  const byHeader = new Map();
  for (const other of libraries) for (const header of other.headers) if (!byHeader.has(header)) byHeader.set(header, other);
  const layout = libraryLayout(lib.path);
  const needs = [];
  const includeDirs = () => [
    ...coreIncludes(tools.coreDir, board),
    ...layout.ownIncludes.map((dir) => `-I${dir}`),
    ...needs.map((name) => `-I${libraries.find((l) => l.name === name).includeDir}`),
  ];
  for (const { src } of layout.sources) {
    for (;;) {
      const missing = await firstMissingHeader(tools, board, src, includeDirs(), workDir);
      if (missing === null) break;
      const provider = byHeader.get(path.basename(missing) === missing ? missing : missing.replace(/\\/g, '/'));
      if (!provider || provider === lib || needs.includes(provider.name)) {
        if (!provider) tools.log(`note     ${lib.name}: ${path.basename(src)} includes ${missing}, which no library here provides`);
        break;
      }
      needs.push(provider.name);
    }
  }
  lib.needs = needs;
}

/** `lib` and, after it, everything it needs, each once, in discovery order. */
export function withDependencies(lib, byName) {
  const out = [];
  const queue = [lib];
  while (queue.length) {
    const next = queue.shift();
    if (out.includes(next)) continue;
    out.push(next);
    for (const name of next.needs) {
      const dep = byName(name);
      if (dep && !out.includes(dep)) queue.push(dep);
    }
  }
  return out;
}

/**
 * Compile every source of a library for a board into `outDir`, named as
 * arduino-cli names them (`<rel>.o` under the library's folder), and record
 * the objects in link order under `lib.objects[board.id]`.
 */
async function buildLibrary(tools, board, lib, libraries, outDir) {
  const layout = libraryLayout(lib.path);
  const byName = (name) => libraries.find((l) => l.name === name);
  const includes = [
    ...coreIncludes(tools.coreDir, board),
    ...layout.ownIncludes.map((dir) => `-I${dir}`),
    ...withDependencies(lib, byName)
      .slice(1)
      .map((dep) => `-I${dep.includeDir}`),
  ];
  const started = Date.now();
  const jobs = layout.sources.map(({ src, rel }) => ({ src, obj: path.join(outDir, `${rel}.o`), includes }));
  await pool(jobs, os.cpus().length || 2, (job) => compileFile(tools, board, job));
  lib.objects[board.id] = jobs.map((job) => job.obj);
  tools.log(
    `library  ${lib.name} ${lib.version}: ${jobs.length} objects in ${Date.now() - started} ms` +
      (lib.needs.length ? ` (needs ${lib.needs.join(', ')})` : ''),
  );
}

/**
 * Build a complete tree and write its manifest.
 *
 * @param {object} what
 * @param {'bundle' | 'local'} what.mode
 * @param {string} what.root            the tree's root; the manifest and the ready marker go here
 * @param {string} what.toolchainDir    the toolchain (its bin/, lib/, libexec/ and avr/ are inside)
 * @param {string} what.coreDir         the Arduino AVR core
 * @param {string} what.librariesDir    the pinned libraries, one folder each
 * @param {string} what.buildDir        where core.a and the objects go
 * @param {(line: string) => void} [what.log]
 * @returns {Promise<object>} the manifest
 */
export async function buildTree({ mode, root, toolchainDir, coreDir, librariesDir, buildDir, log = () => {} }) {
  const binDir = path.join(toolchainDir, 'bin');
  const tmpDir = path.join(buildDir, 'tmp');
  mkdirSync(tmpDir, { recursive: true });
  const tools = { binDir, coreDir, tmpDir, log };
  rmSync(path.join(root, READY_MARKER), { force: true });

  const libraries = listLibraries(coreDir, librariesDir);
  const boards = {};
  for (const boardId of Object.keys(config.boards)) {
    const board = { id: boardId, ...config.boards[boardId] };
    const boardDir = path.join(buildDir, boardId);
    rmSync(boardDir, { recursive: true, force: true });
    const coreArchive = await buildCore(tools, board, path.join(boardDir, 'core'));
    for (const lib of libraries) await discoverNeeds(tools, board, lib, libraries, path.join(tmpDir, 'probe'));
    for (const lib of libraries) await buildLibrary(tools, board, lib, libraries, path.join(boardDir, 'libraries', lib.dir));
    boards[boardId] = { coreArchive };
  }
  rmSync(tmpDir, { recursive: true, force: true });

  const manifest = {
    format: 1,
    mode,
    platform: process.platform,
    built: new Date().toISOString(),
    toolchain: { version: config.toolchain.version, dir: toolchainDir, binDir },
    core: { version: config.core.version, dir: coreDir },
    boards,
    libraries,
  };
  writeFileSync(path.join(root, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(path.join(root, READY_MARKER), `${manifest.built}\n`);
  return manifest;
}
