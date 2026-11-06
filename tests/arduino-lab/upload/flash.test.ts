/**
 * Flashing through the real bootloader: `flashStk500v1` talks to a simulated
 * ATmega328P that runs the genuine optiboot (see `sim-uno.ts`), on simulated
 * time. This proves the protocol - reset, sync, signature, page writes,
 * read-back, leaving - against the code that sits in every UNO.
 *
 * It does not prove anything about USB on real hardware: the driver, how the
 * operating system times DTR, or the quirks of a particular USB chip.
 */
import { describe, expect, it, vi } from 'vitest';
import { UNO_BOARD } from '@/lib/arduino-lab/upload/boards';
import { parseIntelHex } from '@/lib/arduino-lab/upload/intel-hex';
import { flashStk500v1 } from '@/lib/arduino-lab/upload/stk500';
import type { FlashProgress } from '@/lib/arduino-lab/upload/types';
import { toIntelHex } from './fake-bootloader';
import { BOOT_START_BYTE, PAGE_BYTES, SimUno, SimUnoTransport, fixture } from './sim-uno';

// Simulating a chip instruction by instruction takes seconds of real time on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

const BLINK_HEX = fixture('blink-serial.hex');
const BLINK = parseIntelHex(BLINK_HEX).data;
const OPTIBOOT = parseIntelHex(fixture('optiboot_atmega328.hex'));

/**
 * A second, different program, assembled by hand: make pin 13 an output and
 * toggle it for ever, followed by a pattern that is never executed, so the
 * image covers three pages (the last one partly).
 *
 *   ldi  r16, 0x20     E200
 *   out  DDRB, r16     B904
 *   out  PINB, r16     B903     writing a 1 to PINB toggles the pin
 *   rjmp .-4           CFFE
 */
const TOGGLER = (() => {
  const image = new Uint8Array(300);
  image.set([0x00, 0xe2, 0x04, 0xb9, 0x03, 0xb9, 0xfe, 0xcf]);
  for (let i = 8; i < image.length; i++) image[i] = (i * 7 + 3) & 0xff;
  return image;
})();

/** Bytes as text, the way a serial monitor shows them. */
const text = (bytes: Uint8Array): string => String.fromCharCode(...bytes);

/** `image` padded with 0xFF to whole pages: what its pages hold after a flash. */
function paged(image: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(image.length / PAGE_BYTES) * PAGE_BYTES).fill(0xff);
  out.set(image);
  return out;
}

describe('flashStk500v1 against the real optiboot', () => {
  it('starts from a factory board: bootloader in place, no sketch', () => {
    const uno = new SimUno();
    expect(uno.flash.subarray(OPTIBOOT.start, OPTIBOOT.start + OPTIBOOT.data.length)).toEqual(OPTIBOOT.data);
    expect(OPTIBOOT.start).toBe(BOOT_START_BYTE);
    expect(uno.flash.subarray(0, BOOT_START_BYTE).every((b) => b === 0xff)).toBe(true);
  });

  it('writes the sketch, verifies it, and the sketch runs', async () => {
    const uno = new SimUno();
    const transport = new SimUnoTransport(uno, UNO_BOARD.bauds[0]);
    const progress: FlashProgress[] = [];

    const result = await flashStk500v1({
      transport,
      hex: BLINK_HEX,
      board: UNO_BOARD,
      onProgress: (p) => progress.push({ ...p }),
    });

    // What the flash reports.
    expect(result.signature).toEqual([0x1e, 0x95, 0x0f]);
    expect(result.bytes).toBe(BLINK.length);
    expect(result.baud).toBe(115200);
    expect(transport.bauds).toEqual([115200]);

    // The flash holds the sketch byte for byte, erased flash after it, and the bootloader is untouched.
    expect(uno.flash.subarray(0, BLINK.length)).toEqual(BLINK);
    expect(uno.flash.subarray(BLINK.length, BOOT_START_BYTE).every((b) => b === 0xff)).toBe(true);
    expect(uno.flash.subarray(OPTIBOOT.start, OPTIBOOT.start + OPTIBOOT.data.length)).toEqual(OPTIBOOT.data);
    const pages = Math.ceil(BLINK.length / PAGE_BYTES);
    expect(uno.pagesErased).toBe(pages);
    expect(uno.pagesWritten).toBe(pages);
    expect(uno.overruns).toBe(0);

    // One reset through DTR started the bootloader.
    expect(uno.resets.external).toBe(1);

    // Progress: connect, then every page written, then every page verified, then done.
    expect(progress[0]).toEqual({ phase: 'connect', done: 0, total: 1 });
    expect(progress.filter((p) => p.phase === 'write').map((p) => p.done)).toEqual([
      0,
      ...Array.from({ length: pages }, (_, i) => Math.min((i + 1) * PAGE_BYTES, BLINK.length)),
    ]);
    expect(progress.filter((p) => p.phase === 'verify')).toHaveLength(pages + 1);
    expect(progress.filter((p) => p.phase === 'verify').at(-1)).toEqual({
      phase: 'verify',
      done: BLINK.length,
      total: BLINK.length,
    });
    expect(progress.at(-1)).toEqual({ phase: 'done', done: BLINK.length, total: BLINK.length });

    // Leaving programming mode makes optiboot reset the chip through the watchdog and jump to the sketch.
    // The sketch: pin 13 HIGH 250 ms, LOW 250 ms, then Serial.println(millis()) at 9600 baud.
    await transport.setBaud(9600);
    await transport.flushInput();
    const blinksBefore = uno.pin13.changes.length;
    uno.run(1700);

    expect(uno.resets.watchdog).toBe(1);
    expect(uno.resets.external).toBe(1);
    expect(uno.inBootloader).toBe(false);
    expect(uno.rwwReadable).toBe(true);

    // (The reset lets the pin float first; the sketch's blinking starts with its first HIGH.)
    const sinceLeaving = uno.pin13.changes.slice(blinksBefore);
    const sketchBlinks = sinceLeaving.slice(sinceLeaving.findIndex((c) => c.high));
    expect(sketchBlinks.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < 6; i++) {
      expect(sketchBlinks[i].high).toBe(!sketchBlinks[i - 1].high);
      const gap = sketchBlinks[i].ms - sketchBlinks[i - 1].ms;
      expect(gap).toBeGreaterThan(245);
      expect(gap).toBeLessThan(256);
    }

    const printed = text(uno.take());
    expect(printed).toMatch(/^(\d+\r\n){3}$/);
    const millis = printed.trim().split('\r\n').map(Number);
    expect(millis).toHaveLength(3);
    // Two delay(250) per loop: every line is half a second after the one before (millis() itself is a millisecond coarse).
    millis.forEach((value, i) => {
      expect(Math.abs(value - 500 * (i + 1))).toBeLessThanOrEqual(3);
    });
  });

  it('flashes a second, different sketch over a running one: its pages are erased first', async () => {
    const uno = new SimUno();
    const transport = new SimUnoTransport(uno, 115200);
    await flashStk500v1({ transport, hex: BLINK_HEX, board: UNO_BOARD });
    // The first sketch runs with a monitor listening at its speed: its text is sitting in the input
    // when the second upload begins, and must not be taken for a bootloader's answer.
    await transport.setBaud(9600);
    uno.run(700);
    expect(uno.available).toBeGreaterThan(0);

    await transport.setBaud(115200);
    const result = await flashStk500v1({ transport, hex: toIntelHex(TOGGLER), board: UNO_BOARD });

    expect(result.bytes).toBe(TOGGLER.length);
    expect(uno.resets.external).toBe(2);
    // The pages of the new sketch hold exactly the new sketch (a page write can only clear bits,
    // so without the erase they would hold a mix of both)...
    const written = paged(TOGGLER);
    expect(uno.flash.subarray(0, written.length)).toEqual(written);
    // ...and, as on a real board, pages the new sketch does not reach keep what was there.
    expect(uno.flash.subarray(written.length, BLINK.length)).toEqual(BLINK.subarray(written.length));
    expect(uno.pagesErased).toBe(Math.ceil(BLINK.length / PAGE_BYTES) + 3);

    // The new program runs: it toggles pin 13 every three clock cycles and never prints.
    await transport.setBaud(9600);
    await transport.flushInput();
    const before = uno.pin13.changes.length;
    uno.run(100);
    expect(uno.inBootloader).toBe(false);
    expect(uno.pin13.changes.length - before).toBeGreaterThan(1000);
    expect(uno.take()).toHaveLength(0);
  });
});
