/**
 * Sending a sketch to a real board (docs/ARDUINO_LAB.md §8): compile it with
 * the compile service, then write it into the board over USB. This module is
 * what the lab's upload dialog imports.
 */
import { CompileServiceError, compileSketch } from './compile-client';
import { flashStk500v1 } from './stk500';
import type { BoardProfile, CompileError, CompileSizes, FlashProgress, FlashResult, SerialTransport } from './types';
import { UploadError } from './types';
import { openWebSerialTransport, type SerialPortLike } from './web-serial';

export * from './types';
export { BOARDS, NANO_BOARD, UNO_BOARD, boardById, sketchLimit } from './boards';
export { CompileServiceError, compileSketch } from './compile-client';
export type { CompileOptions, CompileServiceErrorCode } from './compile-client';
export { parseIntelHex } from './intel-hex';
export type { HexImage } from './intel-hex';
export { openBoardMonitor } from './monitor';
export type { BoardMonitor } from './monitor';
export { flashStk500v1 } from './stk500';
export type { FlashOptions } from './stk500';
export {
  BOARD_PORT_FILTERS,
  isWebSerialSupported,
  openWebSerialTransport,
  portLabel,
  rememberedPorts,
  requestBoardPort,
} from './web-serial';
export type { SerialPortLike } from './web-serial';

/** Where an upload is: compiling, or one of the phases of the flash. */
export type UploadStage = 'compile' | FlashProgress['phase'];

/** Progress of an upload, for the dialog. */
export interface UploadStatus {
  stage: UploadStage;
  /** How far this stage is. Compiling has no steps: 0 of 1 while it runs. */
  done: number;
  total: number;
}

/** What `uploadSketch` needs. */
export interface UploadSketchOptions {
  /** The sketch as the student wrote it. */
  code: string;
  board: BoardProfile;
  /**
   * The board's port, already chosen and closed. Ask for it with
   * `requestBoardPort()` straight from the Upload click, before compiling:
   * the browser only shows its port list right after a click.
   */
  port: SerialPortLike;
  /** Address of the compile service (`COMPILER_URL` in `config.ts`). */
  compilerUrl: string;
  /** The signed-in user's Firebase ID token. */
  token?: string | null;
  /** Called as the upload moves on. */
  onStage?(status: UploadStatus): void;
  /** Cancels the compile. Once the board is being written the upload runs to its end. */
  signal?: AbortSignal;
  /** Stand-in for `compileSketch` (tests). */
  compile?: typeof compileSketch;
  /** Stand-in for `openWebSerialTransport` (tests). */
  openTransport?: (port: SerialPortLike, baud: number) => Promise<SerialTransport>;
}

/** How an upload ended when nothing broke. */
export type UploadOutcome =
  /** The sketch is on the board and running. */
  | { ok: true; sizes: CompileSizes; warnings: string[]; flash: FlashResult }
  /** The sketch has mistakes: nothing was sent. `output` is the compiler's text for the console. */
  | { ok: false; errors: CompileError[]; output: string };

/**
 * Compile a sketch and write it into the board.
 *
 * Resolves with `ok: false` and the compiler's errors when the sketch does
 * not compile (the board is not touched). Rejects with a
 * `CompileServiceError` when the compile service could not answer and with
 * an `UploadError` when the board could not be written; both carry a `hint`
 * for the student. The port is closed again whatever happens.
 */
export async function uploadSketch(options: UploadSketchOptions): Promise<UploadOutcome> {
  const { board, onStage, signal } = options;

  onStage?.({ stage: 'compile', done: 0, total: 1 });
  const compiled = await (options.compile ?? compileSketch)(options.code, {
    baseUrl: options.compilerUrl,
    token: options.token,
    board,
    signal,
  });
  if (!compiled.ok) return { ok: false, errors: compiled.errors, output: compiled.output };
  if (signal?.aborted) {
    throw new CompileServiceError('aborted', 'The upload was cancelled.', 'Press Upload when you want to try again.');
  }
  onStage?.({ stage: 'compile', done: 1, total: 1 });

  const transport = await (options.openTransport ?? openWebSerialTransport)(options.port, board.bauds[0]);
  try {
    const flash = await flashStk500v1({
      transport,
      hex: compiled.hex,
      board,
      onProgress: (progress) => onStage?.({ stage: progress.phase, done: progress.done, total: progress.total }),
    });
    return { ok: true, sizes: compiled.sizes, warnings: compiled.warnings, flash };
  } finally {
    await transport.close().catch(() => undefined);
  }
}

/**
 * The two sentences to show for anything `uploadSketch` (or one of its
 * parts) threw: what went wrong, and what to try. Never throws.
 */
export function describeUploadFailure(error: unknown): { message: string; hint: string } {
  if (error instanceof UploadError || error instanceof CompileServiceError) {
    return { message: error.message, hint: error.hint };
  }
  return {
    message: 'Something unexpected went wrong.',
    hint: 'Press Upload again. If it keeps happening, tell your coach.',
  };
}
