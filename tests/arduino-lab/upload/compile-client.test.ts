/**
 * The compile client against a stubbed `fetch`: what it sends, what it makes
 * of every answer in docs/ARDUINO_LAB.md §9, and what a student is told when
 * the service cannot help.
 */
import { describe, expect, it, vi } from 'vitest';
import { NANO_BOARD } from '@/lib/arduino-lab/upload/boards';
import {
  CompileServiceError,
  compileSketch,
  type CompileServiceErrorCode,
} from '@/lib/arduino-lab/upload/compile-client';

const SKETCH = 'void setup() {}\nvoid loop() {}\n';
const BASE = 'https://compiler.example';

const SUCCESS = {
  ok: true,
  hex: ':00000001FF\n',
  sizes: { program: 444, programMax: 32256, data: 9, dataMax: 2048 },
  warnings: ['sketch.ino:3: unused variable'],
  core: '1.8.8',
  ms: 1234,
};

/** A `fetch` that answers every request with this status and JSON body, and records the requests. */
function answering(status: number, body: unknown) {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(text, { status, headers: { 'Content-Type': 'application/json' } });
  });
}

/** The `CompileServiceError` a compile rejects with; fails the test otherwise. */
async function failure(work: Promise<unknown>): Promise<CompileServiceError> {
  try {
    await work;
  } catch (error) {
    expect(error).toBeInstanceOf(CompileServiceError);
    return error as CompileServiceError;
  }
  throw new Error('expected the compile to fail');
}

describe('compileSketch', () => {
  it('posts the sketch and returns the hex, the sizes and the warnings', async () => {
    const fetchImpl = answering(200, SUCCESS);
    const result = await compileSketch(SKETCH, { baseUrl: `${BASE}/`, token: 'id-token', fetchImpl });

    expect(result).toEqual({
      ok: true,
      hex: ':00000001FF\n',
      sizes: { program: 444, programMax: 32256, data: 9, dataMax: 2048 },
      warnings: ['sketch.ino:3: unused variable'],
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`${BASE}/api/compile`);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer id-token' });
    expect(JSON.parse(String(init?.body))).toEqual({ sketch: SKETCH, board: 'uno' });
  });

  it('sends the compile target of the chosen board, and no Authorization header without a token', async () => {
    const fetchImpl = answering(200, SUCCESS);
    await compileSketch(SKETCH, { baseUrl: BASE, board: NANO_BOARD, fetchImpl });
    const init = fetchImpl.mock.calls[0][1];
    expect(JSON.parse(String(init?.body)).board).toBe('uno');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('returns the compiler errors of a sketch with mistakes', async () => {
    const fetchImpl = answering(200, {
      ok: false,
      errors: [
        { line: 4, column: 3, message: "'ledd' was not declared in this scope" },
        { line: null, column: null, message: 'undefined reference to `blink()`' },
        { line: 'seven', column: -1 },
      ],
      output: "sketch.ino:4:3: error: 'ledd' was not declared in this scope\n",
    });
    const result = await compileSketch(SKETCH, { baseUrl: BASE, token: 't', fetchImpl });

    expect(result).toEqual({
      ok: false,
      errors: [
        { line: 4, column: 3, message: "'ledd' was not declared in this scope" },
        { line: null, column: null, message: 'undefined reference to `blink()`' },
        { line: null, column: null, message: 'The compiler reported an error.' },
      ],
      output: "sketch.ino:4:3: error: 'ledd' was not declared in this scope\n",
    });
  });

  it.each([
    [401, 'unauthorized', /[Ss]ign in/],
    [429, 'rate-limited', /[Ww]ait/],
    [503, 'unavailable', /[Ww]ait/],
    [413, 'too-large', /shorter/],
    [504, 'timeout', /Upload again/],
    [400, 'bad-request', /Upload again/],
    [500, 'internal', /coach/],
  ] as [number, CompileServiceErrorCode, RegExp][])('turns HTTP %i into "%s" with a hint', async (status, code, hint) => {
    const fetchImpl = answering(status, { ok: false, error: 'whatever', message: 'server words' });
    const error = await failure(compileSketch(SKETCH, { baseUrl: BASE, token: 't', fetchImpl }));

    expect(error.code).toBe(code);
    expect(error.status).toBe(status);
    expect(error.hint).toMatch(hint);
    // The student reads the lab's words, not the server's.
    expect(error.message).not.toContain('server words');
    expect(error.message + error.hint).not.toContain('!');
  });

  it('treats an answer that is not JSON by its status', async () => {
    const gateway = await failure(
      compileSketch(SKETCH, { baseUrl: BASE, fetchImpl: answering(502, '<html>Bad Gateway</html>') }),
    );
    expect(gateway.code).toBe('internal');
    expect(gateway.status).toBe(502);

    const page = await failure(compileSketch(SKETCH, { baseUrl: BASE, fetchImpl: answering(200, '<html>hello</html>') }));
    expect(page.code).toBe('internal');
  });

  it('does not trust a success that lacks its hex or its sizes', async () => {
    const noHex = await failure(
      compileSketch(SKETCH, { baseUrl: BASE, fetchImpl: answering(200, { ...SUCCESS, hex: undefined }) }),
    );
    expect(noHex.code).toBe('internal');

    const noSizes = await failure(
      compileSketch(SKETCH, { baseUrl: BASE, fetchImpl: answering(200, { ...SUCCESS, sizes: { program: 'big' } }) }),
    );
    expect(noSizes.code).toBe('internal');

    // Warnings are optional.
    const result = await compileSketch(SKETCH, {
      baseUrl: BASE,
      fetchImpl: answering(200, { ...SUCCESS, warnings: undefined }),
    });
    expect(result).toMatchObject({ ok: true, warnings: [] });
  });

  it('says so when the network is down', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const error = await failure(compileSketch(SKETCH, { baseUrl: BASE, token: 't', fetchImpl }));
    expect(error.code).toBe('network');
    expect(error.status).toBeNull();
    expect(error.hint).toMatch(/internet connection/);
  });

  it('stops when the caller aborts', async () => {
    const controller = new AbortController();
    // Like the real fetch: pending until answered or aborted.
    const fetchImpl = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const compiling = failure(compileSketch(SKETCH, { baseUrl: BASE, token: 't', signal: controller.signal, fetchImpl }));
    controller.abort();
    const error = await compiling;

    expect(error.code).toBe('aborted');
    expect(fetchImpl.mock.calls[0][1]?.signal).toBe(controller.signal);
  });

  it('asks for nothing when no compile service is configured', async () => {
    const fetchImpl = answering(200, SUCCESS);
    const error = await failure(compileSketch(SKETCH, { baseUrl: '', fetchImpl }));
    expect(error.code).toBe('not-configured');
    expect(error.hint).toMatch(/simulator/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
