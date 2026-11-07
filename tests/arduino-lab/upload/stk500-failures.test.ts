/**
 * What `flashStk500v1` does when things go wrong, against a scripted
 * bootloader (`fake-bootloader.ts`): nothing answers, only the old
 * bootloader's speed answers, the wrong chip answers, the sketch is too big,
 * a page reads back wrong, the board goes quiet, the cable is pulled.
 *
 * The happy path against the real bootloader is in `flash.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { NANO_BOARD, UNO_BOARD } from '@/lib/arduino-lab/upload/boards';
import { flashStk500v1 } from '@/lib/arduino-lab/upload/stk500';
import type { FlashProgress, UploadErrorCode } from '@/lib/arduino-lab/upload/types';
import { UploadError } from '@/lib/arduino-lab/upload/types';
import { FakeBootloader, toIntelHex, type BootloaderScript } from './fake-bootloader';

const STK_ENTER_PROGMODE = 0x50;
const STK_LEAVE_PROGMODE = 0x51;
const STK_PROG_PAGE = 0x64;
const STK_READ_PAGE = 0x74;

/** A sketch-shaped image of `length` bytes with no two neighbouring pages alike. */
const image = (length: number): Uint8Array => Uint8Array.from({ length }, (_, i) => (i * 13 + (i >> 7)) & 0xff);

const SMALL = image(1000);
const SMALL_HEX = toIntelHex(SMALL);

/** The `UploadError` a flash rejects with; fails the test if it resolves or rejects with anything else. */
async function failure(work: Promise<unknown>): Promise<UploadError> {
  try {
    await work;
  } catch (error) {
    expect(error).toBeInstanceOf(UploadError);
    return error as UploadError;
  }
  throw new Error('expected the flash to fail');
}

/** A hint a student can act on: a real sentence, and calm. */
function expectHelpful(error: UploadError): void {
  expect(error.message.length).toBeGreaterThan(10);
  expect(error.hint.length).toBeGreaterThan(20);
  expect(error.hint).toMatch(/[.]$/);
  expect(error.message + error.hint).not.toContain('!');
}

describe('flashStk500v1 with a scripted bootloader', () => {
  it('flashes and verifies when everything answers (the script itself is sound)', async () => {
    const board = new FakeBootloader();
    const result = await flashStk500v1({ transport: board, hex: SMALL_HEX, board: UNO_BOARD });

    expect(result).toMatchObject({ signature: [0x1e, 0x95, 0x0f], bytes: 1000, baud: 115200 });
    expect(board.flash.subarray(0, 1000)).toEqual(SMALL);
    expect(board.flash.subarray(1000).every((b) => b === 0xff)).toBe(true);
    expect(board.resets).toBe(1);
    expect(board.pagesProgrammed).toBe(8);
    // Reading back comes only after the last page is written, and leaving comes last.
    const firstRead = board.commands.indexOf(STK_READ_PAGE);
    expect(board.commands.lastIndexOf(STK_PROG_PAGE)).toBeLessThan(firstRead);
    expect(board.commands.filter((c) => c === STK_READ_PAGE)).toHaveLength(8);
    expect(board.commands.at(-1)).toBe(STK_LEAVE_PROGMODE);
  });

  it('pads the last page with 0xFF and sends whole pages only', async () => {
    const board = new FakeBootloader();
    board.flash.fill(0x00); // whatever was there before
    await flashStk500v1({ transport: board, hex: toIntelHex(image(130)), board: UNO_BOARD });
    expect(board.pagesProgrammed).toBe(2);
    expect(board.flash.subarray(0, 130)).toEqual(image(130));
    expect(board.flash.subarray(130, 256).every((b) => b === 0xff)).toBe(true);
    expect(board.flash.subarray(256).every((b) => b === 0x00)).toBe(true);
  });

  it('places an image that does not start on a page boundary', async () => {
    const board = new FakeBootloader();
    const part = image(100);
    await flashStk500v1({ transport: board, hex: toIntelHex(part, 0x90), board: UNO_BOARD });
    expect(board.flash.subarray(0x90, 0x90 + 100)).toEqual(part);
    expect(board.flash.subarray(0x80, 0x90).every((b) => b === 0xff)).toBe(true);
    expect(board.pagesProgrammed).toBe(1);
  });

  describe('no-sync', () => {
    it('gives up after trying every speed of the board when nothing answers', async () => {
      const board = new FakeBootloader({ answersAt: [] });
      const error = await failure(flashStk500v1({ transport: board, hex: SMALL_HEX, board: NANO_BOARD }));

      expect(error.code).toBe('no-sync');
      expectHelpful(error);
      expect(error.hint).toMatch(/USB cable/);
      expect(board.bauds).toEqual([115200, 57600]);
      expect(board.resets).toBe(2); // the board is reset again before each speed
      expect(board.pagesProgrammed).toBe(0);
      // Each speed: 250 ms released + 50 ms settling + a 2 s window of unanswered requests.
      expect(board.elapsedMs).toBe(2 * (250 + 50 + 2000));
    });

    it('tries only the one speed of an UNO', async () => {
      const board = new FakeBootloader({ answersAt: [] });
      const error = await failure(flashStk500v1({ transport: board, hex: SMALL_HEX, board: UNO_BOARD }));
      expect(error.code).toBe('no-sync');
      expect(board.bauds).toEqual([115200]);
    });

    it('is not fooled by a sketch that keeps printing and never resets', async () => {
      const board = new FakeBootloader({ chatter: true });
      const error = await failure(flashStk500v1({ transport: board, hex: SMALL_HEX, board: NANO_BOARD }));
      expect(error.code).toBe('no-sync');
      expect(board.pagesProgrammed).toBe(0);
    });
  });

  describe('falling back to the old bootloader speed', () => {
    it('flashes at the second speed when the first is silent', async () => {
      const board = new FakeBootloader({ answersAt: [57600] });
      const result = await flashStk500v1({ transport: board, hex: SMALL_HEX, board: NANO_BOARD });

      expect(result.baud).toBe(57600);
      expect(board.bauds).toEqual([115200, 57600]);
      expect(board.resets).toBe(2);
      expect(board.flash.subarray(0, 1000)).toEqual(SMALL);
    });

    it('applies the smaller limit of the old bootloader, before anything is written', async () => {
      // Fits beside optiboot (32256) but not beside the old 2 KB bootloader (30720).
      const hex = toIntelHex(image(31000));
      const old = new FakeBootloader({ answersAt: [57600] });
      const error = await failure(flashStk500v1({ transport: old, hex, board: NANO_BOARD }));

      expect(error.code).toBe('too-big');
      expectHelpful(error);
      expect(error.message).toContain('31000');
      expect(error.message).toContain('30720');
      expect(old.pagesProgrammed).toBe(0);
      expect(old.commands).not.toContain(STK_ENTER_PROGMODE);
      expect(old.commands).not.toContain(STK_PROG_PAGE);
      expect(old.flash.every((b) => b === 0xff)).toBe(true);

      // The same sketch goes onto a Nano that answers at the first speed.
      const optiboot = new FakeBootloader({ answersAt: [115200] });
      const result = await flashStk500v1({ transport: optiboot, hex, board: NANO_BOARD });
      expect(result.baud).toBe(115200);
      expect(optiboot.flash.subarray(0, 31000)).toEqual(image(31000));
    });

    it('takes a sketch of exactly 30720 bytes at the old speed', async () => {
      const board = new FakeBootloader({ answersAt: [57600] });
      const result = await flashStk500v1({ transport: board, hex: toIntelHex(image(30720)), board: NANO_BOARD });
      expect(result.bytes).toBe(30720);
      expect(board.pagesProgrammed).toBe(240);
    });
  });

  describe('wrong-board', () => {
    it('refuses a chip with another signature and writes nothing', async () => {
      const board = new FakeBootloader({ signature: [0x1e, 0x94, 0x06] }); // an ATmega168
      const error = await failure(flashStk500v1({ transport: board, hex: SMALL_HEX, board: UNO_BOARD }));

      expect(error.code).toBe('wrong-board');
      expectHelpful(error);
      expect(error.message).toContain('Arduino UNO');
      expect(error.message).toContain('1E 94 06');
      expect(board.pagesProgrammed).toBe(0);
      expect(board.commands).not.toContain(STK_ENTER_PROGMODE);
      // The board is let go, so the sketch it already had starts again at once.
      expect(board.commands.at(-1)).toBe(STK_LEAVE_PROGMODE);
    });

    it.each([
      ['ATmega328', [0x1e, 0x95, 0x14]],
      ['ATmega328PB', [0x1e, 0x95, 0x16]],
    ] as [string, [number, number, number]][])('accepts the %s found on clones', async (_name, signature) => {
      const board = new FakeBootloader({ signature });
      const result = await flashStk500v1({ transport: board, hex: SMALL_HEX, board: UNO_BOARD });
      expect(result.signature).toEqual(signature);
      expect(board.flash.subarray(0, 1000)).toEqual(SMALL);
    });
  });

  describe('too-big', () => {
    it('refuses a sketch larger than the board before the port is touched', async () => {
      const board = new FakeBootloader();
      const error = await failure(
        flashStk500v1({ transport: board, hex: toIntelHex(image(32257)), board: UNO_BOARD }),
      );

      expect(error.code).toBe('too-big');
      expectHelpful(error);
      expect(error.message).toContain('32257');
      expect(error.message).toContain('32256');
      expect(board.bytesSent).toBe(0);
      expect(board.resets).toBe(0);
      expect(board.elapsedMs).toBe(0);
    });

    it('takes a sketch that fills the board exactly', async () => {
      const board = new FakeBootloader();
      const result = await flashStk500v1({ transport: board, hex: toIntelHex(image(32256)), board: UNO_BOARD });
      expect(result.bytes).toBe(32256);
      expect(board.flash.subarray(0, 32256)).toEqual(image(32256));
    });
  });

  it('bad-hex: refuses text that is not a compiled sketch before the port is touched', async () => {
    const board = new FakeBootloader();
    const error = await failure(flashStk500v1({ transport: board, hex: 'not a hex file', board: UNO_BOARD }));
    expect(error.code).toBe('bad-hex');
    expectHelpful(error);
    expect(board.bytesSent).toBe(0);
    expect(board.resets).toBe(0);
  });

  it('verify-failed: notices one wrong bit in what is read back', async () => {
    const board = new FakeBootloader({ corruptReadAt: 777 });
    const progress: FlashProgress[] = [];
    const error = await failure(
      flashStk500v1({ transport: board, hex: SMALL_HEX, board: UNO_BOARD, onProgress: (p) => progress.push(p) }),
    );

    expect(error.code).toBe('verify-failed');
    expectHelpful(error);
    expect(board.pagesProgrammed).toBe(8); // everything was written; the check caught it
    // Pages before the damaged one verified; the flash never reported being done.
    expect(progress.filter((p) => p.phase === 'verify').at(-1)?.done).toBe(768);
    expect(progress.some((p) => p.phase === 'done')).toBe(false);
  });

  it('port-lost: the cable is pulled while pages are being written', async () => {
    const board = new FakeBootloader({ dieAfterPages: 3 });
    const error = await failure(flashStk500v1({ transport: board, hex: SMALL_HEX, board: UNO_BOARD }));

    expect(error.code).toBe('port-lost');
    expectHelpful(error);
    expect(error.hint).toMatch(/USB cable/);
    expect(board.pagesProgrammed).toBe(3);
  });

  it('port-lost: the port fails on the very first call', async () => {
    const board = new FakeBootloader({ dieAfterPages: 0 });
    const error = await failure(flashStk500v1({ transport: board, hex: SMALL_HEX, board: UNO_BOARD }));
    expect(error.code).toBe('port-lost');
  });

  it('write-failed: the board goes quiet while pages are being written', async () => {
    const board = new FakeBootloader({ quietAfter: { command: STK_PROG_PAGE, times: 4 } });
    const error = await failure(flashStk500v1({ transport: board, hex: SMALL_HEX, board: UNO_BOARD }));

    expect(error.code).toBe('write-failed');
    expectHelpful(error);
    expect(board.pagesProgrammed).toBe(4);
  });

  it('timeout: the board goes quiet while pages are being read back', async () => {
    const board = new FakeBootloader({ quietAfter: { command: STK_READ_PAGE, times: 2 } });
    const error = await failure(flashStk500v1({ transport: board, hex: SMALL_HEX, board: UNO_BOARD }));

    expect(error.code).toBe('timeout');
    expectHelpful(error);
    expect(board.pagesProgrammed).toBe(8);
  });

  it('still succeeds when only the goodbye goes unanswered: the sketch is written and verified', async () => {
    const board = new FakeBootloader({ quietAfter: { command: STK_READ_PAGE, times: 8 } });
    const result = await flashStk500v1({ transport: board, hex: SMALL_HEX, board: UNO_BOARD });
    expect(result.bytes).toBe(1000);
    expect(board.flash.subarray(0, 1000)).toEqual(SMALL);
  });

  it('every failure carries a different, actionable hint', async () => {
    const scripts: [UploadErrorCode, BootloaderScript, string][] = [
      ['no-sync', { answersAt: [] }, SMALL_HEX],
      ['wrong-board', { signature: [0x1e, 0x98, 0x01] }, SMALL_HEX],
      ['too-big', {}, toIntelHex(image(40000))],
      ['verify-failed', { corruptReadAt: 0 }, SMALL_HEX],
      ['port-lost', { dieAfterPages: 1 }, SMALL_HEX],
      ['write-failed', { quietAfter: { command: STK_PROG_PAGE, times: 1 } }, SMALL_HEX],
      ['timeout', { quietAfter: { command: STK_READ_PAGE, times: 1 } }, SMALL_HEX],
      ['bad-hex', {}, ':00'],
    ];
    const hints = new Set<string>();
    for (const [code, script, hex] of scripts) {
      const error = await failure(flashStk500v1({ transport: new FakeBootloader(script), hex, board: UNO_BOARD }));
      expect(error.code).toBe(code);
      expectHelpful(error);
      hints.add(error.hint);
    }
    expect(hints.size).toBe(scripts.length);
  });
});
