// What the compiler prints, turned into what a student sees (lib/messages.js),
// and the other parsers of compiler output (dependency lists, -H, avr-size).
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { clip, parseMessages } from '../lib/messages.js';
import { parseSizes, splitOpenedFiles } from '../lib/pipeline.js';
import { parseDeps } from '../lib/safety.js';

// Paths shaped like the real ones on whichever system runs the test.
const base = path.join(os.tmpdir(), 'rh-messages');
const jobDir = path.join(base, 'jobs', 'job-1');
const coreDir = path.join(base, 'core');
const avrDir = path.join(base, 'avr');
const servoDir = path.join(base, 'libraries', 'Servo');
const context = {
  jobDir,
  roots: [
    { dir: coreDir, label: 'core' },
    { dir: avrDir, label: 'avr' },
    { dir: servoDir, label: 'Servo' },
  ],
  sketchName: 'sketch.ino',
  headers: ['Servo.h', 'Wire.h'],
};
const wstring = path.join(coreDir, 'cores', 'arduino', 'WString.h');
const arduinoH = path.join(coreDir, 'cores', 'arduino', 'Arduino.h');

// Captured from avr-g++ 7.3.0 with -fno-diagnostics-show-caret (paths replaced).
const AMBIGUOUS = [
  "sketch.ino: In function 'void setup()':",
  "sketch.ino:1:24: warning: invalid conversion from 'const char*' to 'int' [-fpermissive]",
  "sketch.ino:1:40: error: conversion from 'int' to 'String' is ambiguous",
  `In file included from ${arduinoH}:232:0,`,
  '                 from sketch.ino.cpp:1:',
  `${wstring}:64:2: note: candidate: String::String(const __FlashStringHelper*) <near match>`,
  `${wstring}:64:2: note:   conversion of argument 1 would be ill-formed:`,
  "sketch.ino:1:45: error: 'class String' has no member named 'nothing'; did you mean 'String'?",
  "sketch.ino: In function 'void loop()':",
  "sketch.ino:2:15: error: 'bar' was not declared in this scope",
].join('\n');

test('errors in the sketch keep their line and column', () => {
  const parsed = parseMessages(AMBIGUOUS, context);
  assert.deepEqual(parsed.errors, [
    { line: 1, column: 40, message: "conversion from 'int' to 'String' is ambiguous" },
    { line: 1, column: 45, message: "'class String' has no member named 'nothing'; did you mean 'String'?" },
    { line: 2, column: 15, message: "'bar' was not declared in this scope" },
  ]);
  assert.equal(parsed.assembler, false);
});

test('the server paths are taken out of the output, and core files get short names', () => {
  const parsed = parseMessages(AMBIGUOUS, context);
  assert.ok(!parsed.output.includes(base), parsed.output);
  assert.match(parsed.output, /^In file included from core\/cores\/arduino\/Arduino\.h:232,$/m);
  assert.match(parsed.output, /core\/cores\/arduino\/WString\.h:64:2: note: candidate/);
  assert.match(parsed.output, /^sketch\.ino:2:15: error: 'bar' was not declared in this scope$/m);
  assert.match(parsed.output, /^sketch\.ino: In function 'void loop\(\)':$/m);
});

test('a missing header becomes a kind sentence that lists the libraries on offer', () => {
  const text = ['sketch.ino:1:10: fatal error: Sevro.h: No such file or directory', 'compilation terminated.'].join('\r\n');
  const parsed = parseMessages(text, context);
  assert.equal(parsed.errors.length, 1);
  assert.equal(parsed.errors[0].line, 1);
  assert.equal(parsed.errors[0].column, 10);
  assert.equal(parsed.errors[0].message, 'Sevro.h was not found. Check the spelling of the #include. The libraries you can use here: Servo.h, Wire.h.');
  assert.match(parsed.output, /^compilation terminated\.$/m);
});

test('an error inside a library is reported at the sketch line that included it', () => {
  const servoH = path.join(servoDir, 'src', 'Servo.h');
  const text = [
    `In file included from sketch.ino:3:0:`,
    `${servoH}:10:3: error: #error "This library only supports boards with an AVR processor."`,
  ].join('\n');
  const parsed = parseMessages(text, context);
  assert.deepEqual(parsed.errors, [
    { line: 3, column: null, message: '#error "This library only supports boards with an AVR processor." (in Servo/src/Servo.h, line 10)' },
  ]);
  assert.ok(!parsed.output.includes(base));
});

test('lines about files outside the lab are dropped, and that is reported', () => {
  const text = [
    "/etc/passwd:1:5: error: expected constructor, destructor, or type conversion before ':' token",
    'root:x:0:0:root:/root:/bin/bash',
    "sketch.ino:4:1: error: 'x' does not name a type",
  ].join('\n');
  const parsed = parseMessages(text, context);
  assert.equal(parsed.hidden, true);
  assert.ok(!parsed.output.includes('passwd'));
  assert.ok(!parsed.output.includes('root:'));
  assert.deepEqual(parsed.errors, [{ line: 4, column: 1, message: "'x' does not name a type" }]);
});

test('assembler messages are never passed on (they quote what the assembler read)', () => {
  const text = [
    `${path.join(jobDir, 'ccAbc.s')}: Assembler messages:`,
    `${path.join(jobDir, 'ccAbc.s')}:12: Error: junk at end of line, first unrecognized character is 'r'`,
    'sketch.ino:2:1: error: something else',
  ].join('\n');
  const parsed = parseMessages(text, context);
  assert.equal(parsed.assembler, true);
  assert.ok(!/Assembler|junk/.test(parsed.output), parsed.output);
});

test('linker errors: a missing setup() or loop() is explained, other undefined names too', () => {
  const ltrans = path.join(jobDir, 'ccXYZ.ltrans0.ltrans.o');
  const text = [
    `${ltrans}: In function 'main':`,
    `${path.join(coreDir, 'cores', 'arduino', 'main.cpp')}:43: undefined reference to \`setup'`,
    `${ltrans}:(.text.startup.main+0x8a): undefined reference to \`setup'`,
    `sketch.ino:5: undefined reference to \`blinkTwice()'`,
    'collect2.exe: error: ld returned 1 exit status',
  ].join('\n');
  const parsed = parseMessages(text, context);
  assert.deepEqual(parsed.errors, [
    { line: null, column: null, message: 'The sketch has no setup() function. Every sketch needs both setup() and loop().' },
    { line: 5, column: null, message: "'blinkTwice()' is used but never defined. Check the spelling, or write the function." },
  ]);
  assert.match(parsed.output, /^collect2: error: ld returned 1 exit status$/m);
  assert.ok(!parsed.output.includes(base));
});

test('clip cuts on a line boundary and says so', () => {
  const text = Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n');
  const cut = clip(text, 50);
  assert.ok(cut.length < 90);
  assert.match(cut, /\n\.\.\. \(more messages not shown\)$/);
  assert.equal(clip('short', 50), 'short');
});

test('parseDeps reads gcc -M output, Windows paths and escaped spaces included', () => {
  const text = [
    'sketch: sketch.ino.cpp \\',
    ' C:/Users/PC/AppData/Local/Arduino15/hardware/avr/1.8.8/cores/arduino/Arduino.h \\',
    ' c:\\users\\pc\\appdata\\local\\arduino15\\avr\\include\\stdlib.h \\',
    ' /home/a\\ b/My\\ Lib/x.h /tmp/$$dollar.h \\#hash.h',
    '',
  ].join('\n');
  assert.deepEqual(parseDeps(text), [
    'sketch.ino.cpp',
    'C:/Users/PC/AppData/Local/Arduino15/hardware/avr/1.8.8/cores/arduino/Arduino.h',
    'c:\\users\\pc\\appdata\\local\\arduino15\\avr\\include\\stdlib.h',
    '/home/a b/My Lib/x.h',
    '/tmp/$dollar.h',
    '#hash.h',
  ]);
});

test('splitOpenedFiles separates the -H list from the messages', () => {
  const stderr = [
    '. /core/Arduino.h',
    '.. /avr/include/stdlib.h',
    'Multiple include guards may be useful for:',
    '/avr/include/avr/fuse.h',
    "sketch.ino:2:1: error: 'x' does not name a type",
  ].join('\n');
  const { opened, rest } = splitOpenedFiles(stderr);
  assert.deepEqual(opened, ['/core/Arduino.h', '/avr/include/stdlib.h']);
  assert.equal(rest, "sketch.ino:2:1: error: 'x' does not name a type");
});

test('parseSizes counts as the IDE does: program = .text + .data, data = .data + .bss', () => {
  const text = [
    'sketch.elf  :',
    'section                     size      addr',
    '.data                         18   8388864',
    '.text                       2138         0',
    '.bss                         170   8388882',
    '.comment                      17         0',
    '.debug_info                 5000         0',
    'Total                       7343',
  ].join('\n');
  assert.deepEqual(parseSizes(text), { program: 2156, data: 188 });
});
