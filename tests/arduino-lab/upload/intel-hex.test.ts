/**
 * Reading Intel HEX: the compiler's real output, address extensions, and
 * every way a file can be damaged on its way to the lab.
 */
import { describe, expect, it } from 'vitest';
import { parseIntelHex } from '@/lib/arduino-lab/upload/intel-hex';
import { UploadError } from '@/lib/arduino-lab/upload/types';
import { toIntelHex } from './fake-bootloader';
import { fixture } from './sim-uno';

const BLINK_HEX = fixture('blink-serial.hex');
const END = ':00000001FF';

/** The `UploadError` a call throws; fails the test if it does not throw one. */
function failure(work: () => unknown): UploadError {
  try {
    work();
  } catch (error) {
    expect(error).toBeInstanceOf(UploadError);
    return error as UploadError;
  }
  throw new Error('expected an UploadError');
}

describe('parseIntelHex', () => {
  it('reads the compiled blink sketch', () => {
    const { data, start } = parseIntelHex(BLINK_HEX);
    expect(start).toBe(0);
    // The last data record is ":06 0866 00 …": six bytes at 0x0866.
    expect(data).toHaveLength(0x866 + 6);
    expect(Array.from(data.subarray(0, 4))).toEqual([0x0c, 0x94, 0x5d, 0x00]); // jmp to the start-up code
    expect(Array.from(data.subarray(-6))).toEqual([0x7b, 0x01, 0x0d, 0x0a, 0x00, 0x00]);

    // Independently: every data record's bytes, in file order, make up the image.
    const bytes: number[] = [];
    for (const line of BLINK_HEX.split(/\r?\n/)) {
      if (line.slice(7, 9) !== '00') continue;
      for (let i = 9; i < line.length - 2; i += 2) bytes.push(parseInt(line.slice(i, i + 2), 16));
    }
    expect(Array.from(data)).toEqual(bytes);
  });

  it('reads the bootloader: starts at its address, skips the start-address record, fills the gap with 0xFF', () => {
    const { data, start } = parseIntelHex(fixture('optiboot_atmega328.hex'));
    expect(start).toBe(0x7e00);
    expect(data).toHaveLength(0x200);
    // Code ends at 0x7FF4; the version word sits at 0x7FFE; nothing in between.
    expect(Array.from(data.subarray(0x1f4, 0x1fe))).toEqual(new Array(10).fill(0xff));
    expect(Array.from(data.subarray(0x1fe))).toEqual([0x04, 0x04]);
  });

  it('round-trips an image through the writer', () => {
    const image = Uint8Array.from({ length: 1000 }, (_, i) => (i * 31 + 7) & 0xff);
    expect(parseIntelHex(toIntelHex(image))).toEqual({ data: image, start: 0 });
  });

  it('follows extended linear addresses (record 04)', () => {
    const image = Uint8Array.from({ length: 40 }, (_, i) => i + 1);
    const hex = toIntelHex(image, 0x1fff0); // crosses the 64 KB boundary
    expect(hex).toContain(':020000040001F9');
    expect(hex).toContain(':020000040002F8');
    expect(parseIntelHex(hex)).toEqual({ data: image, start: 0x1fff0 });
  });

  it('follows extended segment addresses (record 02)', () => {
    const hex = [':020000021000EC', ':0400100001020304E2', END].join('\n');
    expect(parseIntelHex(hex)).toEqual({ data: Uint8Array.of(1, 2, 3, 4), start: 0x10010 });
  });

  it('fills gaps with 0xFF and takes records in any order', () => {
    const hex = [':02002000AABB79', ':020000001122CB', END].join('\n');
    const { data, start } = parseIntelHex(hex);
    expect(start).toBe(0);
    expect(data).toHaveLength(0x22);
    expect(Array.from(data.subarray(0, 2))).toEqual([0x11, 0x22]);
    expect(data.subarray(2, 0x20).every((b) => b === 0xff)).toBe(true);
    expect(Array.from(data.subarray(0x20))).toEqual([0xaa, 0xbb]);
  });

  it('accepts Windows line endings, blank lines, surrounding spaces and lowercase digits', () => {
    const tidy = parseIntelHex(BLINK_HEX);
    const messy = '\r\n' + BLINK_HEX.trim().split(/\r?\n/).join('  \r\n\r\n').toLowerCase() + '\r\n\r\n';
    expect(parseIntelHex(messy)).toEqual(tidy);
  });

  describe('refuses a damaged file with a hint', () => {
    const lines = BLINK_HEX.trim().split(/\r?\n/);
    const flipped = (line: string): string => line.slice(0, 12) + (line[12] === '0' ? '1' : '0') + line.slice(13);

    const cases: [string, string][] = [
      ['a wrong checksum', [lines[0], flipped(lines[1]), ...lines.slice(2)].join('\n')],
      ['a file cut off in the middle of a line', BLINK_HEX.slice(0, 500)],
      ['a file cut off between lines (no end record)', lines.slice(0, 20).join('\n')],
      ['data after the end record', [...lines, lines[0]].join('\n')],
      ['an empty file', ''],
      ['a file with only an end record', END],
      ['something that is not HEX at all', '<html><body>502 Bad Gateway</body></html>'],
      ['a line without its colon', [lines[0].slice(1), END].join('\n')],
      ['letters that are not hex digits', [':02000000GGHH00', END].join('\n')],
      ['an odd number of digits', [lines[0] + '0', END].join('\n')],
      ['an unknown record type', [':00000006FA', END].join('\n')],
      ['an address record of the wrong length', [':0100000410EB', END].join('\n')],
      ['addresses absurdly far apart', [':02000004FFFFFC', ':0100000000FF', ':020000040000FA', ':0100000000FF', END].join('\n')],
    ];

    it.each(cases)('%s', (_name, hex) => {
      const error = failure(() => parseIntelHex(hex));
      expect(error.code).toBe('bad-hex');
      expect(error.message).toMatch(/^The compiled sketch could not be read/);
      expect(error.hint).toMatch(/Press Upload again/);
    });

    it('says which line is wrong', () => {
      const hex = [lines[0], lines[1], flipped(lines[2]), ...lines.slice(3)].join('\n');
      expect(failure(() => parseIntelHex(hex)).message).toContain('line 3 has a wrong checksum');
    });
  });
});
