/**
 * The compiler command lines, exactly as the Arduino IDE runs them.
 *
 * These were captured from arduino-cli 1.4.1 building for arduino:avr:uno
 * (docs/ARDUINO_LAB.md section 9). Any flag added or dropped here changes the
 * bytes of the HEX, and the end-to-end tests compare those bytes with the
 * IDE's own build, so the lists are kept as plain data.
 */
import { config } from './config.js';

/** `-mmcu`, `-D` and the board's own define, shared by every command. */
export function targetFlags(board) {
  return [
    `-mmcu=${board.mcu}`,
    `-DF_CPU=${board.fCpu}`,
    `-DARDUINO=${config.arduinoVersion}`,
    `-D${board.define}`,
    '-DARDUINO_ARCH_AVR',
  ];
}

/** avr-g++ -c, for the sketch, the core's .cpp files and library .cpp files. */
export function cxxFlags(board) {
  return [
    '-c', '-g', '-Os', '-w', '-std=gnu++11', '-fpermissive', '-fno-exceptions',
    '-ffunction-sections', '-fdata-sections', '-fno-threadsafe-statics', '-Wno-error=narrowing',
    '-MMD', '-flto',
    ...targetFlags(board),
  ];
}

/** avr-gcc -c, for .c files of the core and of libraries. */
export function cFlags(board) {
  return [
    '-c', '-g', '-Os', '-w', '-std=gnu11', '-ffunction-sections', '-fdata-sections',
    '-MMD', '-flto', '-fno-fat-lto-objects',
    ...targetFlags(board),
  ];
}

/** avr-gcc -c, for .S files of the core. */
export function asmFlags(board) {
  return ['-c', '-g', '-x', 'assembler-with-cpp', '-flto', '-MMD', ...targetFlags(board)];
}

/** avr-gcc, linking the sketch object, the library objects and core.a. */
export function linkFlags(board) {
  return ['-w', '-Os', '-g', '-flto', '-fuse-linker-plugin', '-Wl,--gc-sections', `-mmcu=${board.mcu}`];
}

/** `-I` for the core and the board's variant, in the IDE's order. */
export function coreIncludes(coreDir, board) {
  return [`-I${coreDir}/cores/arduino`, `-I${coreDir}/variants/${board.variant}`];
}

/**
 * Which compiler compiles a source file, and with which flags.
 *
 * @param {string} file
 * @param {object} board
 * @returns {{ tool: 'avr-gcc' | 'avr-g++', flags: string[] } | null} null for a file that is not compiled
 */
export function compilerFor(file, board) {
  if (file.endsWith('.cpp')) return { tool: 'avr-g++', flags: cxxFlags(board) };
  if (file.endsWith('.c')) return { tool: 'avr-gcc', flags: cFlags(board) };
  if (file.endsWith('.S')) return { tool: 'avr-gcc', flags: asmFlags(board) };
  return null;
}
