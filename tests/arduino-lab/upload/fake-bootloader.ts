/**
 * A scripted bootloader for the failure paths of the upload tests: a
 * `SerialTransport` that answers STK500v1 commands from a table instead of
 * running a chip, and can be told to misbehave (stay silent, answer only at
 * one speed, report another chip, corrupt what it reads back, die mid-way).
 *
 * It keeps no real time: `sleep()` and a `read()` that times out only add to
 * `elapsedMs`. The real bootloader, with its real timing, is `sim-uno.ts`.
 */
import type { SerialTransport } from '@/lib/arduino-lab/upload/types';
import { UploadError } from '@/lib/arduino-lab/upload/types';

/** How the fake bootloader behaves. */
export interface BootloaderScript {
  /** Speeds a bootloader answers at; at any other speed, and with an empty list, nothing answers. Default `[115200]`. */
  answersAt?: number[];
  /** The chip signature it reports. Default: ATmega328P. */
  signature?: [number, number, number];
  /** Flip a bit of the byte at this flash address every time it is read back. */
  corruptReadAt?: number;
  /** The port dies once this many pages have been programmed (0: it is dead from the start): every later call throws like a pulled cable. */
  dieAfterPages?: number;
  /** The bootloader stops answering after it has run this command (its first byte) this many times. */
  quietAfter?: { command: number; times: number };
  /** No bootloader at all, but a sketch that never stops printing: every read returns bytes of its text. */
  chatter?: boolean;
}

const STK_OK = 0x10;
const STK_INSYNC = 0x14;
const CRC_EOP = 0x20;

/** The scripted board. */
export class FakeBootloader implements SerialTransport {
  /** What has been programmed, on an erased 32 KB flash. */
  readonly flash = new Uint8Array(0x8000).fill(0xff);
  /** Every speed the port was set to, the opening speed first. */
  readonly bauds: number[];
  /** How often the board was reset through DTR. */
  resets = 0;
  /** Bytes the computer has sent, whether anything listened or not. */
  bytesSent = 0;
  /** First byte of every command the bootloader understood, in order. */
  readonly commands: number[] = [];
  pagesProgrammed = 0;
  /** Simulated time spent sleeping and waiting for answers that did not come. */
  elapsedMs = 0;
  closed = false;

  private baud: number;
  private dtr = false;
  private listening = false;
  private dead = false;
  private address = 0;
  private input: number[] = [];
  private output: number[] = [];

  constructor(
    private readonly script: BootloaderScript = {},
    baud = 115200,
  ) {
    this.baud = baud;
    this.bauds = [baud];
    this.dead = script.dieAfterPages === 0;
  }

  async write(data: Uint8Array): Promise<void> {
    this.checkAlive();
    this.bytesSent += data.length;
    if (!this.listening || this.script.chatter || !(this.script.answersAt ?? [115200]).includes(this.baud)) return;
    this.input.push(...data);
    while (this.execute()) {
      // one command per turn until the input holds no whole command
    }
  }

  async read(n: number, timeoutMs: number): Promise<Uint8Array> {
    this.checkAlive();
    if (this.script.chatter) return new Uint8Array(n).fill(0x55);
    if (this.output.length < n) {
      this.elapsedMs += timeoutMs;
      throw new UploadError('timeout', `the fake bootloader sent ${this.output.length} of ${n} bytes`);
    }
    return Uint8Array.from(this.output.splice(0, n));
  }

  async flushInput(): Promise<void> {
    this.checkAlive();
    this.output = [];
  }

  async setSignals(signals: { dtr?: boolean; rts?: boolean }): Promise<void> {
    this.checkAlive();
    if (signals.dtr === undefined) return;
    if (signals.dtr && !this.dtr) {
      this.resets += 1;
      this.listening = true;
      this.address = 0;
      this.input = [];
      this.output = [];
    }
    this.dtr = signals.dtr;
  }

  async sleep(ms: number): Promise<void> {
    this.elapsedMs += ms;
  }

  async setBaud(baud: number): Promise<void> {
    this.checkAlive();
    this.baud = baud;
    this.bauds.push(baud);
  }

  async close(): Promise<void> {
    this.closed = true;
  }

  /** What the browser does when the device is gone: a plain error, not an `UploadError`. */
  private checkAlive(): void {
    if (this.dead) throw new DOMException('The device has been lost.', 'NetworkError');
  }

  /** Run the first command in the input if it is complete. Returns whether one ran. */
  private execute(): boolean {
    const input = this.input;
    if (input.length === 0) return false;
    const reply = (...data: number[]): void => {
      this.output.push(STK_INSYNC, ...data, STK_OK);
    };
    /** Take a command of `length` bytes (terminator included) once all of it is there. */
    const whole = (length: number): number[] | null => {
      if (input.length < length) return null;
      const bytes = input.splice(0, length);
      this.commands.push(bytes[0]);
      const quiet = this.script.quietAfter;
      if (quiet && this.commands.filter((c) => c === quiet.command).length === quiet.times) this.listening = false;
      return bytes;
    };

    switch (input[0]) {
      case 0x75: {
        // read signature
        if (!whole(2)) return false;
        reply(...(this.script.signature ?? [0x1e, 0x95, 0x0f]));
        return true;
      }
      case 0x55: {
        // load address, in words
        const bytes = whole(4);
        if (!bytes) return false;
        this.address = (bytes[1] | (bytes[2] << 8)) * 2;
        reply();
        return true;
      }
      case 0x64: {
        // program page
        if (input.length < 4) return false;
        const length = (input[1] << 8) | input[2];
        const bytes = whole(length + 5);
        if (!bytes) return false;
        this.flash.set(bytes.slice(4, 4 + length), this.address);
        this.pagesProgrammed += 1;
        reply();
        if (this.pagesProgrammed === this.script.dieAfterPages) this.dead = true;
        return true;
      }
      case 0x74: {
        // read page
        const bytes = whole(5);
        if (!bytes) return false;
        const length = (bytes[1] << 8) | bytes[2];
        const page = Array.from(this.flash.subarray(this.address, this.address + length));
        const corrupt = this.script.corruptReadAt;
        if (corrupt !== undefined && corrupt >= this.address && corrupt < this.address + length) {
          page[corrupt - this.address] ^= 0x04;
        }
        reply(...page);
        return true;
      }
      case 0x51: {
        // leave programming mode: the sketch starts
        if (!whole(2)) return false;
        reply();
        this.listening = false;
        return true;
      }
      default: {
        // get sync, enter programming mode, and anything else of two bytes
        if (input.length < 2) return false;
        if (input[1] !== CRC_EOP) {
          input.shift();
          return true;
        }
        whole(2);
        reply();
        return true;
      }
    }
  }
}

/**
 * Write bytes out as Intel HEX, 16 to a record, the way avr-objcopy does
 * (with a linear-base record wherever the address passes a 64 KB boundary).
 */
export function toIntelHex(data: Uint8Array, start = 0): string {
  const record = (address: number, type: number, bytes: number[]): string => {
    const body = [bytes.length, (address >> 8) & 0xff, address & 0xff, type, ...bytes];
    const sum = body.reduce((a, b) => a + b, 0);
    return ':' + [...body, -sum & 0xff].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
  };
  const lines: string[] = [];
  let base = 0;
  for (let offset = 0; offset < data.length; offset += 16) {
    const address = start + offset;
    if (address >> 16 !== base) {
      base = address >> 16;
      lines.push(record(0, 0x04, [(base >> 8) & 0xff, base & 0xff]));
    }
    lines.push(record(address & 0xffff, 0x00, Array.from(data.subarray(offset, offset + 16))));
  }
  lines.push(record(0, 0x01, []));
  return lines.join('\n') + '\n';
}
