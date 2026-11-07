/**
 * The simulated UNO itself (`sim-uno.ts`): the parts added around avr8js -
 * reset causes, the watchdog, the receiver's small buffer, the serial speed -
 * behave like the board, so that what the flash tests show can be trusted.
 */
import { describe, expect, it, vi } from 'vitest';
import { SimUno, fixture } from './sim-uno';

// Simulating a chip instruction by instruction takes seconds of real time on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

const BLINK_HEX = fixture('blink-serial.hex');
const SYNC = [0x30, 0x20];
const IN_SYNC = [0x14, 0x10];

describe('SimUno', () => {
  it('runs the sketch straight away after power-on: the bootloader only waits after a reset from outside', () => {
    const uno = new SimUno();
    uno.load(BLINK_HEX);
    uno.hostBaud = 9600;
    uno.send(SYNC); // nobody is listening for this
    uno.run(600);

    expect(uno.resets).toEqual({ external: 0, watchdog: 0 });
    expect(uno.inBootloader).toBe(false);
    expect(uno.pin13.changes.map((c) => c.high)).toEqual([true, false, true]);
    expect(String.fromCharCode(...uno.take())).toMatch(/^\d{3}\r\n$/);
  });

  it('answers as a bootloader after a DTR reset, at 115200 baud and at no other speed', () => {
    const uno = new SimUno();
    uno.setDtr(true);
    uno.run(30);
    uno.send(SYNC); // still in the start-up delay: lost, as on the board
    uno.run(570);
    expect(uno.available).toBe(0);
    uno.send(SYNC);
    uno.run(5);
    expect(Array.from(uno.take())).toEqual(IN_SYNC);
    expect(uno.inBootloader).toBe(true);

    const slow = new SimUno();
    slow.hostBaud = 57600;
    slow.setDtr(true);
    slow.run(600);
    slow.send(SYNC);
    slow.run(50);
    expect(slow.available).toBe(0);
  });

  it('only a released-to-asserted edge of DTR resets', () => {
    const uno = new SimUno();
    uno.setDtr(true);
    uno.setDtr(true);
    uno.setDtr(false);
    expect(uno.resets.external).toBe(1);
    uno.setDtr(true);
    expect(uno.resets.external).toBe(2);
  });

  it('leaves the bootloader through the watchdog after a second of silence, and the sketch starts', () => {
    const uno = new SimUno();
    uno.load(BLINK_HEX);
    uno.setDtr(true);
    uno.run(1000);
    expect(uno.inBootloader).toBe(true);
    expect(uno.resets.watchdog).toBe(0);
    // optiboot blinks the LED three times when it starts.
    expect(uno.pin13.changes.filter((c) => c.high)).toHaveLength(3);

    uno.run(700);
    expect(uno.resets.watchdog).toBe(1);
    expect(uno.inBootloader).toBe(false);
  });

  it('holds three received bytes while the program is busy and loses the rest', () => {
    const uno = new SimUno();
    uno.setDtr(true);
    uno.run(100); // optiboot is blinking its LED and not reading
    uno.send([...SYNC, ...SYNC, ...SYNC]);
    uno.run(10);
    expect(uno.overruns).toBe(3);

    // What it kept is "0", " ", "0": one whole request, answered once the blinking is over.
    uno.run(400);
    expect(Array.from(uno.take())).toEqual(IN_SYNC);
  });
});
