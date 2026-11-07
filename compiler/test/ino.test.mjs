/**
 * ino.js against the oracle. Every folder in fixtures/ino holds a sketch.ino
 * and the sketch.ino.cpp the Arduino IDE's arduino-cli made of it
 * (expected.cpp, refreshed by fixtures/ino/regenerate.mjs). inoToCpp must
 * produce the same text, byte for byte.
 *
 *   node --test compiler/test/ino.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inoToCpp } from '../lib/ino.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'ino');
const names = readdirSync(fixtures, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(path.join(fixtures, d.name, 'expected.cpp')))
  .map((d) => d.name)
  .sort();

/** The sketch as the service receives it: text, decoded as UTF-8. */
const read = (name, file) => readFileSync(path.join(fixtures, name, file), 'utf8');

test('there are fixtures to compare against', () => {
  assert.ok(names.length >= 46, `only ${names.length} fixtures in ${fixtures}`);
});

for (const name of names) {
  test(`same as the Arduino IDE: ${name}`, () => {
    assert.equal(inoToCpp(read(name, 'sketch.ino'), 'sketch.ino'), read(name, 'expected.cpp'));
  });
}

test('the file name goes into every #line, quoted as C does it', () => {
  const cpp = inoToCpp('void setup() {}\nvoid loop() {}\n', 'my "best"\\sketch.ino');
  const lines = cpp.split('\n').filter((l) => l.startsWith('#line'));
  assert.ok(lines.length > 0);
  for (const line of lines) assert.match(line, /^#line \d+ "my \\"best\\"\\\\sketch\.ino"$/);
});

test('the default file name is sketch.ino', () => {
  assert.equal(inoToCpp('int x;\n'), '#include <Arduino.h>\n#line 1 "sketch.ino"\nint x;\n\n');
});

test('never throws, whatever it is given', () => {
  const nasty = [
    '', '\n', '{', '}', '}}}}', '((((', '"', "'", '/*', '//', '#', '#if', '#if 1', '#endif', '#else', '#define',
    '#define F(', '#define F(x) F(x)\nF(F(F(1)))', 'template', 'template <', 'operator', 'void f(', 'void f() {',
    'int f() { return "}"; }}', '\0\u0001￿', 'R"(', 'R"x(}', '\\\n\\\n', '#include', 'extern "C" {',
    'ISR(', 'enum { A, B', 'class A { void f() {} ', 'a'.repeat(10000), '{'.repeat(5000), '('.repeat(5000) + ')'.repeat(5000),
    '#define A A B\n#define B A\nA', '#if (1 ? 2 : (3)\n#endif', '#if 1/0\n#endif', '#if 99999999999999999999\n#endif',
  ];
  for (const sketch of nasty) {
    assert.doesNotThrow(() => inoToCpp(sketch), JSON.stringify(sketch.slice(0, 40)));
    assert.equal(typeof inoToCpp(sketch), 'string');
  }
  assert.doesNotThrow(() => inoToCpp(undefined));
  assert.doesNotThrow(() => inoToCpp(null, null));
  assert.doesNotThrow(() => inoToCpp(42));
});

test('is fast: every fixture, ten times over, well under a second', () => {
  const sketches = names.map((n) => read(n, 'sketch.ino'));
  const start = performance.now();
  for (let i = 0; i < 10; i++) for (const s of sketches) inoToCpp(s);
  const ms = performance.now() - start;
  assert.ok(ms < 1000, `${ms.toFixed(0)} ms for ${sketches.length * 10} sketches`);
});

test('a large sketch takes milliseconds, not seconds', () => {
  let sketch = '';
  for (let i = 0; i < 2000; i++) sketch += `int f${i}(int a, int b) {\n  if (a < b) { return a; }\n  return b; // }\n}\n`;
  const start = performance.now();
  const cpp = inoToCpp(sketch);
  const ms = performance.now() - start;
  assert.ok(cpp.includes('#line 1 "sketch.ino"\nint f0(int a, int b);\n'));
  assert.ok(ms < 500, `${ms.toFixed(0)} ms`);
});
