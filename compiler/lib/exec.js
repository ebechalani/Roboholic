/**
 * Running the compiler's programs.
 *
 * Every child gets an environment built here from nothing: it never inherits
 * the server's. That is what keeps a sketch that tricks the toolchain into
 * printing or embedding its environment from learning anything. Children are
 * also bounded in time and in how much they may print, and on Linux in memory
 * and in the size of the files they write.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Address space (KiB), file size (512-byte blocks) and CPU seconds a child may use on Linux.
 *
 * The address-space cap is sized against the function's memory, not against one compile: up to
 * `limits.maxConcurrent` (2) compiles run at once in one instance, so two capped children plus
 * Node itself (~100 MB) must fit in the smallest memory Vercel gives a function (1024 MB), or
 * two hostile sketches together could get the whole instance killed. Checked in WSL: all 11 corpus
 * sketches (the heaviest uses several libraries) build under this cap, and two concurrent
 * macro-bomb sketches inside a 1024 MB, no-swap cgroup end as compile errors, not as a killed process.
 */
const LINUX_LIMITS = { addressSpaceKb: 420 * 1024, fileBlocks: 128 * 2048, cpuSeconds: 40 };

const SHELL = '/bin/sh';
const hasShell = process.platform === 'linux' && existsSync(SHELL);

/**
 * The whole environment of a compiler child: where to put temporary files,
 * a fixed locale so messages are in English, and on Windows the one variable
 * without which programs fail to start. Nothing of the server's own.
 *
 * @param {{ tmpDir: string, binDir: string }} where
 * @returns {Record<string, string>}
 */
export function scrubbedEnv({ tmpDir, binDir }) {
  const env = { PATH: binDir, TMPDIR: tmpDir, TMP: tmpDir, TEMP: tmpDir, LANG: 'C', LC_ALL: 'C' };
  if (process.platform === 'win32') env.SystemRoot = process.env.SystemRoot ?? 'C:\\Windows';
  return env;
}

/**
 * Run a program to completion.
 *
 * Never rejects for a failing program: the exit code is in the result.
 * `timedOut` is set when it had to be killed for running past `timeoutMs`,
 * `overflowed` when it printed more than `maxOutput` bytes (it is killed then
 * too, and what it printed up to there is kept).
 *
 * @param {string} command  absolute path of the program
 * @param {string[]} args
 * @param {{ cwd: string, env: Record<string, string>, timeoutMs: number, maxOutput?: number, limits?: boolean, addressSpaceKb?: number }} options
 *   `addressSpaceKb` overrides the memory cap; only tests use it, to start Node itself as a stand-in child
 *   (V8 reserves more address space at start than a compiler child is allowed).
 * @returns {Promise<{ code: number | null, stdout: string, stderr: string, timedOut: boolean, overflowed: boolean, ms: number, error?: Error }>}
 */
export function run(command, args, { cwd, env, timeoutMs, maxOutput = 1024 * 1024, limits = true, addressSpaceKb = LINUX_LIMITS.addressSpaceKb }) {
  return new Promise((resolve) => {
    const started = Date.now();
    let file = command;
    let argv = args;
    if (limits && hasShell) {
      // `exec` replaces the shell, so the limits apply to the program and the pid stays the one we can kill.
      const { fileBlocks, cpuSeconds } = LINUX_LIMITS;
      const script =
        `ulimit -v ${addressSpaceKb} 2>/dev/null; ulimit -f ${fileBlocks} 2>/dev/null; ` +
        `ulimit -t ${cpuSeconds} 2>/dev/null; ulimit -c 0 2>/dev/null; exec "$0" "$@"`;
      file = SHELL;
      argv = ['-c', script, command, ...args];
    }

    let child;
    try {
      child = spawn(file, argv, {
        cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        // Its own process group on POSIX, so the driver's children (cc1plus, as, ld) die with it.
        detached: process.platform !== 'win32',
      });
    } catch (error) {
      resolve({ code: null, stdout: '', stderr: '', timedOut: false, overflowed: false, ms: 0, error });
      return;
    }

    const out = { stdout: [], stderr: [] };
    let size = 0;
    let timedOut = false;
    let overflowed = false;
    let spawnError;

    const kill = () => {
      if (child.exitCode !== null || child.pid === undefined) return;
      try {
        if (process.platform === 'win32') {
          spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        } else {
          process.kill(-child.pid, 'SIGKILL');
        }
      } catch {
        child.kill('SIGKILL');
      }
    };
    const collect = (name) => (chunk) => {
      if (overflowed) return;
      size += chunk.length;
      if (size > maxOutput) {
        overflowed = true;
        kill();
        return;
      }
      out[name].push(chunk);
    };
    child.stdout.on('data', collect('stdout'));
    child.stderr.on('data', collect('stderr'));

    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, Math.max(1, timeoutMs));

    const finish = (code) => {
      clearTimeout(timer);
      resolve({
        code,
        stdout: Buffer.concat(out.stdout).toString('utf8'),
        stderr: Buffer.concat(out.stderr).toString('utf8'),
        timedOut,
        overflowed,
        ms: Date.now() - started,
        ...(spawnError ? { error: spawnError } : {}),
      });
    };
    child.on('error', (error) => {
      spawnError = error;
      // A program that could not be started never closes.
      if (child.pid === undefined) finish(null);
    });
    child.on('close', finish);
  });
}

/** `name`, or `name.exe` on Windows, inside `dir`. */
export function program(dir, name) {
  return path.join(dir, process.platform === 'win32' ? `${name}.exe` : name);
}
