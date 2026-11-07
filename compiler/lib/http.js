/**
 * The HTTP side, shared by the Vercel functions and dev-server.mjs: CORS, a
 * bounded body reader and JSON answers. Plain Node `req` / `res` only, so the
 * same handler runs under Vercel's Node runtime and under `http.createServer`.
 */

/**
 * Answer CORS for the origins in config.json. A browser on any other origin
 * gets no Access-Control-Allow-Origin and so cannot read the answer; callers
 * without an Origin (curl, tests) are not browsers and are let through to
 * the token check like everyone else.
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {string[]} allowedOrigins
 * @param {string} methods  e.g. 'POST, OPTIONS'
 * @returns {boolean} false when the request came from a browser on an origin that is not allowed
 */
export function applyCors(req, res, allowedOrigins, methods) {
  res.setHeader('Vary', 'Origin');
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  if (!allowedOrigins.includes(origin)) return false;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Max-Age', '600');
  return true;
}

/**
 * Send `body` as JSON with `status`. Never cached, never sniffed.
 *
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {object} body
 * @param {Record<string, string>} [headers]
 */
export function sendJson(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.setHeader('Content-Length', Buffer.byteLength(text));
  res.end(text);
}

/**
 * The `{ ok: false, error, message }` answer of section 9.
 *
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {string} error     machine-readable: bad_request, unauthorized, too_large, ...
 * @param {string} message   for the student
 * @param {Record<string, string>} [headers]
 */
export function sendError(res, status, error, message, headers) {
  sendJson(res, status, { ok: false, error, message }, headers);
}

/** A body longer than the limit. */
export class BodyTooLarge extends Error {}

/**
 * Read the request body, at most `limit` bytes.
 *
 * Under Vercel's Node runtime the body may already have been read into
 * `req.body` by its helpers; it is used then, and its size checked the same way.
 *
 * @param {import('node:http').IncomingMessage & { body?: unknown }} req
 * @param {number} limit
 * @returns {Promise<string>}
 */
export async function readBody(req, limit) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) throw new BodyTooLarge();

  const text = req.readableEnded ? '' : await collect(req, limit);
  if (text === '' && req.body !== undefined && req.body !== null) {
    const given = typeof req.body === 'string' || Buffer.isBuffer(req.body) ? String(req.body) : JSON.stringify(req.body);
    if (Buffer.byteLength(given) > limit) throw new BodyTooLarge();
    return given;
  }
  return text;
}

/**
 * Collect a stream up to `limit` bytes. Past the limit the rest is drained and
 * dropped rather than the stream destroyed: destroying a request closes its
 * socket, and the 413 could not be sent.
 */
function collect(stream, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let over = false;
    stream.on('data', (chunk) => {
      if (over) return;
      size += chunk.length;
      if (size > limit) {
        over = true;
        chunks.length = 0;
        reject(new BodyTooLarge());
        return;
      }
      chunks.push(chunk);
    });
    stream.on('end', () => {
      if (!over) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    stream.on('error', (error) => {
      if (!over) reject(error);
    });
  });
}
