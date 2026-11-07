/**
 * One sketch, from .ino text to Intel HEX, the way the Arduino IDE builds it.
 *
 *   1. ino.js turns the sketch into sketch.ino.cpp in a fresh job directory.
 *   2. The libraries it uses are found as arduino-cli finds them: preprocess,
 *      take the first header that is not found, add the library that
 *      provides it, again - until everything resolves. Each pass is a `-M`
 *      pass, so it also lists every file the preprocessor opened, and the
 *      job is refused before anything is compiled if one of them lies
 *      outside the toolchain, the core, the libraries or the job directory.
 *   3. The sketch is compiled and linked with the objects of exactly those
 *      libraries (and the ones they need), in arduino-cli's order, against
 *      the prebuilt core.a, with the commands in commands.js.
 *   4. The assembly the compiler and the link-time optimiser produced is
 *      checked for directives that read files (safety.js); the HEX leaves
 *      the server only when it is clean.
 *   5. objcopy and size give the HEX and the numbers; the job directory is
 *      deleted whatever happened.
 *
 * Nothing here throws for a sketch's mistakes: every outcome is a result
 * with a `kind`, and the handler turns kinds into HTTP answers.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { coreIncludes, cxxFlags, linkFlags } from './commands.js';
import { config } from './config.js';
import { run, scrubbedEnv } from './exec.js';
import { inoToCpp } from './ino.js';
import { clip, parseMessages } from './messages.js';
import { checkAssembly, outsideIncludes, parseDeps } from './safety.js';

const SKETCH_NAME = 'sketch.ino';
const CPP_NAME = 'sketch.ino.cpp';
/** How many library-detection passes a sketch may need before something is wrong. */
const MAX_PASSES = 40;

class StepTimeout extends Error {}

/** Where job directories are made: under /tmp on Vercel, the user's temp directory elsewhere. */
export function defaultJobsDir() {
  return path.join(os.tmpdir(), 'arduino-lab-jobs');
}

/**
 * The `-H` lines of a preprocessor's stderr (one per file it opened, each
 * starting with dots for the include depth), split from the rest.
 */
export function splitOpenedFiles(stderr) {
  const opened = [];
  const rest = [];
  let inGuards = false;
  for (const line of stderr.split(/\r?\n/)) {
    const m = /^\.+ (.+)$/.exec(line);
    if (m) {
      opened.push(m[1].trim());
      continue;
    }
    // "Multiple include guards may be useful for:" is followed by plain file names.
    if (/^Multiple include guards may be useful for:$/.test(line)) {
      inGuards = true;
      continue;
    }
    if (inGuards && /^\S/.test(line) && !/: /.test(line)) continue;
    inGuards = false;
    rest.push(line);
  }
  return { opened, rest: rest.join('\n') };
}

/**
 * Read the numbers of `avr-size -A`: program = .text + .data (+ .bootloader),
 * data = .data + .bss (+ .noinit), as the IDE's size recipe counts them.
 *
 * @param {string} text
 * @returns {{ program: number, data: number }}
 */
export function parseSizes(text) {
  let program = 0;
  let data = 0;
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\.[A-Za-z_.]+)\s+(\d+)\s+\d+/.exec(line);
    if (!m) continue;
    const size = Number(m[2]);
    if (m[1] === '.text' || m[1] === '.data' || m[1] === '.bootloader') program += size;
    if (m[1] === '.data' || m[1] === '.bss' || m[1] === '.noinit') data += size;
  }
  return { program, data };
}

/** The 1-based line of the sketch that mentions `text`, or null. */
function lineMentioning(sketch, text) {
  const needle = path.basename(text.replace(/\\/g, '/'));
  if (!needle) return null;
  const lines = sketch.split(/\r?\n/);
  const at = lines.findIndex((line) => line.includes(needle));
  return at < 0 ? null : at + 1;
}

/** The IDE's two summary lines for a build that fit. */
function sizeSummary(sizes) {
  const pct = (used, max) => Math.round((used / max) * 100);
  return [
    `Sketch uses ${sizes.program} bytes (${pct(sizes.program, sizes.programMax)}%) of program storage space. Maximum is ${sizes.programMax} bytes.`,
    `Global variables use ${sizes.data} bytes (${pct(sizes.data, sizes.dataMax)}%) of dynamic memory, leaving ${sizes.dataMax - sizes.data} bytes for local variables. Maximum is ${sizes.dataMax} bytes.`,
  ];
}

/**
 * Compile a sketch for a board.
 *
 * @param {object} job
 * @param {string} job.sketch                      the .ino source
 * @param {object} job.board                       from config.js `boardFor`
 * @param {import('./toolchain.js').Toolchain} job.toolchain
 * @param {object} [job.limits]                    config.limits by default
 * @param {string} [job.jobsDir]                   where to make the job directory
 * @param {(line: string) => void} [job.log]
 * @returns {Promise<CompileOutcome>}
 */
export async function compileSketch({ sketch, board, toolchain, limits = config.limits, jobsDir = defaultJobsDir(), log = () => {} }) {
  const started = Date.now();
  const deadline = started + limits.compileMs;
  mkdirSync(jobsDir, { recursive: true });
  const jobDir = mkdtempSync(path.join(jobsDir, 'job-'));
  const env = scrubbedEnv({ tmpDir: jobDir, binDir: toolchain.binDir });
  const allowed = [jobDir, ...toolchain.allowedDirs];
  const context = { jobDir, roots: toolchain.messageRoots, sketchName: SKETCH_NAME, headers: toolchain.headers };
  const outputLines = [];
  const done = (result) => ({ ...result, ms: Date.now() - started });

  const exec = async (tool, args) => {
    const left = deadline - Date.now();
    if (left <= 0) throw new StepTimeout();
    const result = await run(toolchain.program(tool), args, { cwd: jobDir, env, timeoutMs: left, maxOutput: 4 * 1024 * 1024 });
    if (result.timedOut) throw new StepTimeout();
    if (result.error) throw result.error;
    return result;
  };

  /** A sketch that reads outside the lab: one error, no compile. */
  const refused = (file) => {
    const shown = clip(String(file), 120).replace(/\n.*$/s, '');
    log(`refused: the sketch reads ${shown}`);
    return done({
      kind: 'errors',
      errors: [
        {
          line: lineMentioning(sketch, shown),
          column: null,
          message: `The sketch tries to read ${shown}, which is not part of the lab. A sketch can only include the Arduino core and the libraries listed in the lab.`,
        },
      ],
      output: `The sketch tries to read ${shown}, which is not part of the lab.`,
    });
  };

  /** The compiler's messages, as an errors result. */
  const failed = (parsed, fallback) => {
    const errors = parsed.errors.length ? parsed.errors : [{ line: null, column: null, message: fallback }];
    const lines = [...outputLines, parsed.output];
    if (parsed.hidden) lines.push('(messages about files outside the sketch were left out)');
    return done({ kind: 'errors', errors, output: clip(lines.filter(Boolean).join('\n'), limits.outputBytes) });
  };

  /** Every .s file of the job must be free of directives that read files. */
  const assemblyIsClean = () => {
    for (const name of readdirSync(jobDir)) {
      if (!name.endsWith('.s')) continue;
      const banned = checkAssembly(readFileSync(path.join(jobDir, name), 'latin1'));
      if (banned) {
        log(`refused: ${name} contains ${banned}`);
        return false;
      }
    }
    return true;
  };
  const assemblyRefused = () =>
    done({
      kind: 'errors',
      errors: [
        {
          line: null,
          column: null,
          message: 'The sketch contains assembler text that reads a file or defines macros. That cannot be used here. Remove the asm part.',
        },
      ],
      output: 'The sketch contains assembler text that reads a file. It was not built.',
    });

  try {
    writeFileSync(path.join(jobDir, CPP_NAME), inoToCpp(sketch, SKETCH_NAME));
    const probeFlags = cxxFlags(board).filter((flag) => flag !== '-c' && flag !== '-MMD');

    // 2. Which libraries, and which files, the sketch pulls in.
    const imported = [];
    const includeFlags = () => [...coreIncludes(toolchain.coreDir, board), ...imported.map((lib) => `-I${lib.includeDir}`)];
    for (let pass = 0; ; pass++) {
      if (pass >= MAX_PASSES) return failed({ errors: [], output: '', hidden: false }, 'The sketch includes too many libraries.');
      const depsFile = path.join(jobDir, 'sketch.d');
      rmSync(depsFile, { force: true });
      const probe = await exec('avr-g++', [
        '-x', 'c++', '-M', '-MG', '-H', '-MF', depsFile, '-MT', 'sketch', '-fno-diagnostics-show-caret',
        ...probeFlags, ...includeFlags(), CPP_NAME,
      ]);
      const { opened, rest } = splitOpenedFiles(probe.stderr);
      const outsideOpened = outsideIncludes(opened, jobDir, allowed);
      if (outsideOpened.length) return refused(outsideOpened[0]);
      if (probe.code !== 0 || !existsSync(depsFile)) {
        // The preprocessor itself stopped: #error, an unterminated #if, an include loop.
        return failed(parseMessages(rest, context), 'The compiler stopped before it could build the sketch.');
      }
      const deps = parseDeps(readFileSync(depsFile, 'utf8'));
      const outside = outsideIncludes(deps, jobDir, allowed);
      if (outside.length) return refused(outside[0]);
      const missing = deps.find((dep) => !existsSync(path.resolve(jobDir, dep)));
      if (missing === undefined) break;
      const library = toolchain.libraryForHeader(missing);
      if (!library || imported.includes(library)) break; // the compiler will say it is not found
      imported.push(library);
    }
    // What those libraries need, in the order arduino-cli appends them.
    const linked = [...imported];
    for (let i = 0; i < linked.length; i++) {
      for (const name of linked[i].needs) {
        const dep = toolchain.libraryByName(name);
        if (dep && !linked.includes(dep)) linked.push(dep);
      }
    }

    // 3a. Compile.
    const objectName = `${CPP_NAME}.o`;
    const compile = await exec('avr-g++', [
      ...cxxFlags(board), '-fno-diagnostics-show-caret', '-save-temps=obj', ...includeFlags(), CPP_NAME, '-o', objectName,
    ]);
    const compileDeps = path.join(jobDir, `${CPP_NAME}.d`);
    if (existsSync(compileDeps)) {
      const outside = outsideIncludes(parseDeps(readFileSync(compileDeps, 'utf8')), jobDir, allowed);
      if (outside.length) return refused(outside[0]);
    }
    const compiled = parseMessages(compile.stderr, context);
    if (compiled.assembler) return assemblyRefused();
    if (compile.code !== 0 || !existsSync(path.join(jobDir, objectName))) {
      return failed(compiled, 'The sketch did not compile.');
    }
    if (!assemblyIsClean()) return assemblyRefused();
    if (compiled.output) outputLines.push(compiled.output);
    const warnings = compiled.output.split('\n').filter((line) => /: warning: /.test(line));

    // 3b. Link.
    const objects = linked.flatMap((lib) => lib.objects[board.id] ?? []);
    const link = await exec('avr-gcc', [
      ...linkFlags(board), '-save-temps', '-o', 'sketch.elf', objectName, ...objects,
      toolchain.boards[board.id].coreArchive, `-L${jobDir}`, '-lm',
    ]);
    const linkedMessages = parseMessages(link.stderr, context);
    if (linkedMessages.assembler) return assemblyRefused();
    if (link.code !== 0 || !existsSync(path.join(jobDir, 'sketch.elf'))) {
      return failed(linkedMessages, 'The sketch did not link.');
    }
    if (!assemblyIsClean()) return assemblyRefused();
    if (linkedMessages.output) outputLines.push(linkedMessages.output);

    // 5. HEX and sizes.
    const objcopy = await exec('avr-objcopy', ['-O', 'ihex', '-R', '.eeprom', 'sketch.elf', 'sketch.hex']);
    if (objcopy.code !== 0 || !existsSync(path.join(jobDir, 'sketch.hex'))) throw new Error(`avr-objcopy failed: ${objcopy.stderr}`);
    const size = await exec('avr-size', ['-A', 'sketch.elf']);
    if (size.code !== 0) throw new Error(`avr-size failed: ${size.stderr}`);
    const counted = parseSizes(size.stdout);
    const sizes = { program: counted.program, programMax: board.programMax, data: counted.data, dataMax: board.dataMax };
    outputLines.push(...sizeSummary(sizes));
    const errors = [];
    if (sizes.program > sizes.programMax) {
      errors.push({
        line: null,
        column: null,
        message: `The sketch needs ${sizes.program} bytes of program space, but the board has ${sizes.programMax}. Make it smaller.`,
      });
    }
    if (sizes.data > sizes.dataMax) {
      errors.push({
        line: null,
        column: null,
        message: `The sketch's global variables need ${sizes.data} bytes of memory, but the board has ${sizes.dataMax}. Use fewer or smaller variables.`,
      });
    } else if (sizes.data > sizes.dataMax * 0.75) {
      warnings.push('Low memory available, stability problems may occur.');
    }
    const output = clip(outputLines.join('\n'), limits.outputBytes);
    if (errors.length) return done({ kind: 'errors', errors, output });
    return done({
      kind: 'ok',
      hex: readFileSync(path.join(jobDir, 'sketch.hex'), 'latin1'),
      sizes,
      warnings,
      output,
      libraries: linked.map((lib) => lib.name),
    });
  } catch (error) {
    if (error instanceof StepTimeout) return done({ kind: 'timeout' });
    return done({ kind: 'internal', message: error instanceof Error ? error.message : String(error) });
  } finally {
    rmSync(jobDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

/**
 * A gate that lets `max` compiles run at once and makes the others wait, at
 * most `queueMs`, for their turn.
 *
 * @param {number} max
 * @param {number} queueMs
 * @returns {{ acquire(): Promise<() => void>, active(): number }}
 */
export function createGate(max, queueMs) {
  let active = 0;
  const waiting = [];
  const release = () => {
    active -= 1;
    const next = waiting.shift();
    if (next) {
      active += 1;
      clearTimeout(next.timer);
      next.resolve(release);
    }
  };
  return {
    active: () => active,
    acquire() {
      if (active < max) {
        active += 1;
        return Promise.resolve(release);
      }
      return new Promise((resolve, reject) => {
        const entry = { resolve, timer: null };
        entry.timer = setTimeout(() => {
          const at = waiting.indexOf(entry);
          if (at >= 0) waiting.splice(at, 1);
          reject(new Error('busy'));
        }, queueMs);
        waiting.push(entry);
      });
    },
  };
}

/**
 * @typedef {(
 *   { kind: 'ok', hex: string, sizes: { program: number, programMax: number, data: number, dataMax: number }, warnings: string[], output: string, libraries: string[], ms: number } |
 *   { kind: 'errors', errors: { line: number | null, column: number | null, message: string }[], output: string, ms: number } |
 *   { kind: 'timeout', ms: number } |
 *   { kind: 'internal', message: string, ms: number }
 * )} CompileOutcome
 */
