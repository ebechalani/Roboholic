/**
 * A stand-in for the browser's `SerialPort`, wired to a `SimUno`, so that the
 * real Web Serial transport can be tested: its reader loop, its timeouts,
 * `flushInput`, `setSignals`, and closing and reopening the port to change
 * speed.
 *
 * It behaves like Chrome's port where the transport could get it wrong:
 * - `readable` and `writable` are `null` while the port is closed;
 * - opening asserts DTR (which resets the board), closing releases it;
 * - `close()` rejects while a reader or writer still holds a lock;
 * - after a reader is cancelled, or after a read error the port survives,
 *   `readable` is a fresh stream; once the device is gone it is `null`.
 *
 * The board's clock and the test's fake timers are moved forward together by
 * `driveBoard()`, one millisecond at a time.
 */
import { vi } from 'vitest';
import type { SerialPortLike } from '@/lib/arduino-lab/upload/web-serial';
import type { SimUno } from './sim-uno';

/** One readable stream of the port with the handle that feeds it. */
interface Source {
  stream: ReadableStream<Uint8Array>;
  controller: ReadableStreamDefaultController<Uint8Array>;
}

/** The fake port. */
export class FakeSerialPort implements SerialPortLike {
  /** Speed of every `open()`, in order. */
  readonly opened: number[] = [];
  closes = 0;
  /** Every `setSignals()` call, in order. */
  readonly signals: { dataTerminalReady?: boolean; requestToSend?: boolean }[] = [];
  /** Make `open()` fail the way it does when another program holds the port. */
  heldByAnotherProgram = false;

  private isOpen = false;
  private gone = false;
  private source: Source | null = null;
  private sink: WritableStream<Uint8Array> | null = null;

  constructor(private readonly uno: SimUno) {}

  get readable(): ReadableStream<Uint8Array> | null {
    if (!this.isOpen || this.gone) return null;
    if (!this.source) this.source = this.newSource();
    return this.source.stream;
  }

  get writable(): WritableStream<Uint8Array> | null {
    return this.isOpen && !this.gone ? this.sink : null;
  }

  async open(options: { baudRate: number }): Promise<void> {
    if (this.isOpen) throw new DOMException('The port is already open.', 'InvalidStateError');
    if (this.heldByAnotherProgram || this.gone) throw new DOMException('Failed to open serial port.', 'NetworkError');
    this.isOpen = true;
    this.opened.push(options.baudRate);
    this.uno.hostBaud = options.baudRate;
    this.uno.take(); // a new connection starts with nothing buffered
    this.sink = new WritableStream<Uint8Array>({
      write: (chunk) => {
        if (this.gone) throw new DOMException('The device has been lost.', 'NetworkError');
        this.uno.send(chunk);
      },
    });
    this.uno.setDtr(true);
  }

  async close(): Promise<void> {
    if (!this.isOpen) throw new DOMException('The port is already closed.', 'InvalidStateError');
    if (this.source?.stream.locked || this.sink?.locked) {
      throw new TypeError('Cannot close a port while one of its streams is locked.');
    }
    this.isOpen = false;
    this.closes += 1;
    try {
      this.source?.controller.close();
    } catch {
      // already closed or errored
    }
    this.source = null;
    this.sink = null;
    if (!this.gone) this.uno.setDtr(false);
  }

  async setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void> {
    if (!this.isOpen) throw new DOMException('The port is closed.', 'InvalidStateError');
    if (this.gone) throw new DOMException('The device has been lost.', 'NetworkError');
    this.signals.push({ ...signals });
    if (signals.dataTerminalReady !== undefined) this.uno.setDtr(signals.dataTerminalReady);
  }

  getInfo(): { usbVendorId: number; usbProductId: number } {
    return { usbVendorId: 0x2341, usbProductId: 0x0043 };
  }

  /** Hand what the board has sent to whoever is reading the port. */
  pump(): void {
    const bytes = this.uno.take();
    if (bytes.length === 0 || !this.isOpen || this.gone) return;
    if (!this.source) this.source = this.newSource();
    this.source.controller.enqueue(bytes);
  }

  /** A read error the port survives (line noise): the current stream breaks, the next `readable` is a new one. */
  glitch(): void {
    const source = this.source;
    this.source = null;
    source?.controller.error(new DOMException('Framing error.', 'FramingError'));
  }

  /** Pull the cable: reads and writes fail and the streams are gone for good. */
  unplug(): void {
    const source = this.source;
    this.gone = true;
    this.source = null;
    source?.controller.error(new DOMException('The device has been lost.', 'NetworkError'));
  }

  private newSource(): Source {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
      start: (c) => {
        controller = c;
      },
      cancel: () => {
        // The reader let go: the port hands out a new stream next time.
        if (this.source?.stream === stream) this.source = null;
      },
    });
    return { stream, controller };
  }
}

/** Longest a driven piece of work may take on the board's clock before the test gives up on it. */
const DRIVE_LIMIT_MS = 30_000;

/**
 * Run `work` to its end while time passes: each turn runs the board for one
 * simulated millisecond, hands its output to the port and moves the fake
 * timers (the transport's `sleep()` and read timeouts) on by the same
 * millisecond. Needs `vi.useFakeTimers()`.
 */
export async function driveBoard<T>(uno: SimUno, port: FakeSerialPort, work: Promise<T>): Promise<T> {
  let settled = false;
  const done = (): void => {
    settled = true;
  };
  work.then(done, done);
  for (let ms = 0; !settled; ms++) {
    if (ms >= DRIVE_LIMIT_MS) throw new Error(`still not finished after ${DRIVE_LIMIT_MS} simulated ms`);
    uno.run(1);
    port.pump();
    await vi.advanceTimersByTimeAsync(1);
  }
  return work;
}
