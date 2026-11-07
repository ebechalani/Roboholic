/**
 * `uploadSketch`, the compile-then-flash sequence the upload dialog calls,
 * and the board list. The compiler is a stub that returns a ready-made HEX
 * and the board is the scripted bootloader, so these tests are about the
 * sequence: what runs, in which order, and that the port is always released.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  BOARDS,
  CompileServiceError,
  NANO_BOARD,
  UNO_BOARD,
  UploadError,
  boardById,
  describeUploadFailure,
  sketchLimit,
  uploadSketch,
  type CompileResult,
  type SerialPortLike,
  type UploadStatus,
} from '@/lib/arduino-lab/upload';
import { FakeBootloader, toIntelHex } from './fake-bootloader';

const SKETCH = 'void setup() {}\nvoid loop() {}\n';
const IMAGE = Uint8Array.from({ length: 700 }, (_, i) => (i * 11) & 0xff);
const SIZES = { program: 700, programMax: 32256, data: 9, dataMax: 2048 };
const COMPILED: CompileResult = { ok: true, hex: toIntelHex(IMAGE), sizes: SIZES, warnings: ['a warning'] };

/** The port object is only passed along to `openTransport`: a marker is enough. */
const PORT = { marker: 'the chosen port' } as unknown as SerialPortLike;

describe('uploadSketch', () => {
  it('compiles, opens the port at the board speed, flashes, and closes the port', async () => {
    const board = new FakeBootloader();
    const compile = vi.fn(async () => COMPILED);
    const openTransport = vi.fn(async () => board);
    const stages: UploadStatus[] = [];

    const outcome = await uploadSketch({
      code: SKETCH,
      board: UNO_BOARD,
      port: PORT,
      compilerUrl: 'https://compiler.example',
      token: 'id-token',
      onStage: (s) => stages.push(s),
      compile,
      openTransport,
    });

    expect(outcome).toMatchObject({ ok: true, sizes: SIZES, warnings: ['a warning'], flash: { bytes: 700, baud: 115200 } });
    expect(board.flash.subarray(0, 700)).toEqual(IMAGE);
    expect(board.closed).toBe(true);

    expect(compile).toHaveBeenCalledWith(SKETCH, {
      baseUrl: 'https://compiler.example',
      token: 'id-token',
      board: UNO_BOARD,
      signal: undefined,
    });
    expect(openTransport).toHaveBeenCalledWith(PORT, 115200);

    // Compile first, then the flash's phases in order, each at most once as a run.
    const order = stages.map((s) => s.stage).filter((stage, i, all) => stage !== all[i - 1]);
    expect(order).toEqual(['compile', 'connect', 'write', 'verify', 'done']);
    expect(stages[0]).toEqual({ stage: 'compile', done: 0, total: 1 });
    expect(stages.at(-1)).toEqual({ stage: 'done', done: 700, total: 700 });
  });

  it('returns the compiler errors and leaves the board alone', async () => {
    const errors = [{ line: 2, column: 1, message: "expected ';'" }];
    const openTransport = vi.fn();
    const outcome = await uploadSketch({
      code: SKETCH,
      board: UNO_BOARD,
      port: PORT,
      compilerUrl: 'https://compiler.example',
      compile: async () => ({ ok: false, errors, output: 'the compiler said' }),
      openTransport,
    });

    expect(outcome).toEqual({ ok: false, errors, output: 'the compiler said' });
    expect(openTransport).not.toHaveBeenCalled();
  });

  it('passes on a compile service failure without opening the port', async () => {
    const openTransport = vi.fn();
    const failed = uploadSketch({
      code: SKETCH,
      board: UNO_BOARD,
      port: PORT,
      compilerUrl: 'https://compiler.example',
      compile: async () => {
        throw new CompileServiceError('rate-limited', 'Too many.', 'Wait a minute.', 429);
      },
      openTransport,
    });
    await expect(failed).rejects.toMatchObject({ code: 'rate-limited' });
    expect(openTransport).not.toHaveBeenCalled();
  });

  it('closes the port when the flash fails', async () => {
    const board = new FakeBootloader({ answersAt: [] });
    const failed = uploadSketch({
      code: SKETCH,
      board: NANO_BOARD,
      port: PORT,
      compilerUrl: 'https://compiler.example',
      compile: async () => COMPILED,
      openTransport: async () => board,
    });
    await expect(failed).rejects.toMatchObject({ name: 'UploadError', code: 'no-sync' });
    expect(board.closed).toBe(true);
  });

  it('does not touch the board when the upload was cancelled during the compile', async () => {
    const controller = new AbortController();
    const openTransport = vi.fn();
    const failed = uploadSketch({
      code: SKETCH,
      board: UNO_BOARD,
      port: PORT,
      compilerUrl: 'https://compiler.example',
      signal: controller.signal,
      compile: async () => {
        controller.abort(); // the student pressed Cancel just as the answer came in
        return COMPILED;
      },
      openTransport,
    });
    await expect(failed).rejects.toMatchObject({ code: 'aborted' });
    expect(openTransport).not.toHaveBeenCalled();
  });
});

describe('describeUploadFailure', () => {
  it('gives the message and the hint of upload and compile failures', () => {
    expect(describeUploadFailure(new UploadError('no-sync', 'The board did not answer.', 'Check the cable.'))).toEqual({
      message: 'The board did not answer.',
      hint: 'Check the cable.',
    });
    expect(describeUploadFailure(new CompileServiceError('network', 'No compiler.', 'Check the internet.'))).toEqual({
      message: 'No compiler.',
      hint: 'Check the internet.',
    });
  });

  it('has calm words for anything else', () => {
    for (const thrown of [new TypeError('x is not a function'), 'a string', null, undefined]) {
      const { message, hint } = describeUploadFailure(thrown);
      expect(message).toBe('Something unexpected went wrong.');
      expect(hint).toMatch(/Press Upload again/);
    }
  });
});

describe('BOARDS', () => {
  it('lists the UNO and the Nano as docs/ARDUINO_LAB.md §8 specifies', () => {
    expect(BOARDS.map((b) => b.id)).toEqual(['uno', 'nano']);
    expect(UNO_BOARD).toMatchObject({ name: 'Arduino UNO', compileTarget: 'uno', pageSize: 128, maxSketchBytes: 32256 });
    expect(UNO_BOARD.bauds).toEqual([115200]);
    expect(NANO_BOARD).toMatchObject({ name: 'Arduino Nano', compileTarget: 'uno', pageSize: 128, maxSketchBytes: 32256 });
    expect(NANO_BOARD.bauds).toEqual([115200, 57600]);
    for (const board of BOARDS) {
      expect(board.signatures).toEqual([
        [0x1e, 0x95, 0x0f],
        [0x1e, 0x95, 0x14],
        [0x1e, 0x95, 0x16],
      ]);
    }
  });

  it('finds a board by id', () => {
    expect(boardById('nano')).toBe(NANO_BOARD);
    expect(boardById('mega')).toBeUndefined();
  });

  it('knows the smaller room behind the old bootloader', () => {
    expect(sketchLimit(NANO_BOARD, 115200)).toBe(32256);
    expect(sketchLimit(NANO_BOARD, 57600)).toBe(30720);
    expect(sketchLimit(UNO_BOARD, 115200)).toBe(32256);
  });
});
