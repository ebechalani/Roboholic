// A compiler child never sees the server's environment (lib/exec.js).
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { run, scrubbedEnv } from '../lib/exec.js';

const SECRET_NAME = 'RH_TEST_SECRET';
const SECRET = 'do-not-leak-6f1c2a';
// Node stands in for the compiler in these tests. V8 reserves far more address space when it starts
// than a compiler child is allowed, so its cap is raised; what is tested here is the environment,
// the timeout and the output limit, not the memory cap (the corpus and safety tests cover that).
const NODE_CHILD = { addressSpaceKb: 8 * 1024 * 1024 };

test('a child started by run() cannot see a variable set in the server\'s environment', async () => {
  process.env[SECRET_NAME] = SECRET;
  try {
    const tmpDir = os.tmpdir();
    const env = scrubbedEnv({ tmpDir, binDir: path.dirname(process.execPath) });
    // Node stands in for the compiler: it prints everything it was given.
    for (const limits of [true, false]) {
      const result = await run(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(process.env))'], {
        cwd: tmpDir,
        env,
        timeoutMs: 20_000,
        limits,
        ...NODE_CHILD,
      });
      assert.equal(result.code, 0, result.stderr);
      const seen = JSON.parse(result.stdout);
      assert.equal(seen[SECRET_NAME], undefined);
      assert.ok(!result.stdout.includes(SECRET));
      // Nothing but what scrubbedEnv chose, plus what the platform adds by itself: on Linux the shell that
      // applies the limits sets PWD, SHLVL and _; on Windows libuv always copies a fixed list of system
      // variables (uv's "required" environment) into every child. Windows is only ever local development.
      const platformAdds =
        process.platform === 'win32'
          ? ['HOMEDRIVE', 'HOMEPATH', 'LOGONSERVER', 'PATH', 'SYSTEMDRIVE', 'SYSTEMROOT', 'TEMP', 'USERDOMAIN', 'USERNAME', 'USERPROFILE', 'WINDIR']
          : ['PWD', 'SHLVL', '_', 'OLDPWD'];
      const extra = Object.keys(seen).filter((name) => !(name in env) && !platformAdds.includes(name.toUpperCase()));
      assert.deepEqual(extra, [], `unexpected variables: ${extra.join(', ')}`);
    }
  } finally {
    delete process.env[SECRET_NAME];
  }
});

test('scrubbedEnv holds the temp directory, a PATH of the toolchain only and a fixed locale', () => {
  const env = scrubbedEnv({ tmpDir: '/tmp/job', binDir: '/opt/avr/bin' });
  assert.equal(env.PATH, '/opt/avr/bin');
  assert.equal(env.TMPDIR, '/tmp/job');
  assert.equal(env.LC_ALL, 'C');
  const allowed = new Set(['PATH', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL', 'SystemRoot']);
  assert.deepEqual(Object.keys(env).filter((name) => !allowed.has(name)), []);
});

test('run() kills a child that runs too long, and one that prints too much', async () => {
  const tmpDir = os.tmpdir();
  const env = scrubbedEnv({ tmpDir, binDir: path.dirname(process.execPath) });
  const slow = await run(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { cwd: tmpDir, env, timeoutMs: 300, ...NODE_CHILD });
  assert.equal(slow.timedOut, true);
  assert.ok(slow.ms < 10_000);
  const loud = await run(process.execPath, ['-e', 'for (;;) process.stdout.write("x".repeat(65536))'], {
    cwd: tmpDir,
    env,
    timeoutMs: 20_000,
    maxOutput: 100_000,
    ...NODE_CHILD,
  });
  assert.equal(loud.overflowed, true);
  assert.ok(loud.stdout.length <= 100_000);
});
