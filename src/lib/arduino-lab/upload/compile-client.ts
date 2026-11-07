/**
 * The lab's side of the compile service (docs/ARDUINO_LAB.md §9): send a
 * sketch, get back Intel HEX or the compiler's errors.
 *
 * A sketch that does not compile is a normal answer (`ok: false`, with the
 * errors for the editor). Everything that keeps the service from answering
 * at all is thrown as a `CompileServiceError`.
 */
import type { BoardProfile, CompileError, CompileResult, CompileSizes } from './types';

/** Why the compile service gave no answer about the sketch. */
export type CompileServiceErrorCode =
  | 'not-configured' // the lab has no compile service address
  | 'aborted' // the caller's signal fired: the student cancelled
  | 'network' // the request never got an answer
  | 'unauthorized' // 401: not signed in, or the sign-in ran out
  | 'rate-limited' // 429: too many compiles in a short time
  | 'too-large' // 413: the sketch text is too long
  | 'timeout' // 504: compiling took too long
  | 'unavailable' // 503: the compiler is not ready
  | 'bad-request' // 400: the service did not accept the request
  | 'internal'; // 500, or an answer that makes no sense

/** A compile that could not be attempted, with a sentence that tells a student what to do next. */
export class CompileServiceError extends Error {
  constructor(
    readonly code: CompileServiceErrorCode,
    message: string,
    /** What to try: "Wait a minute, then press Upload again." */
    readonly hint: string = '',
    /** HTTP status of the answer, when there was one. */
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = 'CompileServiceError';
  }
}

/** What `compileSketch` needs besides the sketch. */
export interface CompileOptions {
  /** Address of the compile service, without a trailing slash (`COMPILER_URL` in `config.ts`). */
  baseUrl: string;
  /** The signed-in user's Firebase ID token. Without one the service answers 401. */
  token?: string | null;
  /** The board to compile for, or its compile target. Default: the UNO. */
  board?: BoardProfile | BoardProfile['compileTarget'];
  /** Cancels the request. */
  signal?: AbortSignal;
  /** Stand-in for `fetch` (tests). */
  fetchImpl?: typeof fetch;
}

/**
 * Compile a sketch with the compile service.
 *
 * Resolves with the HEX and the sizes, or with `ok: false` and the compiler's
 * errors when the sketch has mistakes. Rejects with a `CompileServiceError`
 * when the service could not be asked or did not give a usable answer.
 */
export async function compileSketch(code: string, options: CompileOptions): Promise<CompileResult> {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  if (baseUrl === '') {
    throw new CompileServiceError(
      'not-configured',
      'Uploading to a real board is not set up yet.',
      'Ask your coach to switch it on. Your sketch still runs in the simulator.',
    );
  }
  const board = typeof options.board === 'object' ? options.board.compileTarget : (options.board ?? 'uno');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  let response: Response;
  let body: unknown;
  try {
    response = await (options.fetchImpl ?? fetch)(`${baseUrl}/api/compile`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ sketch: code, board }),
      signal: options.signal,
    });
    // An answer that is not JSON (a proxy's error page) is judged by its status alone.
    body = await response.json().catch(() => null);
  } catch {
    if (options.signal?.aborted) {
      throw new CompileServiceError('aborted', 'The upload was cancelled.', 'Press Upload when you want to try again.');
    }
    throw new CompileServiceError(
      'network',
      'The compiler could not be reached.',
      'Check your internet connection, then press Upload again.',
    );
  }

  const answer = isRecord(body) ? body : {};
  if (response.ok && answer.ok === true) return readSuccess(answer, response.status);
  if (response.ok && answer.ok === false && Array.isArray(answer.errors)) {
    return {
      ok: false,
      errors: answer.errors.filter(isRecord).map(readError),
      output: typeof answer.output === 'string' ? answer.output : '',
    };
  }
  throw serviceFailure(response.status);
}

/** The body of a successful compile, checked field by field: it came over the network. */
function readSuccess(answer: Record<string, unknown>, status: number): CompileResult {
  const sizes = isRecord(answer.sizes) ? answer.sizes : {};
  const numbers = [sizes.program, sizes.programMax, sizes.data, sizes.dataMax];
  if (typeof answer.hex !== 'string' || answer.hex === '' || !numbers.every(isCount)) {
    throw serviceFailure(status);
  }
  const [program, programMax, data, dataMax] = numbers as number[];
  const result: CompileSizes = { program, programMax, data, dataMax };
  const warnings = Array.isArray(answer.warnings) ? answer.warnings.filter((w): w is string => typeof w === 'string') : [];
  return { ok: true, hex: answer.hex, sizes: result, warnings };
}

/** One compiler error, with a line and column only when they are usable numbers. */
function readError(error: Record<string, unknown>): CompileError {
  return {
    line: isCount(error.line) && error.line >= 1 ? error.line : null,
    column: isCount(error.column) && error.column >= 1 ? error.column : null,
    message: typeof error.message === 'string' ? error.message : 'The compiler reported an error.',
  };
}

/** The failure a student should read for an HTTP status (docs/ARDUINO_LAB.md §9). */
function serviceFailure(status: number): CompileServiceError {
  switch (status) {
    case 401:
    case 403:
      return new CompileServiceError(
        'unauthorized',
        'The compiler needs you to be signed in.',
        'Sign in again, then press Upload.',
        status,
      );
    case 429:
      return new CompileServiceError(
        'rate-limited',
        'That was a lot of uploads in a short time.',
        'Wait a minute, then press Upload again.',
        status,
      );
    case 413:
      return new CompileServiceError(
        'too-large',
        'The sketch is too long for the compiler.',
        'Make the sketch shorter, then press Upload again.',
        status,
      );
    case 504:
      return new CompileServiceError(
        'timeout',
        'Compiling took too long.',
        'Press Upload again. If it keeps happening, try a smaller sketch.',
        status,
      );
    case 503:
      return new CompileServiceError(
        'unavailable',
        'The compiler is not ready right now.',
        'Wait a moment, then press Upload again.',
        status,
      );
    case 400:
      return new CompileServiceError(
        'bad-request',
        'The compiler did not accept the sketch.',
        'Check that the sketch is not empty, then press Upload again.',
        status,
      );
    default:
      return new CompileServiceError(
        'internal',
        'Something went wrong in the compiler.',
        'Press Upload again. If it keeps happening, tell your coach.',
        status,
      );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A whole number that is not negative. */
function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}
