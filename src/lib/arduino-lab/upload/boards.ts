/**
 * The boards the lab can upload to (docs/ARDUINO_LAB.md §8): the ATmega328P
 * family behind a serial bootloader.
 */
import type { BoardProfile } from './types';

/**
 * Signatures of the chips sold as "ATmega328": the 328P every genuine UNO and
 * Nano carries, the plain 328 and the 328PB found on some clones. They take
 * the same sketches.
 */
export const ATMEGA328_SIGNATURES: readonly (readonly [number, number, number])[] = [
  [0x1e, 0x95, 0x0f], // ATmega328P
  [0x1e, 0x95, 0x14], // ATmega328
  [0x1e, 0x95, 0x16], // ATmega328PB
];

/** Flash page size of the ATmega328 family, in bytes. */
export const ATMEGA328_PAGE_BYTES = 128;

/** Room for a sketch beside optiboot, the 512-byte bootloader of the UNO and of newer Nanos. */
export const OPTIBOOT_MAX_SKETCH_BYTES = 32256;

/** Speed the old 2 KB bootloader (ATmegaBOOT, on older Nanos and most clones) talks at. */
export const OLD_BOOTLOADER_BAUD = 57600;

/** Room for a sketch beside the old 2 KB bootloader. */
export const OLD_BOOTLOADER_MAX_SKETCH_BYTES = 30720;

/** The Arduino UNO: optiboot at 115200 baud. */
export const UNO_BOARD: BoardProfile = {
  id: 'uno',
  name: 'Arduino UNO',
  compileTarget: 'uno',
  signatures: ATMEGA328_SIGNATURES,
  pageSize: ATMEGA328_PAGE_BYTES,
  maxSketchBytes: OPTIBOOT_MAX_SKETCH_BYTES,
  bauds: [115200],
};

/**
 * The Arduino Nano. Same chip and same sketches as the UNO; newer ones carry
 * optiboot, older ones and most clones the old bootloader, so both speeds are
 * tried.
 */
export const NANO_BOARD: BoardProfile = {
  id: 'nano',
  name: 'Arduino Nano',
  compileTarget: 'uno',
  signatures: ATMEGA328_SIGNATURES,
  pageSize: ATMEGA328_PAGE_BYTES,
  maxSketchBytes: OPTIBOOT_MAX_SKETCH_BYTES,
  bauds: [115200, OLD_BOOTLOADER_BAUD],
};

/** Every board of the board menu, the default first. */
export const BOARDS: BoardProfile[] = [UNO_BOARD, NANO_BOARD];

/** The board with this id, or `undefined` for an id the lab does not know. */
export function boardById(id: string): BoardProfile | undefined {
  return BOARDS.find((board) => board.id === id);
}

/**
 * Largest sketch a board takes once it is known which speed its bootloader
 * answered at: a board that only answered at 57600 baud carries the old 2 KB
 * bootloader, which leaves less room than `board.maxSketchBytes`.
 */
export function sketchLimit(board: BoardProfile, baud: number): number {
  return baud === OLD_BOOTLOADER_BAUD
    ? Math.min(board.maxSketchBytes, OLD_BOOTLOADER_MAX_SKETCH_BYTES)
    : board.maxSketchBytes;
}
