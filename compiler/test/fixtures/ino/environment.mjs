/**
 * Rebuild the macro table at the end of compiler/lib/ino.js: every macro a
 * sketch can use after `#include <Arduino.h>` on the UNO, as the compiler's
 * own preprocessor reports them (`avr-g++ -E -dD -CC`, with the flags the
 * Arduino IDE uses), sorted by where each one is defined:
 *
 *   ENV_COMPILER  the compiler's predefined macros and the -D flags
 *   ENV_SYSTEM    avr-libc and GCC's headers (the compiler marks them "system")
 *   ENV_CORE      the Arduino core (binary.h's B0 ... B11111111 are made in code)
 *
 *   node compiler/test/fixtures/ino/environment.mjs
 *
 * It needs the AVR toolchain and core the Arduino IDE installs; point
 * ARDUINO_DATA_DIR at another Arduino15 folder to use that one instead.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const compilerDir = path.resolve(here, '..', '..', '..');
const inoJs = path.join(compilerDir, 'lib', 'ino.js');
const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
const data = process.env.ARDUINO_DATA_DIR ?? path.join(localAppData, 'Arduino15');
const gxx = path.join(data, 'packages', 'arduino', 'tools', 'avr-gcc', '7.3.0-atmel3.6.1-arduino7', 'bin', 'avr-g++');
const core = path.join(data, 'packages', 'arduino', 'hardware', 'avr', '1.8.8');

const work = path.join(compilerDir, '.cache', 'environment');
mkdirSync(work, { recursive: true });
const input = path.join(work, 'env.cpp');
const output = path.join(work, 'env.dd');
writeFileSync(input, '#include <Arduino.h>\n');
const r = spawnSync(gxx, ['-c', '-g', '-Os', '-w', '-std=gnu++11', '-fpermissive', '-fno-exceptions', '-ffunction-sections',
  '-fdata-sections', '-fno-threadsafe-statics', '-Wno-error=narrowing', '-flto', '-w', '-x', 'c++', '-E', '-CC', '-dD',
  '-mmcu=atmega328p', '-DF_CPU=16000000L', '-DARDUINO=10607', '-DARDUINO_AVR_UNO', '-DARDUINO_ARCH_AVR',
  `-I${path.join(core, 'cores', 'arduino')}`, `-I${path.join(core, 'variants', 'standard')}`, input, '-o', output], { encoding: 'utf8' });
if (r.status !== 0) {
  console.error(`avr-g++ failed (${gxx}):\n${r.stderr ?? r.error}`);
  process.exit(1);
}

/** Whether a line ends inside a C comment (strings and // comments taken into account). */
function inComment(s, open) {
  for (let j = 0; j < s.length; j++) {
    if (open) {
      if (s[j] === '*' && s[j + 1] === '/') {
        open = false;
        j++;
      }
      continue;
    }
    if (s[j] === '"' || s[j] === "'") {
      const q = s[j];
      for (j++; j < s.length && s[j] !== q; j++) if (s[j] === '\\') j++;
    } else if (s[j] === '/' && s[j + 1] === '/') {
      break;
    } else if (s[j] === '/' && s[j + 1] === '*') {
      open = true;
      j++;
    }
  }
  return open;
}

const lines = readFileSync(output, 'latin1').replace(/\r/g, '').split('\n');
const macros = new Map();
/** What kind of file each header is, from the flags of the marker that enters it ("1", then "3" / "3 4"). */
const kinds = new Map([['<built-in>', 'compiler'], ['<command-line>', 'commandLine']]);
let group = 'compiler';
let open = false;
for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  const marker = /^# \d+ "((?:[^"\\]|\\.)*)"((?: \d)*)$/.exec(line);
  if (!open && marker) {
    const file = marker[1];
    const flags = marker[2].trim().split(' ');
    // a marker without "1" only moves within a file (or back to it); its "3" may be about one token
    if (flags.includes('1') && !kinds.has(file)) kinds.set(file, flags.includes('4') ? 'systemC' : flags.includes('3') ? 'system' : 'core');
    group = kinds.get(file) ?? 'core';
    continue;
  }
  if (!open && line.startsWith('#define ')) {
    let text = line;
    while (inComment(text, false)) text += '\n' + lines[++i];
    const name = /^#define ([A-Za-z_$][\w$]*)/.exec(text)[1];
    macros.delete(name);
    macros.set(name, { text: text.slice('#define '.length), group });
    continue;
  }
  if (!open && line.startsWith('#undef ')) {
    macros.delete(line.slice('#undef '.length).trim());
    continue;
  }
  open = inComment(line, open);
}

const groups = { compiler: [], commandLine: [], system: [], systemC: [], core: [] };
for (const [name, m] of macros) {
  if (/^B[01]{1,8}$/.test(name) && m.text === `${name} ${parseInt(name.slice(1), 2)}`) continue;
  if (m.text.includes('`') || m.text.includes('${')) throw new Error(`cannot put ${name} in a template literal`);
  groups[m.group].push(m.text);
}

const block = [
  '// BEGIN ENVIRONMENT',
  `const ENV_COMPILER = String.raw\`${groups.compiler.join('\n')}\`;`,
  `const ENV_COMMAND_LINE = String.raw\`${groups.commandLine.join('\n')}\`;`,
  `const ENV_SYSTEM = String.raw\`${groups.system.join('\n')}\`;`,
  `const ENV_SYSTEM_C = String.raw\`${groups.systemC.join('\n')}\`;`,
  `const ENV_CORE = String.raw\`${groups.core.join('\n')}\`;`,
  '// END ENVIRONMENT',
].join('\n');
const js = readFileSync(inoJs, 'utf8');
const start = js.indexOf('// BEGIN ENVIRONMENT');
const stop = js.indexOf('// END ENVIRONMENT') + '// END ENVIRONMENT'.length;
if (start < 0 || stop < start) throw new Error('no environment block in ' + inoJs);
writeFileSync(inoJs, js.slice(0, start) + block + js.slice(stop));
console.log(Object.entries(groups).map(([k, v]) => `${k} ${v.length}`).join(", ") + ` macros written to ${inoJs}`);
