/**
 * The Web Serial transport and the board monitor, against a fake port
 * (`fake-serial-port.ts`) whose other end is the simulated UNO. The transport
 * under test is the real one: its reader loop, its timers (vitest's fake
 * timers, moved in step with the board's clock), `flushInput`, `setSignals`
 * and reopening the port to change speed.
 *
 * The fake port copies Chrome's behaviour as documented; a real browser, a
 * real driver and a real cable are not part of this.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UNO_BOARD } from '@/lib/arduino-lab/upload/boards';
import { parseIntelHex } from '@/lib/arduino-lab/upload/intel-hex';
import { openBoardMonitor } from '@/lib/arduino-lab/upload/monitor';
import { flashStk500v1 } from '@/lib/arduino-lab/upload/stk500';
import { UploadError } from '@/lib/arduino-lab/upload/types';
import {
  BOARD_PORT_FILTERS,
  isWebSerialSupported,
  openWebSerialTransport,
  portLabel,
  rememberedPorts,
  requestBoardPort,
  type SerialPortLike,
} from '@/lib/arduino-lab/upload/web-serial';
import { FakeSerialPort, driveBoard } from './fake-serial-port';
import { SimUno, fixture } from './sim-uno';

// Simulating a chip instruction by instruction takes seconds of real time on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

const BLINK_HEX = fixture('blink-serial.hex');
const BLINK = parseIntelHex(BLINK_HEX).data;
const SYNC = Uint8Array.of(0x30, 0x20);

/** The `UploadError` a promise rejects with; fails the test if it resolves or rejects with anything else. */
async function failure(work: Promise<unknown>): Promise<UploadError> {
  try {
    await work;
  } catch (error) {
    expect(error).toBeInstanceOf(UploadError);
    return error as UploadError;
  }
  throw new Error('expected a failure');
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('openWebSerialTransport', () => {
  it('carries a whole flash: reset through DTR, sync, write, verify', async () => {
    const uno = new SimUno();
    const port = new FakeSerialPort(uno);
    const transport = await openWebSerialTransport(port, 115200);

    const result = await driveBoard(uno, port, flashStk500v1({ transport, hex: BLINK_HEX, board: UNO_BOARD }));

    expect(result).toMatchObject({ signature: [0x1e, 0x95, 0x0f], bytes: BLINK.length, baud: 115200 });
    expect(uno.flash.subarray(0, BLINK.length)).toEqual(BLINK);
    expect(port.opened).toEqual([115200]);
    // The reset pulse: both lines released, then both asserted.
    expect(port.signals).toEqual([
      { dataTerminalReady: false, requestToSend: false },
      { dataTerminalReady: true, requestToSend: true },
    ]);
    // Opening the port reset the board once, the pulse once more.
    expect(uno.resets.external).toBe(2);

    await transport.close();
    expect(port.closes).toBe(1);
    expect(port.readable).toBeNull();
  });

  it('setBaud closes the port and opens it again at the new speed, and the sketch can be heard', async () => {
    const uno = new SimUno();
    const port = new FakeSerialPort(uno);
    const transport = await openWebSerialTransport(port, 115200);
    await driveBoard(uno, port, flashStk500v1({ transport, hex: BLINK_HEX, board: UNO_BOARD }));

    await driveBoard(uno, port, transport.setBaud(9600));
    expect(port.opened).toEqual([115200, 9600]);
    expect(port.closes).toBe(1);

    // Reopening resets the board; the bootloader waits a second, then the sketch prints every half second.
    const first = await driveBoard(uno, port, transport.read(5, 4000));
    expect(String.fromCharCode(...first)).toMatch(/^\d{3}\r\n$/);

    await transport.close();
    expect(port.closes).toBe(2);
  });

  it('read() hands out exactly n bytes and keeps the rest for the next read', async () => {
    const uno = new SimUno();
    const port = new FakeSerialPort(uno);
    const transport = await openWebSerialTransport(port, 115200);

    // Three requests, sent once the bootloader is listening: three answers of two bytes each.
    await driveBoard(uno, port, transport.sleep(600));
    for (let i = 0; i < 3; i++) await transport.write(SYNC);
    expect(Array.from(await driveBoard(uno, port, transport.read(1, 500)))).toEqual([0x14]);
    expect(Array.from(await driveBoard(uno, port, transport.read(4, 500)))).toEqual([0x10, 0x14, 0x10, 0x14]);
    expect(Array.from(await driveBoard(uno, port, transport.read(1, 500)))).toEqual([0x10]);
    await transport.close();
  });

  it('read() rejects with a timeout when the bytes do not come, and works again afterwards', async () => {
    const uno = new SimUno();
    const port = new FakeSerialPort(uno);
    const transport = await openWebSerialTransport(port, 115200);

    const before = uno.timeMs;
    const error = await failure(driveBoard(uno, port, transport.read(2, 300)));
    expect(error.code).toBe('timeout');
    expect(error.hint).not.toBe('');
    expect(uno.timeMs - before).toBeGreaterThanOrEqual(300);
    expect(uno.timeMs - before).toBeLessThan(310);

    await driveBoard(uno, port, transport.sleep(300));
    await transport.write(SYNC);
    expect(Array.from(await driveBoard(uno, port, transport.read(2, 500)))).toEqual([0x14, 0x10]);
    await transport.close();
  });

  it('flushInput() throws away what has arrived', async () => {
    const uno = new SimUno();
    const port = new FakeSerialPort(uno);
    const transport = await openWebSerialTransport(port, 115200);

    await driveBoard(uno, port, transport.sleep(600));
    await transport.write(SYNC);
    await driveBoard(uno, port, transport.sleep(50)); // the answer is in by now
    await driveBoard(uno, port, transport.flushInput());
    expect((await failure(driveBoard(uno, port, transport.read(1, 100)))).code).toBe('timeout');
    await transport.close();
  });

  it('carries on after a read error the port survives', async () => {
    const uno = new SimUno();
    const port = new FakeSerialPort(uno);
    const transport = await openWebSerialTransport(port, 115200);

    await driveBoard(uno, port, transport.sleep(600));
    const broken = port.readable;
    port.glitch();
    await driveBoard(uno, port, transport.sleep(5));
    expect(port.readable).not.toBe(broken);

    await transport.write(SYNC);
    expect(Array.from(await driveBoard(uno, port, transport.read(2, 500)))).toEqual([0x14, 0x10]);
    await transport.close();
    expect(port.closes).toBe(1);
  });

  it('reports a pulled cable as port-lost: to a waiting read, to later calls, and to a flash under way', async () => {
    const uno = new SimUno();
    const port = new FakeSerialPort(uno);
    const transport = await openWebSerialTransport(port, 115200);

    setTimeout(() => port.unplug(), 20);
    const error = await failure(driveBoard(uno, port, transport.read(1, 5000)));
    expect(uno.timeMs).toBeLessThan(30); // told at once, not after the read's five seconds
    expect(error.code).toBe('port-lost');
    expect(error.hint).toMatch(/USB cable/);

    expect((await failure(transport.write(SYNC))).code).toBe('port-lost');
    expect((await failure(transport.read(1, 100))).code).toBe('port-lost');
    expect((await failure(transport.setSignals({ dtr: true }))).code).toBe('port-lost');
    await transport.close(); // never rejects, even now

    // And in the middle of writing pages:
    const uno2 = new SimUno();
    const port2 = new FakeSerialPort(uno2);
    const transport2 = await openWebSerialTransport(port2, 115200);
    const flash = flashStk500v1({
      transport: transport2,
      hex: BLINK_HEX,
      board: UNO_BOARD,
      onProgress: (p) => {
        if (p.phase === 'write' && p.done === 512) port2.unplug();
      },
    });
    expect((await failure(driveBoard(uno2, port2, flash))).code).toBe('port-lost');
    expect(uno2.pagesWritten).toBe(4);
  });

  it('says port-busy when the port cannot be opened', async () => {
    const port = new FakeSerialPort(new SimUno());
    port.heldByAnotherProgram = true;
    const held = await failure(openWebSerialTransport(port, 115200));
    expect(held.code).toBe('port-busy');
    expect(held.hint).toMatch(/Arduino IDE/);

    port.heldByAnotherProgram = false;
    const transport = await openWebSerialTransport(port, 115200);
    const twice = await failure(openWebSerialTransport(port, 115200));
    expect(twice.code).toBe('port-busy');
    expect(twice.hint).toMatch(/Serial Monitor/);
    await transport.close();
  });
});

describe('openBoardMonitor', () => {
  it('shows what the sketch prints and releases the port on close', async () => {
    const uno = new SimUno();
    uno.load(BLINK_HEX); // the sketch is already on the board
    const port = new FakeSerialPort(uno);
    let seen = '';
    const monitor = await openBoardMonitor(port, 9600, (text) => {
      seen += text;
    });
    expect(port.opened).toEqual([9600]);

    // Opening reset the board: bootloader first (about 1.5 s), then two lines half a second apart.
    for (let ms = 0; ms < 3000 && seen.split('\n').length < 3; ms++) {
      uno.run(1);
      port.pump();
      await vi.advanceTimersByTimeAsync(1);
    }
    expect(seen).toMatch(/^\d{3}\r\n\d{3,4}\r\n$/);

    await monitor.close();
    expect(port.closes).toBe(1);
    expect(port.readable).toBeNull();
  });

  it('sends what is typed to the board', async () => {
    const uno = new SimUno();
    const port = new FakeSerialPort(uno);
    const got: string[] = [];
    const monitor = await openBoardMonitor(port, 115200, (text) => got.push(text));

    // The bootloader is listening, and its "are you there" happens to be typeable: "0 ".
    await driveBoard(uno, port, new Promise((resolve) => setTimeout(resolve, 600)));
    await monitor.write('0 ');
    await driveBoard(uno, port, new Promise((resolve) => setTimeout(resolve, 20)));
    expect(got.join('')).toBe('\x14\x10');
    await monitor.close();
  });

  it('keeps a character whole when it arrives in two pieces, and tells when the cable is pulled', async () => {
    let feed!: ReadableStreamDefaultController<Uint8Array>;
    let open = false;
    const stream = new ReadableStream<Uint8Array>({ start: (c) => void (feed = c) });
    const port: SerialPortLike = {
      get readable() {
        return open ? stream : null;
      },
      writable: null,
      open: async () => void (open = true),
      close: async () => void (open = false),
      setSignals: async () => undefined,
    };
    const got: string[] = [];
    const lost: UploadError[] = [];
    const monitor = await openBoardMonitor(
      port,
      9600,
      (text) => got.push(text),
      (error) => lost.push(error),
    );

    const bytes = new TextEncoder().encode('20 °C\n'); // the degree sign is two bytes
    feed.enqueue(bytes.subarray(0, 4));
    feed.enqueue(bytes.subarray(4));
    await vi.advanceTimersByTimeAsync(1);
    expect(got.join('')).toBe('20 °C\n');
    expect(got.join('')).not.toContain('�');

    open = false; // the device is gone: the stream breaks and the port has none to offer
    feed.error(new DOMException('The device has been lost.', 'NetworkError'));
    await vi.advanceTimersByTimeAsync(1);
    expect(lost.map((e) => e.code)).toEqual(['port-lost']);
    await monitor.close();
  });
});

describe('choosing a port', () => {
  it('knows there is no Web Serial outside a Chromium browser', async () => {
    expect(isWebSerialSupported()).toBe(false);
    const error = await failure(requestBoardPort());
    expect(error.code).toBe('unsupported');
    expect(error.hint).toMatch(/Chrome/);
    expect(await rememberedPorts()).toEqual([]);
  });

  it('asks the browser for Arduino, CH340, FTDI and CP210x ports, or for every port', async () => {
    const chosen = new FakeSerialPort(new SimUno());
    const requestPort = vi.fn(async (_options?: { filters?: { usbVendorId: number }[] }) => chosen);
    vi.stubGlobal('navigator', { serial: { requestPort, getPorts: async () => [chosen] } });

    expect(isWebSerialSupported()).toBe(true);
    expect(await requestBoardPort()).toBe(chosen);
    const vendors = (requestPort.mock.calls[0][0]?.filters ?? []).map((f) => f.usbVendorId);
    expect(vendors).toEqual(expect.arrayContaining([0x2341, 0x2a03, 0x1a86, 0x0403, 0x10c4]));
    expect(vendors).toEqual(BOARD_PORT_FILTERS.map((f) => f.usbVendorId));

    expect(await requestBoardPort({ showAll: true })).toBe(chosen);
    expect(requestPort.mock.calls[1][0]?.filters).toBeUndefined();

    expect(await rememberedPorts()).toEqual([chosen]);
  });

  it('says no-port when the list is closed without a choice', async () => {
    const requestPort = async (): Promise<never> => {
      throw new DOMException('No port selected by the user.', 'NotFoundError');
    };
    vi.stubGlobal('navigator', { serial: { requestPort, getPorts: async () => [] } });
    const error = await failure(requestBoardPort());
    expect(error.code).toBe('no-port');
    expect(error.hint).toMatch(/pick your board/);
  });

  it('names a port by its USB chip', () => {
    const named = (usbVendorId?: number): string =>
      portLabel({ getInfo: () => ({ usbVendorId }) } as unknown as SerialPortLike);
    expect(named(0x2341)).toBe('Arduino');
    expect(named(0x1a86)).toBe('USB serial (CH340)');
    expect(named(0x0403)).toBe('USB serial (FTDI)');
    expect(named(0x10c4)).toBe('USB serial (CP210x)');
    expect(named(0x1234)).toBe('USB serial port');
    expect(named(undefined)).toBe('USB serial port');
  });
});
