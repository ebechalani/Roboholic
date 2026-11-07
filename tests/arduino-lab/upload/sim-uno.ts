/**
 * A simulated Arduino UNO for the upload tests (docs/ARDUINO_LAB.md §8): an
 * ATmega328P (avr8js) with the genuine optiboot bootloader in its boot
 * section, and a serial line to the "computer".
 *
 * avr8js runs the chip's instructions but leaves three things out that a
 * flash depends on, so they are added here:
 *
 * - **Self-programming.** avr8js treats `SPM` as a no-op. The instruction
 *   loop intercepts it and does what the chip does, driven by SPMCSR and Z:
 *   fill the temporary page buffer, erase a page, write a page, re-enable
 *   the RWW section. A page write can only turn 1-bits into 0-bits, like
 *   real flash, so a page that was not erased first comes out wrong.
 * - **Reset.** An external reset (DTR going from released to asserted) and a
 *   watchdog timeout both restart the chip in the boot section (the UNO's
 *   BOOTRST fuse) with the cause in MCUSR, after the fuses' 65 ms start-up
 *   delay. A reset builds a fresh CPU around the same flash.
 * - **The receiver's buffer.** The chip holds three received bytes (two in
 *   its buffer, one in the shift register) and drops what comes after;
 *   avr8js holds one and overwrites it. The line to the chip is paced at the
 *   computer's speed, bytes at the wrong speed are lost in both directions.
 *
 * Time is simulated: nothing runs until `run()` / `runUntilAvailable()` is called, and
 * `SimUnoTransport` runs the chip exactly as long as the protocol waits.
 *
 * What this is not: USB. There is no driver, no USB-to-serial chip and no
 * real timing between the computer and the board.
 */
import {
  AVRClock,
  AVRIOPort,
  AVRTimer,
  AVRUSART,
  AVRWatchdog,
  CPU,
  PinState,
  avrInstruction,
  portBConfig,
  timer0Config,
  timer1Config,
  usart0Config,
  watchdogConfig,
} from 'avr8js';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseIntelHex } from '@/lib/arduino-lab/upload/intel-hex';
import type { SerialTransport } from '@/lib/arduino-lab/upload/types';
import { UploadError } from '@/lib/arduino-lab/upload/types';

/** Folder of the fixtures the upload tests share. */
export const FIXTURES = path.resolve(__dirname, '../fixtures');

/** Read a fixture as text. */
export const fixture = (name: string): string => readFileSync(path.join(FIXTURES, name), 'utf8');

/** Clock of the UNO. */
export const F_CPU = 16_000_000;
const CYCLES_PER_MS = F_CPU / 1000;

/** Flash of the ATmega328P, and where its parts begin. */
export const FLASH_BYTES = 0x8000;
const FLASH_WORDS = FLASH_BYTES / 2;
export const PAGE_BYTES = 128;
/** The 512-byte boot section optiboot lives in (BOOTSZ fuses of the UNO). */
export const BOOT_START_BYTE = 0x7e00;
const BOOT_START_WORD = BOOT_START_BYTE / 2;
/** Flash below this address cannot be read while a page of it is being erased or written. */
const NRWW_START_BYTE = 0x7000;
const RAM_BYTES = 2048;

/** The SPM instruction, which avr8js decodes and ignores. */
const OPCODE_SPM = 0x95e8;
/** SPMCSR and its bits. */
const SPMCSR = 0x57;
const SPMEN = 0x01;
const PGERS = 0x02;
const PGWRT = 0x04;
const RWWSRE = 0x10;
const RWWSB = 0x40;
const SPM_OPERATION_BITS = 0x1f;
/** A page erase or page write takes about 4 ms. */
const PAGE_OPERATION_CYCLES = 4 * CYCLES_PER_MS;

/** MCUSR and the flags that say why the chip restarted. */
const MCUSR = 0x54;
const PORF = 0x01;
const EXTRF = 0x02;
const WDRF = 0x08;
/** WDTCSR and the bits that arm the watchdog. */
const WDTCSR = 0x60;
const WDCE = 0x10;
const WDE = 0x08;
/** Start-up delay of the UNO's fuse setting (16K clocks + 65 ms). */
const STARTUP_CYCLES = 65 * CYCLES_PER_MS + 16384;
/** Step of simulated time while the chip is held in its start-up delay. */
const HOLD_STEP_CYCLES = 16;

const UCSRA_RXC = 0x80;
/** Bytes the receiver holds beyond the one in avr8js's data register. */
const RX_EXTRA_BYTES = 2;
/** Bit 5 of port B is pin 13, the built-in LED. */
const LED_BIT = 5;

type ResetCause = 'power-on' | 'external' | 'watchdog';

/** One life of the chip, from a reset to the next. */
interface Chip {
  cpu: CPU;
  usart: AVRUSART;
  portB: AVRIOPort;
  cause: ResetCause;
  /** Cycle count at which the start-up delay ends and the first instruction runs. */
  startsAt: number;
  started: boolean;
  /** The temporary page buffer SPM fills before a page write. */
  pageBuffer: Uint8Array;
  /** A page erase or write is under way. */
  spmBusy: boolean;
  /** Received bytes waiting behind the data register. */
  rxWaiting: number[];
}

/** Cycles one byte takes on the line at a speed (start bit, eight data bits, stop bit). */
const frameCycles = (baud: number): number => Math.round((F_CPU * 10) / baud);

/** Two speeds close enough for a UART to understand the other (optiboot's "115200" is really 117647). */
const sameSpeed = (a: number, b: number): boolean => Math.abs(a - b) / b < 0.05;

/** The simulated board. */
export class SimUno {
  private readonly progMem = new Uint16Array(FLASH_WORDS).fill(0xffff);
  /** The 32 KB of flash, byte by byte: what `SPM` writes and `LPM` reads. */
  readonly flash = new Uint8Array(this.progMem.buffer);

  private chip: Chip;
  private watchdogFired = false;

  /** Speed the computer's end of the line is set to. */
  hostBaud = 115200;
  private dtr = false;
  /** Bytes the computer has sent that are still on their way to the chip. */
  private readonly wire: number[] = [];
  private wireBusy = false;
  /** Bytes the chip has sent that the computer has not read yet. */
  private readonly received: number[] = [];

  /** How often the chip was reset, by cause. */
  readonly resets = { external: 0, watchdog: 0 };
  /** Bytes the chip lost because its receive buffer was full. */
  overruns = 0;
  /** Pages erased and written by the bootloader. */
  pagesErased = 0;
  pagesWritten = 0;
  /** False between a page operation in the RWW section and the bootloader re-enabling it. */
  rwwReadable = true;
  /** Pin 13: its level, and every change with the simulated time it happened at. */
  readonly pin13 = { high: false, changes: [] as { ms: number; high: boolean }[] };

  /**
   * A board fresh from the factory: the bootloader in its boot section, the
   * rest of the flash erased, power just applied.
   */
  constructor(bootloaderHex: string = fixture('optiboot_atmega328.hex')) {
    this.load(bootloaderHex);
    this.chip = this.powerUp('power-on', 0);
  }

  /** Put a HEX image straight into the flash, as an ISP programmer would. */
  load(hex: string): void {
    const image = parseIntelHex(hex);
    this.flash.set(image.data, image.start);
  }

  /** Simulated milliseconds since power-on. */
  get timeMs(): number {
    return this.chip.cpu.cycles / CYCLES_PER_MS;
  }

  /** True while the chip is executing the bootloader. */
  get inBootloader(): boolean {
    return this.chip.cpu.pc >= BOOT_START_WORD;
  }

  // -------------------------------------------------------------------------
  // The computer's end
  // -------------------------------------------------------------------------

  /** Drive DTR. Going from released to asserted resets the board, through the capacitor on its reset line. */
  setDtr(asserted: boolean): void {
    if (asserted && !this.dtr) {
      this.resets.external += 1;
      this.chip = this.powerUp('external', this.chip.cpu.cycles);
    }
    this.dtr = asserted;
  }

  /** Send bytes to the board. They travel at `hostBaud`, one after the other. */
  send(bytes: ArrayLike<number>): void {
    for (let i = 0; i < bytes.length; i++) this.wire.push(bytes[i]);
    this.pumpWire();
  }

  /** How many bytes from the board are waiting to be read. */
  get available(): number {
    return this.received.length;
  }

  /** Take `n` bytes the board sent (all of them when `n` is left out). */
  take(n: number = this.received.length): Uint8Array {
    return Uint8Array.from(this.received.splice(0, n));
  }

  // -------------------------------------------------------------------------
  // Time
  // -------------------------------------------------------------------------

  /** Let the board run for some simulated milliseconds. */
  run(ms: number): void {
    this.advance(this.chip.cpu.cycles + ms * CYCLES_PER_MS, Infinity);
  }

  /** Let the board run until it has sent `n` bytes; false if it still has not after `timeoutMs`. */
  runUntilAvailable(n: number, timeoutMs: number): boolean {
    return this.advance(this.chip.cpu.cycles + timeoutMs * CYCLES_PER_MS, n);
  }

  /**
   * Run the chip up to the cycle count `end`, or until `wanted` bytes are
   * waiting for the computer. Returns whether they are.
   */
  private advance(end: number, wanted: number): boolean {
    const received = this.received;
    while (received.length < wanted) {
      // The chip of this stretch: a reset swaps it, and the outer loop picks up the new one.
      const chip = this.chip;
      const { cpu } = chip;
      if (cpu.cycles >= end) return false;

      if (!chip.started) {
        // Held in the start-up delay: time passes, nothing executes.
        cpu.cycles += HOLD_STEP_CYCLES;
        if (cpu.cycles >= chip.startsAt) this.start(chip);
        cpu.tick();
        continue;
      }
      const { progMem } = cpu;
      while (cpu.cycles < end && received.length < wanted && this.chip === chip) {
        // The program counter is 14 bits wide: running off the end of the flash continues at 0.
        if (cpu.pc >= FLASH_WORDS) cpu.pc %= FLASH_WORDS;
        if (progMem[cpu.pc] === OPCODE_SPM) {
          this.selfProgram(chip);
          cpu.pc += 1;
          cpu.cycles += 1;
        } else {
          avrInstruction(cpu);
        }
        cpu.tick();
        if (this.watchdogFired) {
          this.watchdogFired = false;
          this.resets.watchdog += 1;
          this.chip = this.powerUp('watchdog', cpu.cycles);
        }
      }
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // Reset
  // -------------------------------------------------------------------------

  /**
   * Restart the chip: a new CPU and new peripherals around the same flash,
   * the reset cause in MCUSR, the program counter at the boot section. Time
   * carries on from `cycles`.
   */
  private powerUp(cause: ResetCause, cycles: number): Chip {
    const cpu = new CPU(this.progMem, RAM_BYTES);
    cpu.cycles = cycles;
    cpu.pc = BOOT_START_WORD;
    // avr8js's watchdog calls cpu.reset() when it times out, which would restart at address 0 with the
    // peripherals as they were. Take the call as the signal to do a full reset after this instruction.
    cpu.reset = (): void => {
      this.watchdogFired = true;
    };

    const clock = new AVRClock(cpu, F_CPU);
    new AVRWatchdog(cpu, watchdogConfig, clock);
    new AVRTimer(cpu, timer0Config); // millis() and delay() of the sketch
    new AVRTimer(cpu, timer1Config); // optiboot times its start-up blinks with it
    const usart = new AVRUSART(cpu, usart0Config, F_CPU);
    const portB = new AVRIOPort(cpu, portBConfig);
    cpu.data[MCUSR] = cause === 'external' ? EXTRF : cause === 'watchdog' ? WDRF : PORF;

    const chip: Chip = {
      cpu,
      usart,
      portB,
      cause,
      startsAt: cycles + STARTUP_CYCLES,
      started: false,
      pageBuffer: new Uint8Array(PAGE_BYTES).fill(0xff),
      spmBusy: false,
      rxWaiting: [],
    };

    // Board -> computer: a byte is on the line for one frame, and only readable at the right speed.
    usart.onByteTransmit = (byte) => {
      const baud = usart.baudRate;
      cpu.addClockEvent(() => {
        if (this.chip === chip && sameSpeed(this.hostBaud, baud)) this.received.push(byte);
      }, frameCycles(baud));
    };
    // Computer -> board: reading the data register makes room for the next waiting byte.
    const readDataRegister = cpu.readHooks[usart0Config.UDR];
    cpu.readHooks[usart0Config.UDR] = (addr) => {
      const value = readDataRegister(addr);
      const next = chip.rxWaiting.shift();
      if (next !== undefined) usart.writeByte(next, true);
      return value;
    };
    // RWWSB is a status bit the chip sets; the program cannot write it.
    cpu.readHooks[SPMCSR] = () => (cpu.data[SPMCSR] & ~RWWSB) | (this.rwwReadable ? 0 : RWWSB);

    portB.addListener(() => this.notePin13(chip));

    // A reset clears what was going on: the pins float, the RWW section is readable again,
    // and a byte that was on the line is lost.
    this.chip = chip;
    this.rwwReadable = true;
    this.notePin13(chip);
    this.wireBusy = false;
    this.pumpWire();
    return chip;
  }

  /** The start-up delay is over: the first instruction of the bootloader runs next. */
  private start(chip: Chip): void {
    chip.started = true;
    if (chip.cause === 'watchdog') {
      // After a watchdog reset the watchdog stays on, at its shortest timeout, until the program turns it off.
      chip.cpu.writeData(WDTCSR, WDCE | WDE);
      chip.cpu.writeData(WDTCSR, WDE);
    }
  }

  private notePin13(chip: Chip): void {
    const high = chip.portB.pinState(LED_BIT) === PinState.High;
    if (high === this.pin13.high) return;
    this.pin13.high = high;
    this.pin13.changes.push({ ms: this.timeMs, high });
  }

  // -------------------------------------------------------------------------
  // The serial line into the chip
  // -------------------------------------------------------------------------

  /** Put the next byte from the computer on the line, if the line is free. */
  private pumpWire(): void {
    if (this.wireBusy || this.wire.length === 0) return;
    const chip = this.chip;
    const byte = this.wire.shift() as number;
    this.wireBusy = true;
    chip.cpu.addClockEvent(() => {
      if (this.chip !== chip) return; // the chip was reset while the byte was on its way
      this.wireBusy = false;
      this.arrive(chip, byte);
      this.pumpWire();
    }, frameCycles(this.hostBaud));
  }

  /** A whole byte has reached the chip's receiver. */
  private arrive(chip: Chip, byte: number): void {
    const { cpu, usart } = chip;
    // Receiver off, or the wrong speed: nothing sensible is received.
    if (!usart.rxEnable || !sameSpeed(this.hostBaud, usart.baudRate)) return;
    if (!(cpu.data[usart0Config.UCSRA] & UCSRA_RXC)) usart.writeByte(byte, true);
    else if (chip.rxWaiting.length < RX_EXTRA_BYTES) chip.rxWaiting.push(byte);
    else this.overruns += 1;
  }

  // -------------------------------------------------------------------------
  // Self-programming
  // -------------------------------------------------------------------------

  /**
   * Execute `SPM`: do the operation SPMCSR selects on the page (or buffer
   * word) Z points to. Only code in the boot section may program, the boot
   * section itself is protected (the UNO's lock bits), and nothing new
   * starts while a page operation is under way.
   */
  private selfProgram(chip: Chip): void {
    const { cpu } = chip;
    const operation = cpu.data[SPMCSR] & SPM_OPERATION_BITS;
    const finish = (): void => {
      cpu.data[SPMCSR] &= ~SPM_OPERATION_BITS;
    };
    if (chip.spmBusy) return;
    if (cpu.pc < BOOT_START_WORD) return finish();

    const z = cpu.dataView.getUint16(30, true) % FLASH_BYTES;
    const page = z - (z % PAGE_BYTES);
    const writable = page < BOOT_START_BYTE;
    switch (operation) {
      case SPMEN: {
        // Fill: r1:r0 into the buffer word Z selects.
        const at = (z % PAGE_BYTES) & ~1;
        chip.pageBuffer[at] = cpu.data[0];
        chip.pageBuffer[at + 1] = cpu.data[1];
        return finish();
      }
      case PGERS | SPMEN:
        if (writable) {
          this.flash.fill(0xff, page, page + PAGE_BYTES);
          this.pagesErased += 1;
        }
        return this.pageOperation(chip, page, finish);
      case PGWRT | SPMEN:
        if (writable) {
          // Programming only clears bits: a page that was not erased keeps its zeros.
          for (let i = 0; i < PAGE_BYTES; i++) this.flash[page + i] &= chip.pageBuffer[i];
          this.pagesWritten += 1;
        }
        chip.pageBuffer.fill(0xff);
        return this.pageOperation(chip, page, finish);
      case RWWSRE | SPMEN:
        this.rwwReadable = true;
        chip.pageBuffer.fill(0xff);
        return finish();
      default:
        return finish();
    }
  }

  /**
   * The time a page erase or write takes. In the RWW section the program
   * keeps running and sees SPMEN set until the operation is done (what the
   * bootloader's busy-wait waits for); in the boot section's own half of the
   * flash the CPU stands still meanwhile.
   */
  private pageOperation(chip: Chip, page: number, finish: () => void): void {
    const { cpu } = chip;
    if (page >= NRWW_START_BYTE) {
      cpu.cycles += PAGE_OPERATION_CYCLES;
      finish();
      return;
    }
    this.rwwReadable = false;
    chip.spmBusy = true;
    cpu.addClockEvent(() => {
      chip.spmBusy = false;
      finish();
    }, PAGE_OPERATION_CYCLES);
  }
}

/**
 * A `SerialTransport` whose other end is a `SimUno`, on simulated time:
 * `sleep()` runs the board for that long, and `read()` runs it until the
 * bytes have arrived or the timeout has passed on the board's clock.
 */
export class SimUnoTransport implements SerialTransport {
  /** Every speed the port was set to, the opening speed first. */
  readonly bauds: number[];
  closed = false;

  constructor(
    readonly uno: SimUno,
    baud: number,
  ) {
    uno.hostBaud = baud;
    this.bauds = [baud];
  }

  async write(data: Uint8Array): Promise<void> {
    this.uno.send(data);
  }

  async read(n: number, timeoutMs: number): Promise<Uint8Array> {
    if (!this.uno.runUntilAvailable(n, timeoutMs)) {
      throw new UploadError('timeout', `the simulated board sent ${this.uno.available} of ${n} bytes in ${timeoutMs} ms`);
    }
    return this.uno.take(n);
  }

  async flushInput(): Promise<void> {
    this.uno.take();
  }

  async setSignals(signals: { dtr?: boolean; rts?: boolean }): Promise<void> {
    if (signals.dtr !== undefined) this.uno.setDtr(signals.dtr);
  }

  async sleep(ms: number): Promise<void> {
    this.uno.run(ms);
  }

  async setBaud(baud: number): Promise<void> {
    this.uno.hostBaud = baud;
    this.bauds.push(baud);
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}
