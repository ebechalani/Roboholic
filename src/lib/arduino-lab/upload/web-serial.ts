/**
 * The browser's side of the USB cable (docs/ARDUINO_LAB.md §8): choosing a
 * port with the Web Serial API and turning it into the `SerialTransport` the
 * bootloader protocol talks through.
 *
 * Web Serial exists in Chromium browsers on a computer (Chrome, Edge, Opera),
 * on pages served over https or from localhost. Nothing here touches
 * `navigator` when the module loads.
 */
import { portLost, timedOut } from './errors';
import type { SerialTransport } from './types';
import { UploadError } from './types';

// ---------------------------------------------------------------------------
// Ports
// ---------------------------------------------------------------------------

/**
 * What the lab uses of a Web Serial port. The browser's `SerialPort` fits it;
 * so does the tests' stand-in, which is why the transport asks for no more.
 */
export interface SerialPortLike {
  /** What the board sends. `null` while the port is closed or once the device is gone. */
  readonly readable: ReadableStream<Uint8Array> | null;
  /** What goes to the board. `null` while the port is closed. */
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number; bufferSize?: number }): Promise<void>;
  close(): Promise<void>;
  setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
}

/** USB vendor ids of the chips that put a serial port on an Arduino-style board. */
const USB_VENDORS: readonly { id: number; name: string }[] = [
  { id: 0x2341, name: 'Arduino' },
  { id: 0x2a03, name: 'Arduino' },
  { id: 0x1a86, name: 'USB serial (CH340)' },
  { id: 0x0403, name: 'USB serial (FTDI)' },
  { id: 0x10c4, name: 'USB serial (CP210x)' },
];

/**
 * The port picker's filter: genuine Arduinos and the CH340, FTDI and CP210x
 * adapters found on clones and Nanos, so the list does not fill up with
 * Bluetooth devices and modems.
 */
export const BOARD_PORT_FILTERS: readonly { usbVendorId: number }[] = USB_VENDORS.map((vendor) => ({
  usbVendorId: vendor.id,
}));

/** Bytes the browser buffers between two reads. A reply is 130 bytes at most; this leaves room for a chatty sketch. */
const PORT_BUFFER_BYTES = 4096;

/** How many read failures in a row, with nothing received in between, count as a dead port. */
const MAX_READ_FAILURES = 20;

/** True when this browser can talk to a board over USB at all. */
export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator && !!navigator.serial;
}

function unsupported(): UploadError {
  return new UploadError(
    'unsupported',
    'This browser cannot talk to a board over USB.',
    'Open the lab in Google Chrome or Microsoft Edge on a computer.',
  );
}

/**
 * Let the student pick their board in the browser's port list. Must be
 * called from a click (the browser refuses otherwise).
 *
 * The list shows boards the lab recognises; pass `showAll` for every serial
 * port of the computer, for a board with an unusual USB chip. Rejects with
 * `UploadError('no-port')` when the list is closed without a choice and with
 * `UploadError('unsupported')` where Web Serial does not exist.
 */
export async function requestBoardPort(options: { showAll?: boolean } = {}): Promise<SerialPort> {
  if (!isWebSerialSupported()) throw unsupported();
  try {
    return await navigator.serial.requestPort(options.showAll ? {} : { filters: [...BOARD_PORT_FILTERS] });
  } catch {
    // The list was closed, or the browser refused because too long passed since the click.
    throw new UploadError(
      'no-port',
      'No board was chosen.',
      'Press Upload again and pick your board from the list. If the list is empty, check the USB cable.',
    );
  }
}

/**
 * The ports the student already allowed on earlier visits that are plugged
 * in right now, so a returning student need not pick again. Empty where Web
 * Serial does not exist.
 */
export async function rememberedPorts(): Promise<SerialPort[]> {
  if (!isWebSerialSupported()) return [];
  try {
    return await navigator.serial.getPorts();
  } catch {
    return [];
  }
}

/** A short name for a port, for the port menu: 'Arduino', 'USB serial (CH340)', or 'USB serial port'. */
export function portLabel(port: SerialPortLike): string {
  const vendor = port.getInfo?.().usbVendorId;
  return USB_VENDORS.find((known) => known.id === vendor)?.name ?? 'USB serial port';
}

// ---------------------------------------------------------------------------
// An open port
// ---------------------------------------------------------------------------

/** What an open port reports to whoever opened it. */
export interface PortLinkEvents {
  /** Bytes arrived from the board. */
  onData(chunk: Uint8Array): void;
  /** The port stopped working for good (the cable was pulled). Reported once. */
  onLost(error: UploadError): void;
}

/**
 * An open port with a reader running on it. Both the bootloader transport
 * and the Serial Monitor are built on this.
 */
export interface PortLink {
  /** Send bytes to the board. */
  write(data: Uint8Array): Promise<void>;
  /** Drive DTR and RTS (true = asserted). */
  setSignals(signals: { dtr?: boolean; rts?: boolean }): Promise<void>;
  /** Stop reading and close the port. Never rejects. */
  close(): Promise<void>;
}

/**
 * Open a port at a speed and start reading from it.
 *
 * Reading follows the Web Serial pattern: a read error that the port
 * survives (a framing error, an overrun) replaces `port.readable` with a
 * fresh stream and reading carries on; when `port.readable` is gone, so is
 * the device. Rejects with `UploadError('port-busy')` when the port cannot be
 * opened.
 */
export async function openPortLink(port: SerialPortLike, baud: number, events: PortLinkEvents): Promise<PortLink> {
  try {
    await port.open({ baudRate: baud, bufferSize: PORT_BUFFER_BYTES });
  } catch (error) {
    throw portBusy(error);
  }

  let closing = false;
  let lost = false;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;

  const reportLost = (): void => {
    if (lost || closing) return;
    lost = true;
    events.onLost(portLost());
  };

  const pump = async (): Promise<void> => {
    let failures = 0;
    while (!closing && failures < MAX_READ_FAILURES) {
      const stream = port.readable;
      if (!stream) break;
      try {
        reader = stream.getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.length > 0) {
            failures = 0;
            events.onData(value);
          }
        }
        // The stream ended although nobody asked it to: count it like an error, so a port that keeps ending is given up.
        if (!closing) failures += 1;
      } catch (error) {
        failures += 1;
        if (errorName(error) === 'NetworkError') break;
      } finally {
        try {
          reader?.releaseLock();
        } catch {
          // Already released.
        }
        reader = null;
      }
    }
    reportLost();
  };
  const pumping = pump();

  const send = async (data: Uint8Array): Promise<void> => {
    if (lost) throw portLost();
    const stream = port.writable;
    if (!stream) throw portLost();
    let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
    try {
      writer = stream.getWriter();
      await writer.write(data);
    } catch {
      reportLost();
      throw portLost();
    } finally {
      try {
        writer?.releaseLock();
      } catch {
        // Already released.
      }
    }
  };
  /** Writes go out one after the other: a stream has one writer at a time. */
  let queue: Promise<void> = Promise.resolve();

  return {
    write(data) {
      const sent = queue.then(() => send(data));
      queue = sent.catch(() => undefined);
      return sent;
    },

    async setSignals(signals) {
      if (lost) throw portLost();
      const wanted: { dataTerminalReady?: boolean; requestToSend?: boolean } = {};
      if (signals.dtr !== undefined) wanted.dataTerminalReady = signals.dtr;
      if (signals.rts !== undefined) wanted.requestToSend = signals.rts;
      try {
        await port.setSignals(wanted);
      } catch {
        reportLost();
        throw portLost();
      }
    },

    async close() {
      closing = true;
      try {
        await reader?.cancel();
      } catch {
        // The stream was already broken.
      }
      await pumping;
      try {
        await port.close();
      } catch {
        // Closed already, or gone with the cable.
      }
    },
  };
}

function portBusy(error: unknown): UploadError {
  if (errorName(error) === 'InvalidStateError') {
    return new UploadError(
      'port-busy',
      'The lab is already using this port.',
      'Close the Serial Monitor of the real board, then press Upload again.',
    );
  }
  return new UploadError(
    'port-busy',
    "The board's USB port could not be opened.",
    'Another program may be using it. Close the Arduino IDE and any other tab that talks to the board, ' +
      'check the USB cable, then press Upload again.',
  );
}

/** The `name` of a browser error ('NetworkError', 'NotFoundError', …), or '' for anything else. */
function errorName(error: unknown): string {
  return typeof error === 'object' && error !== null && 'name' in error ? String((error as { name: unknown }).name) : '';
}

// ---------------------------------------------------------------------------
// The transport
// ---------------------------------------------------------------------------

/** A `read()` that is waiting for its bytes. */
interface PendingRead {
  bytes: number;
  resolve(data: Uint8Array): void;
  reject(error: UploadError): void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Open a port for the bootloader protocol.
 *
 * Bytes from the board are collected as they arrive; `read(n, timeout)`
 * hands out exactly `n` of them, waiting on the wall clock. One read at a
 * time, which is all a request-and-reply protocol needs. `setBaud` closes
 * the port and opens it again at the new speed, which is the only way Web
 * Serial changes speed. When the device disappears every call rejects with
 * `UploadError('port-lost')`.
 */
export async function openWebSerialTransport(port: SerialPortLike, baud: number): Promise<SerialTransport> {
  let received: Uint8Array[] = [];
  let receivedBytes = 0;
  let pending: PendingRead | null = null;
  let lost: UploadError | null = null;

  /** Take the first `n` buffered bytes. */
  const take = (n: number): Uint8Array => {
    const out = new Uint8Array(n);
    let filled = 0;
    while (filled < n) {
      const chunk = received[0];
      const part = Math.min(chunk.length, n - filled);
      out.set(chunk.subarray(0, part), filled);
      filled += part;
      if (part === chunk.length) received.shift();
      else received[0] = chunk.subarray(part);
    }
    receivedBytes -= n;
    return out;
  };

  const settle = (): void => {
    if (!pending) return;
    if (receivedBytes >= pending.bytes) {
      const waiter = pending;
      pending = null;
      clearTimeout(waiter.timer);
      waiter.resolve(take(waiter.bytes));
    } else if (lost) {
      const waiter = pending;
      pending = null;
      clearTimeout(waiter.timer);
      waiter.reject(lost);
    }
  };

  const events: PortLinkEvents = {
    onData(chunk) {
      received.push(chunk);
      receivedBytes += chunk.length;
      settle();
    },
    onLost(error) {
      lost = error;
      settle();
    },
  };

  let link = await openPortLink(port, baud, events);

  const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

  return {
    write(data) {
      return link.write(data);
    },

    read(n, timeoutMs) {
      if (pending) return Promise.reject(new Error('read() called while another read is waiting'));
      if (receivedBytes >= n) return Promise.resolve(take(n));
      if (lost) return Promise.reject(lost);
      return new Promise<Uint8Array>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending = null;
          reject(timedOut());
        }, timeoutMs);
        pending = { bytes: n, resolve, reject, timer };
      });
    },

    async flushInput() {
      // Let what the browser has already read reach us, then drop it all.
      await sleep(0);
      received = [];
      receivedBytes = 0;
    },

    setSignals(signals) {
      return link.setSignals(signals);
    },

    sleep,

    async setBaud(next) {
      await link.close();
      received = [];
      receivedBytes = 0;
      lost = null;
      link = await openPortLink(port, next, events);
    },

    close() {
      return link.close();
    },
  };
}
