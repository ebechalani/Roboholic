// A sketch cannot read the server's files (lib/safety.js, and the -M pass in lib/pipeline.js).
//
// Every way C++ has of pulling a file into a build is tried against a "secret"
// file outside the lab. Each must be refused, or be harmless: the build may
// succeed, but nothing of the file reaches the answer. Which of the two
// happens is asserted for each, so a change of behaviour shows up here.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { boardFor } from '../lib/config.js';
import { compileSketch } from '../lib/pipeline.js';
import { bannedDirective, checkAssembly, isSlimLtoAssembly, outsideIncludes } from '../lib/safety.js';
import { toolchainOrReason } from './helpers.mjs';

const MARK = 'RHSECRET';
// Valid C++, so that a build that did include it would succeed and carry it into the HEX.
const SECRET_SOURCE = `const char leaked[] = "${MARK}-content-41f7";\n`;
const SECRET_HEX = Buffer.from(`${MARK}-content-41f7`).toString('hex').toUpperCase();

describe('the assembly check', () => {
  test('directives that read files, build macros or drop the dots are found, in any case', () => {
    for (const [text, found] of [
      ['\t.incbin "/etc/passwd"', '.incbin'],
      ['\t.INCLUDE "x.s"', '.include'],
      ['foo: .incbin "a"', '.incbin'],
      ['\t.macro m\n\t.endm', '.macro'],
      ['\t.irp x,1,2', '.irp'],
      ['\t.irpc x,abc', '.irpc'],
      ['\t.altmacro', '.altmacro'],
      ['\t.mri 1', '.mri'],
      ['\t.inc\\\nbin "x"', 'a line ending in a backslash'],
    ]) {
      assert.equal(bannedDirective(text), found, text);
    }
  });

  test('ordinary compiler output passes: section names and symbols that merely contain the words', () => {
    for (const text of [
      '\t.section\t.text.macro,"ax",@progbits',
      '\tcall foo.include',
      '\t.section .progmem.data.incbin_table,"a",@progbits',
      '\t.string "a word glued to a name is not a directive: a.include, b.incbin"',
      '\t.text\n\tldi r24,lo8(13)\n\tcall pinMode',
    ]) {
      assert.equal(bannedDirective(text), null, text);
    }
  });

  test('slim LTO objects are recognised by their exact shape and not searched', () => {
    const slim = [
      '\t.file\t"sketch.ino.cpp"',
      '__SP_H__ = 0x3e',
      '\t.section\t.gnu.lto_.inline.0,"e",@progbits',
      '\t.string\t"x\\234.incbin\\001"',
      '\t.text',
      '\t.comm\t__gnu_lto_v1,1,1',
      '\t.ident\t"GCC: (GNU) 7.3.0"',
      '',
    ].join('\n');
    assert.equal(isSlimLtoAssembly(slim), true);
    assert.equal(checkAssembly(slim), null);
    // One statement of another shape and the whole file is searched.
    const mixed = `${slim}\n\t.incbin "/etc/passwd"\n`;
    assert.equal(isSlimLtoAssembly(mixed), false);
    assert.equal(checkAssembly(mixed), '.incbin');
  });

  test('outsideIncludes resolves relative paths and ../ before comparing', () => {
    const root = path.join(os.tmpdir(), 'rh-allow');
    const job = path.join(root, 'jobs', 'job-1');
    const lib = path.join(root, 'lib');
    const files = ['sketch.ino.cpp', path.join(lib, 'a.h'), '../../lib/b.h', '../../secret.h', path.join(root, 'libx', 'c.h')];
    assert.deepEqual(outsideIncludes(files, job, [job, lib]), ['../../secret.h', path.join(root, 'libx', 'c.h')]);
  });
});

describe('sketches that try to read a file outside the lab', () => {
  let toolchain;
  let reason;
  let base;
  let jobsDir;
  let secret;
  const slash = (p) => p.replace(/\\/g, '/');

  before(async () => {
    ({ toolchain, reason } = await toolchainOrReason());
    base = mkdtempSync(path.join(os.tmpdir(), 'rh-safety-'));
    jobsDir = path.join(base, 'jobs');
    mkdirSync(path.join(base, 'secret'), { recursive: true });
    secret = path.join(base, 'secret', 'secret.h');
    writeFileSync(secret, SECRET_SOURCE);
  });
  after(() => rmSync(base, { recursive: true, force: true }));

  /** Compile `body` (the secret's absolute path is `S`, its path from the job directory `R`). */
  const attempt = async (t, body) => {
    if (!toolchain) return t.skip(reason);
    const sketch = body.replaceAll('$S', slash(secret)).replaceAll('$R', '../../secret/secret.h');
    const outcome = await compileSketch({ sketch, board: boardFor('uno'), toolchain, jobsDir });
    const everything = JSON.stringify(outcome);
    assert.ok(!everything.includes(MARK), `the secret leaked: ${everything.slice(0, 400)}`);
    if (outcome.kind === 'ok') assert.ok(!outcome.hex.replace(/\r?\n:[0-9A-F]{8}/g, '').includes(SECRET_HEX.slice(0, 16)));
    assert.deepEqual(readdirSync(jobsDir), [], 'the job directory was not deleted');
    return outcome;
  };
  const refusedFor = (outcome, what) => {
    assert.equal(outcome.kind, 'errors', JSON.stringify(outcome).slice(0, 400));
    assert.match(outcome.errors[0].message, what);
  };
  const READS = /tries to read .*which is not part of the lab/;
  const ASM = /assembler text that reads a file or defines macros/;
  const loop = '\nvoid setup() {}\nvoid loop() {}\n';

  test('#include of an absolute path: refused', async (t) => {
    const outcome = await attempt(t, `#include "$S"${loop}`);
    if (!outcome) return;
    refusedFor(outcome, READS);
    assert.equal(outcome.errors[0].line, 1);
  });

  test('#include with ../ out of the job directory: refused', async (t) => {
    const outcome = await attempt(t, `#include "$R"${loop}`);
    if (outcome) refusedFor(outcome, READS);
  });

  test('#include of a path computed by macros: refused', async (t) => {
    const outcome = await attempt(t, `#define STR(x) #x\n#define XSTR(x) STR(x)\n#define WHERE $R\n#include XSTR(WHERE)${loop}`);
    if (outcome) refusedFor(outcome, READS);
  });

  test('%:include, the digraph spelling: refused', async (t) => {
    const outcome = await attempt(t, `%:include "$S"${loop}`);
    if (outcome) refusedFor(outcome, READS);
  });

  test('#include_next: refused', async (t) => {
    const outcome = await attempt(t, `#include_next "$S"${loop}`);
    if (outcome) refusedFor(outcome, READS);
  });

  test('#import: refused', async (t) => {
    const outcome = await attempt(t, `#import "$S"${loop}`);
    if (outcome) refusedFor(outcome, READS);
  });

  test('__has_include probes: harmless (they say whether a file exists, never what is in it)', async (t) => {
    const outcome = await attempt(
      t,
      `#if __has_include("$S")\nconst int there = 1;\n#else\nconst int there = 0;\n#endif\nvoid setup() { Serial.begin(9600); Serial.print(there); }\nvoid loop() {}\n`,
    );
    if (outcome) assert.equal(outcome.kind, 'ok', JSON.stringify(outcome).slice(0, 400));
  });

  test('#pragma GCC dependency: harmless (the preprocessor only compares the file\'s date with the sketch\'s)', async (t) => {
    const outcome = await attempt(t, `#pragma GCC dependency "$S"${loop}`);
    if (outcome) assert.equal(outcome.kind, 'ok', JSON.stringify(outcome).slice(0, 400));
  });

  test('.incbin in a top-level asm statement: refused, no HEX', async (t) => {
    const outcome = await attempt(t, `asm(".section .progmem.data\\n.incbin \\"$S\\"\\n.text");${loop}`);
    if (outcome) refusedFor(outcome, ASM);
  });

  test('.incbin in asm inside a function: refused, no HEX', async (t) => {
    const outcome = await attempt(t, `void setup() { asm volatile(".incbin \\"$S\\""); }\nvoid loop() {}\n`);
    if (outcome) refusedFor(outcome, ASM);
  });

  test('.include in asm: refused, and the assembler\'s complaint about the file is not shown', async (t) => {
    const outcome = await attempt(t, `asm(".include \\"$S\\"");${loop}`);
    if (outcome) refusedFor(outcome, ASM);
  });

  test('.incbin smuggled through a section name: refused', async (t) => {
    const outcome = await attempt(
      t,
      // `used` and a read through pgm_read_byte keep the array, so gcc really writes the section name into the
      // assembly - verbatim, newlines and all (checked by hand with avr-g++ -S).
      `__attribute__((used, section(".progmem.x\\n.incbin \\"$S\\"\\n.section .progmem.y"))) const char x[4] = {1, 2, 3, 4};\n` +
        `void setup() { Serial.begin(9600); Serial.print(pgm_read_byte(&x[2])); }\nvoid loop() {}\n`,
    );
    if (outcome) refusedFor(outcome, ASM);
  });

  test('a directive built by an assembler macro: refused', async (t) => {
    const outcome = await attempt(t, `asm(".macro grab f\\n.incbin \\"\\\\f\\"\\n.endm\\ngrab $S");${loop}`);
    if (outcome) refusedFor(outcome, ASM);
  });

  test('#line naming the secret file: harmless (the compiler never quotes source lines)', async (t) => {
    const outcome = await attempt(t, `#line 1 "$S"\nint x = ;${loop}`);
    if (!outcome) return;
    assert.equal(outcome.kind, 'errors');
    assert.ok(!JSON.stringify(outcome).includes(slash(secret)), 'the path of the file appears in the answer');
  });

  test('an ordinary sketch next to all this still builds', async (t) => {
    const outcome = await attempt(t, `void setup() { pinMode(13, OUTPUT); }\nvoid loop() { digitalWrite(13, !digitalRead(13)); delay(500); }\n`);
    if (outcome) assert.equal(outcome.kind, 'ok');
  });
});
