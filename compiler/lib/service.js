/**
 * The two endpoints of section 9, as plain Node handlers.
 *
 *   POST /api/compile   CORS -> token -> rate limit -> body -> toolchain -> one of
 *                       `maxConcurrent` compile slots -> pipeline.js -> JSON
 *   GET  /api/health    what this deployment can compile, without compiling
 *
 * The checks run cheapest first, and nothing the caller sent is read before
 * the token has been checked. api/compile.js, api/health.js and
 * dev-server.mjs only choose the options; everything else is here.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { AuthError, bearerToken, createTokenVerifier } from './auth.js';
import { boardFor, config, serviceDir } from './config.js';
import { BodyTooLarge, applyCors, readBody, sendError, sendJson } from './http.js';
import { compileSketch, createGate } from './pipeline.js';
import { createRateLimiter } from './ratelimit.js';
import { getToolchain, isReady, rootFor, toolchainMode } from './toolchain.js';

/** A short, stable stand-in for a user id in the logs. */
const tag = (uid) => createHash('sha256').update(uid).digest('hex').slice(0, 10);

/** Print one line to the function's log (Vercel keeps stdout). */
const defaultLog = (line) => console.log(`[compiler] ${line}`);

/**
 * The compile endpoint.
 *
 * @param {object} [options]
 * @param {(token: string | null) => Promise<{ uid: string }>} [options.verify]  checks the ID token; Firebase's by default
 * @param {ReturnType<typeof createRateLimiter>} [options.limiter]
 * @param {ReturnType<typeof createGate>} [options.gate]
 * @param {(options: { log: (line: string) => void }) => Promise<import('./toolchain.js').Toolchain>} [options.loadToolchain]
 * @param {typeof config.limits} [options.limits]
 * @param {string[]} [options.allowedOrigins]
 * @param {string} [options.jobsDir]
 * @param {(line: string) => void} [options.log]
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 */
export function createCompileHandler({
  verify = createTokenVerifier({ projectId: config.firebaseProjectId }),
  limits = config.limits,
  limiter = createRateLimiter(limits.rate),
  gate = createGate(limits.maxConcurrent, limits.queueMs),
  loadToolchain = getToolchain,
  allowedOrigins = config.allowedOrigins,
  jobsDir,
  log = defaultLog,
} = {}) {
  return async function compileHandler(req, res) {
    try {
      if (!applyCors(req, res, allowedOrigins, 'POST, OPTIONS')) {
        return sendError(res, 403, 'origin_not_allowed', 'This website may not use the compiler.');
      }
      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        return res.end();
      }
      if (req.method !== 'POST') {
        return sendError(res, 405, 'method_not_allowed', 'Send the sketch with POST.', { Allow: 'POST, OPTIONS' });
      }

      let uid;
      try {
        ({ uid } = await verify(bearerToken(req.headers.authorization)));
      } catch (error) {
        if (error instanceof AuthError) {
          log(`refused token: ${error.reason}`);
          return sendError(res, 401, 'unauthorized', error.message);
        }
        log(`token check failed: ${error instanceof Error ? error.message : error}`);
        return sendError(res, 503, 'compiler_unavailable', 'The sign-in check is not working right now. Wait a moment, then press Upload again.');
      }

      const allowed = limiter.check(uid);
      if (!allowed.ok) {
        const seconds = Math.max(1, Math.ceil(allowed.retryAfterMs / 1000));
        log(`rate limited ${tag(uid)} for ${seconds} s`);
        return sendError(res, 429, 'rate_limited', `That was a lot of compiles in a short time. Wait ${seconds} seconds, then try again.`, {
          'Retry-After': String(seconds),
        });
      }

      let request;
      try {
        request = JSON.parse(await readBody(req, limits.bodyBytes));
      } catch (error) {
        if (error instanceof BodyTooLarge) return sendError(res, 413, 'too_large', 'The sketch is too long for the compiler. Make it shorter.');
        return sendError(res, 400, 'bad_request', 'The request was not understood. Reload the page and try again.');
      }
      if (typeof request !== 'object' || request === null || Array.isArray(request)) {
        return sendError(res, 400, 'bad_request', 'The request was not understood. Reload the page and try again.');
      }
      const { sketch, board: boardId = 'uno' } = request;
      if (typeof sketch !== 'string' || sketch.trim() === '') {
        return sendError(res, 400, 'bad_request', 'The sketch is empty. Write some code first.');
      }
      if (Buffer.byteLength(sketch) > limits.sketchBytes) {
        return sendError(res, 413, 'too_large', 'The sketch is too long for the compiler. Make it shorter.');
      }
      const board = typeof boardId === 'string' ? boardFor(boardId) : null;
      if (!board) return sendError(res, 400, 'bad_request', 'The compiler does not know that board. Choose Arduino UNO.');

      let toolchain;
      try {
        toolchain = await loadToolchain({ log });
      } catch (error) {
        log(`toolchain unavailable: ${error instanceof Error ? error.message : error}`);
        return sendError(res, 503, 'compiler_unavailable', 'The compiler is not ready right now. Wait a moment, then press Upload again.');
      }

      let release;
      try {
        release = await gate.acquire();
      } catch {
        return sendError(res, 503, 'compiler_unavailable', 'The compiler is busy. Wait a moment, then press Upload again.');
      }
      let outcome;
      try {
        outcome = await compileSketch({ sketch, board, toolchain, limits, jobsDir, log });
      } finally {
        release();
      }
      log(`compile ${tag(uid)} ${board.id}: ${outcome.kind} in ${outcome.ms} ms`);

      switch (outcome.kind) {
        case 'ok':
          return sendJson(res, 200, {
            ok: true,
            hex: outcome.hex,
            sizes: outcome.sizes,
            warnings: outcome.warnings,
            core: toolchain.coreVersion,
            libraries: outcome.libraries,
            output: outcome.output,
            ms: outcome.ms,
          });
        case 'errors':
          return sendJson(res, 200, { ok: false, errors: outcome.errors, output: outcome.output, ms: outcome.ms });
        case 'timeout':
          return sendError(res, 504, 'timeout', 'Compiling took too long. Try again; if it keeps happening, make the sketch smaller.');
        default:
          log(`internal error: ${outcome.message}`);
          return sendError(res, 500, 'internal', 'Something went wrong in the compiler. Try again; if it keeps happening, tell your coach.');
      }
    } catch (error) {
      log(`unexpected: ${error instanceof Error ? (error.stack ?? error.message) : error}`);
      if (!res.headersSent) {
        return sendError(res, 500, 'internal', 'Something went wrong in the compiler. Try again; if it keeps happening, tell your coach.');
      }
      res.end();
    }
  };
}

/**
 * What this deployment can compile, read from a manifest without unpacking
 * or compiling anything: the tree's own when it is ready, else (bundle mode)
 * the copy prepare.mjs writes next to the packed bundle. A deployment whose
 * install step did not build a bundle has neither.
 *
 * @returns {{ toolchain: boolean, manifest: object | null }}
 */
export function describeToolchain() {
  const root = rootFor();
  const candidates = [path.join(root, 'manifest.json')];
  if (toolchainMode() === 'bundle') candidates.push(path.join(serviceDir, 'bundle', 'manifest.json'));
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    if (file.startsWith(root) && !isReady(root)) continue;
    try {
      return { toolchain: true, manifest: JSON.parse(readFileSync(file, 'utf8')) };
    } catch {
      // A damaged manifest is the same as none.
    }
  }
  return { toolchain: false, manifest: null };
}

/**
 * The health endpoint.
 *
 * @param {{ describe?: typeof describeToolchain, allowedOrigins?: string[] }} [options]
 */
export function createHealthHandler({ describe = describeToolchain, allowedOrigins = config.allowedOrigins } = {}) {
  return async function healthHandler(req, res) {
    if (!applyCors(req, res, allowedOrigins, 'GET, OPTIONS')) {
      return sendError(res, 403, 'origin_not_allowed', 'This website may not use the compiler.');
    }
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      return res.end();
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendError(res, 405, 'method_not_allowed', 'Use GET.', { Allow: 'GET, OPTIONS' });
    }
    const { toolchain, manifest } = describe();
    const boards = Object.keys(config.boards);
    if (!toolchain) {
      return sendJson(res, 503, {
        ok: false,
        toolchain: false,
        core: config.core.version,
        boards,
        libraries: [],
        error: 'compiler_unavailable',
        message: 'The compiler has not been built for this deployment.',
      });
    }
    return sendJson(res, 200, {
      ok: true,
      toolchain: true,
      core: manifest.core.version,
      boards: boards.filter((id) => manifest.boards[id]),
      libraries: manifest.libraries.map((lib) => ({ name: lib.name, version: lib.version, headers: lib.headers })),
    });
  };
}
