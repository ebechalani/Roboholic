// What goes into the bundle (lib/prepare.js) and how archives are unpacked (lib/archive.js).
import assert from 'node:assert/strict';
import { createWriteStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import { after, before, describe, test } from 'node:test';
import tar from 'tar-stream';
import { packTarGz, untar } from '../lib/archive.js';
import { bundleKeeps, toolchainKeeps } from '../lib/prepare.js';

describe('the toolchain files the bundle keeps', () => {
  const v = '7.3.0';
  test('the C++ front end, the LTO pieces, the assembler and linker; not the C front end', () => {
    for (const rel of [
      'bin/avr-gcc',
      'bin/avr-g++',
      'bin/avr-gcc-ar',
      'bin/avr-ar',
      'bin/avr-objcopy',
      'bin/avr-size',
      'avr/bin/as',
      'avr/bin/ld',
      `libexec/gcc/avr/${v}/cc1plus`,
      `libexec/gcc/avr/${v}/lto1`,
      `libexec/gcc/avr/${v}/lto-wrapper`,
      `libexec/gcc/avr/${v}/collect2`,
      `libexec/gcc/avr/${v}/liblto_plugin.so`,
      `libexec/gcc/avr/${v}/liblto_plugin.so.0.0.0`,
    ]) {
      assert.equal(toolchainKeeps(rel), true, rel);
    }
    for (const rel of [`libexec/gcc/avr/${v}/cc1`, 'bin/avr-gdb', 'bin/avr-objdump', `libexec/gcc/avr/${v}/plugin/gengtype`, `lib/gcc/avr/${v}/plugin/include/tree.h`]) {
      assert.equal(toolchainKeeps(rel), false, rel);
    }
  });

  test('the avr5 libraries and the ATmega328P device files only', () => {
    for (const rel of [
      `lib/gcc/avr/${v}/avr5/libgcc.a`,
      `lib/gcc/avr/${v}/device-specs/specs-atmega328p`,
      // lto-wrapper calls the driver again with -mmcu=avr5 (found by the WSL check: without it nothing links).
      `lib/gcc/avr/${v}/device-specs/specs-avr5`,
      `lib/gcc/avr/${v}/include/stdint.h`,
      'avr/lib/avr5/libc.a',
      'avr/lib/avr5/libm.a',
      'avr/lib/avr5/crtatmega328p.o',
      'avr/lib/ldscripts/avr5.xn',
      'avr/include/avr/io.h',
      'avr/include/avr/iom328p.h',
      'avr/include/avr/pgmspace.h',
      'avr/include/util/delay.h',
    ]) {
      assert.equal(toolchainKeeps(rel), true, rel);
    }
    for (const rel of [
      `lib/gcc/avr/${v}/avr6/libgcc.a`,
      `lib/gcc/avr/${v}/libgcc.a`,
      `lib/gcc/avr/${v}/device-specs/specs-atmega2560`,
      `lib/gcc/avr/${v}/device-specs/specs-avr6`,
      'avr/lib/avr6/libc.a',
      'avr/lib/ldscripts/avr6.xn',
      'avr/include/avr/iom2560.h',
    ]) {
      assert.equal(toolchainKeeps(rel), false, rel);
    }
  });

  test('of the tree: headers and prebuilt objects, not sources, examples or dependency files', () => {
    for (const rel of [
      'manifest.json',
      '.ready',
      'core/cores/arduino/Arduino.h',
      'core/variants/standard/pins_arduino.h',
      'core/libraries/Wire/src/utility/twi.h',
      'libraries/Servo/src/Servo.h',
      'libraries/Servo/src/avr/ServoTimers.h',
      'libraries/Servo/library.properties',
      'build/uno/core/core.a',
      'build/uno/libraries/Servo/avr/Servo.cpp.o',
    ]) {
      assert.equal(bundleKeeps(rel), true, rel);
    }
    for (const rel of [
      'core/cores/arduino/main.cpp',
      'core/libraries/Wire/src/Wire.cpp',
      'core/libraries/HID/src/HID.h',
      'core/bootloaders/optiboot/optiboot_atmega328.hex',
      'libraries/Servo/src/avr/Servo.cpp',
      'libraries/Servo/examples/Sweep/Sweep.ino',
      'build/uno/core/wiring.c.o',
      'build/uno/libraries/Servo/avr/Servo.cpp.d',
      'avr/libexec/gcc/avr/7.3.0/cc1',
    ]) {
      assert.equal(bundleKeeps(rel), false, rel);
    }
  });
});

describe('unpacking archives', () => {
  let dir;
  before(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'rh-archive-'));
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  /** Write a .tar.gz with the given entries (tar-stream headers plus content). */
  const makeTar = async (file, entries) => {
    const pack = tar.pack();
    const done = pipeline(pack, zlib.createGzip(), createWriteStream(file));
    for (const { content = '', ...header } of entries) pack.entry(header, content);
    pack.finalize();
    await done;
  };

  test('members that would land outside the destination are skipped', async () => {
    const file = path.join(dir, 'evil.tar.gz');
    await makeTar(file, [
      { name: 'top/ok.txt', content: 'fine' },
      { name: 'top/../../escaped.txt', content: 'bad' },
      { name: '../escaped2.txt', content: 'bad' },
      { name: 'top/link-out', type: 'symlink', linkname: '../../../etc/passwd' },
      { name: 'top/abs-link', type: 'symlink', linkname: '/etc/passwd' },
    ]);
    const dest = path.join(dir, 'out1');
    await untar(file, dest, { strip: 1 });
    assert.equal(readFileSync(path.join(dest, 'ok.txt'), 'utf8'), 'fine');
    assert.equal(existsSync(path.join(dir, 'escaped.txt')), false);
    assert.equal(existsSync(path.join(dir, 'escaped2.txt')), false);
    assert.equal(existsSync(path.join(dest, 'link-out')), false);
    assert.equal(existsSync(path.join(dest, 'abs-link')), false);
  });

  test('a chain of links inside the archive becomes plain copies, executable bits kept', async () => {
    const file = path.join(dir, 'links.tar.gz');
    await makeTar(file, [
      { name: 'lib/liblto_plugin.so', type: 'symlink', linkname: 'liblto_plugin.so.0' },
      { name: 'lib/liblto_plugin.so.0', type: 'symlink', linkname: 'liblto_plugin.so.0.0.0' },
      { name: 'lib/liblto_plugin.so.0.0.0', content: 'ELF...', mode: 0o755 },
      { name: 'bin/tool', content: '#!/bin/sh', mode: 0o755 },
      { name: 'bin/hard', type: 'link', linkname: 'bin/tool' },
    ]);
    const dest = path.join(dir, 'out2');
    await untar(file, dest);
    for (const name of ['liblto_plugin.so', 'liblto_plugin.so.0', 'liblto_plugin.so.0.0.0']) {
      const target = path.join(dest, 'lib', name);
      assert.equal(readFileSync(target, 'utf8'), 'ELF...');
      assert.equal(statSync(target).isFile(), true);
    }
    assert.equal(readFileSync(path.join(dest, 'bin', 'hard'), 'utf8'), '#!/bin/sh');
    if (process.platform !== 'win32') assert.equal(statSync(path.join(dest, 'bin', 'tool')).mode & 0o111, 0o111);
  });

  test('packTarGz packs the same tree to the same bytes, and untar gives it back', async () => {
    const tree = path.join(dir, 'tree');
    mkdirSync(path.join(tree, 'a', 'b'), { recursive: true });
    writeFileSync(path.join(tree, 'a', 'b', 'x.h'), 'x');
    writeFileSync(path.join(tree, 'manifest.json'), '{}');
    const entries = ['a/b/x.h', 'manifest.json'];
    await packTarGz(tree, entries, path.join(dir, 'p1.tar.gz'));
    await packTarGz(tree, entries, path.join(dir, 'p2.tar.gz'));
    assert.deepEqual(readFileSync(path.join(dir, 'p1.tar.gz')), readFileSync(path.join(dir, 'p2.tar.gz')));
    const back = path.join(dir, 'back');
    const { files } = await untar(path.join(dir, 'p1.tar.gz'), back);
    assert.equal(files, 2);
    assert.equal(readFileSync(path.join(back, 'a', 'b', 'x.h'), 'utf8'), 'x');
  });
});
