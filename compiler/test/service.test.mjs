// The endpoints over real HTTP (lib/service.js): CORS, tokens, limits, the answers of section 9.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { createTokenVerifier } from '../lib/auth.js';
import { config } from '../lib/config.js';
import { createRateLimiter } from '../lib/ratelimit.js';
import { createCompileHandler, createHealthHandler } from '../lib/service.js';
import { corpus, hexRecords, toolchainOrReason } from './helpers.mjs';

const PROJECT = config.firebaseProjectId;
const ORIGIN = 'https://roboholic.vercel.app';
const quiet = () => {};

let key;
let keys;
let toolchain;
let reason;

before(async () => {
  key = await generateKeyPair('RS256');
  keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(key.publicKey)), kid: 'k1', alg: 'RS256' }] });
  ({ toolchain, reason } = await toolchainOrReason());
});

const idToken = (sub = 'student-1') => {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, sub, iat: now - 10, exp: now + 3600 })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .sign(key.privateKey);
};

/** Serve `handler` on a free port for the length of a describe block. */
function serve(makeHandler) {
  const server = { url: '' };
  let listening;
  before(async () => {
    listening = http.createServer(makeHandler());
    await new Promise((resolve) => listening.listen(0, '127.0.0.1', resolve));
    server.url = `http://127.0.0.1:${listening.address().port}`;
  });
  after(() => new Promise((resolve) => listening.close(resolve)));
  return server;
}

const post = async (url, { body, token, origin, headers = {} } = {}) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(origin ? { Origin: origin } : {}),
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { response, json: await response.json().catch(() => null) };
};

describe('POST /api/compile', () => {
  const server = serve(() =>
    createCompileHandler({
      verify: createTokenVerifier({ projectId: PROJECT, keys }),
      limiter: createRateLimiter([{ windowMs: 60_000, max: 3 }]),
      loadToolchain: async () => {
        if (!toolchain) throw new Error(reason);
        return toolchain;
      },
      log: quiet,
    }),
  );
  const url = () => `${server.url}/api/compile`;

  test('a preflight from the platform is answered with CORS headers', async () => {
    const response = await fetch(url(), {
      method: 'OPTIONS',
      headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), ORIGIN);
    assert.match(response.headers.get('access-control-allow-headers'), /Authorization/);
    assert.match(response.headers.get('access-control-allow-methods'), /POST/);
  });

  test('every origin in config.json is allowed, and only those', async () => {
    assert.deepEqual(config.allowedOrigins, ['https://roboholic.vercel.app', 'http://localhost:3000']);
    for (const origin of config.allowedOrigins) {
      const response = await fetch(url(), { method: 'OPTIONS', headers: { Origin: origin } });
      assert.equal(response.headers.get('access-control-allow-origin'), origin);
    }
    const { response, json } = await post(url(), { origin: 'https://evil.example', body: { sketch: 'x' }, token: await idToken() });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
    assert.equal(json.error, 'origin_not_allowed');
  });

  test('without a token, or with a bad one: 401 unauthorized', async () => {
    let { response, json } = await post(url(), { origin: ORIGIN, body: { sketch: 'void setup(){} void loop(){}' } });
    assert.equal(response.status, 401);
    assert.equal(json.ok, false);
    assert.equal(json.error, 'unauthorized');
    assert.match(json.message, /signed in/);
    assert.equal(response.headers.get('access-control-allow-origin'), ORIGIN, 'a browser must be able to read the 401');
    ({ response, json } = await post(url(), { token: 'aaa.bbb.ccc', body: { sketch: 'x' } }));
    assert.equal(response.status, 401);
    assert.equal(json.error, 'unauthorized');
  });

  test('other methods: 405', async () => {
    const response = await fetch(url());
    assert.equal(response.status, 405);
    assert.equal((await response.json()).error, 'method_not_allowed');
  });

  test('bad requests: 400 bad_request', async () => {
    const bodies = ['not json', '[1,2]', JSON.stringify({ sketch: '   ' }), JSON.stringify({ sketch: 42 }), JSON.stringify({ sketch: 'x', board: 'mega' })];
    for (const [i, body] of bodies.entries()) {
      // One user per request: this server lets a user make 3 a minute.
      const { response, json } = await post(url(), { token: await idToken(`bad-request-${i}`), body });
      assert.equal(response.status, 400, body);
      assert.equal(json.error, 'bad_request');
      assert.equal(typeof json.message, 'string');
    }
  });

  test('a body or a sketch over the limit: 413 too_large', async () => {
    let token = await idToken('big-1');
    const big = 'x'.repeat(config.limits.bodyBytes + 1);
    let { response, json } = await post(url(), { token, body: JSON.stringify({ sketch: big }) });
    assert.equal(response.status, 413);
    assert.equal(json.error, 'too_large');
    // Streamed without a Content-Length, the reader counts and stops by itself.
    token = await idToken('big-2');
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(big));
        controller.close();
      },
    });
    response = await fetch(url(), { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: stream, duplex: 'half' });
    assert.equal(response.status, 413);
    token = await idToken('big-3');
    ({ response, json } = await post(url(), { token, body: { sketch: '/'.repeat(config.limits.sketchBytes + 1) } }));
    assert.equal(response.status, 413);
  });

  test('more than the limit per user: 429 rate_limited with Retry-After; other users are not affected', async () => {
    const token = await idToken('busy-student');
    for (let i = 0; i < 3; i++) assert.equal((await post(url(), { token, body: 'not json' })).response.status, 400);
    const { response, json } = await post(url(), { token, body: 'not json' });
    assert.equal(response.status, 429);
    assert.equal(json.error, 'rate_limited');
    assert.ok(Number(response.headers.get('retry-after')) > 0);
    assert.equal((await post(url(), { token: await idToken('someone-else'), body: 'not json' })).response.status, 400);
  });

  test('a sketch that compiles: 200 with the HEX, the sizes and the core version', async (t) => {
    if (!toolchain) return t.skip(reason);
    const sketch = corpus().find((s) => s.name === 'blink-serial');
    const { response, json } = await post(url(), { token: await idToken('ok-1'), origin: ORIGIN, body: { sketch: sketch.ino, board: 'uno' } });
    assert.equal(response.status, 200);
    assert.equal(json.ok, true);
    assert.deepEqual(hexRecords(json.hex), hexRecords(sketch.hex));
    assert.deepEqual(json.sizes, { program: 2156, programMax: 32256, data: 188, dataMax: 2048 });
    assert.deepEqual(json.warnings, []);
    assert.equal(json.core, '1.8.8');
    assert.equal(typeof json.ms, 'number');
    assert.match(json.output, /Sketch uses 2156 bytes \(7%\) of program storage space/);
  });

  test('a sketch with mistakes: 200 with ok false and the errors at sketch lines', async (t) => {
    if (!toolchain) return t.skip(reason);
    const sketch = 'void setup() {\n  pinMode(13, OUTPUT)\n}\n\nvoid loop() {\n  blink();\n}\n';
    const { response, json } = await post(url(), { token: await idToken('err-1'), body: { sketch } });
    assert.equal(response.status, 200);
    assert.equal(json.ok, false);
    assert.deepEqual(
      json.errors.map((e) => e.line),
      [3, 6],
    );
    assert.match(json.errors[0].message, /expected ';'/);
    assert.match(json.errors[1].message, /'blink' was not declared/);
    assert.ok(!json.output.includes(toolchain.root), 'server paths in the output');
    assert.ok(!json.output.includes(toolchain.coreDir), 'server paths in the output');
  });

  test('a sketch without loop(): the linker error is explained', async (t) => {
    if (!toolchain) return t.skip(reason);
    const { json } = await post(url(), { token: await idToken('err-2'), body: { sketch: 'void setup() {}\n' } });
    assert.equal(json.ok, false);
    assert.deepEqual(json.errors, [{ line: null, column: null, message: 'The sketch has no loop() function. Every sketch needs both setup() and loop().' }]);
  });

  test('a sketch that is too big for the board: ok false with a sentence that says so', async (t) => {
    if (!toolchain) return t.skip(reason);
    const sketch = 'byte big[2100];\nvoid setup() { for (int i = 0; i < 2100; i++) big[i] = i; Serial.begin(9600); Serial.write(big, 2100); }\nvoid loop() {}\n';
    const { json } = await post(url(), { token: await idToken('err-3'), body: { sketch } });
    assert.equal(json.ok, false);
    assert.match(json.errors[0].message, /global variables need \d+ bytes of memory, but the board has 2048/);
  });
});

describe('when the toolchain cannot be loaded', () => {
  const server = serve(() =>
    createCompileHandler({
      verify: async () => ({ uid: 'x' }),
      loadToolchain: async () => {
        throw new Error('no bundle');
      },
      log: quiet,
    }),
  );
  test('503 compiler_unavailable', async () => {
    const { response, json } = await post(`${server.url}/api/compile`, { token: 'a.b.c', body: { sketch: 'void setup(){} void loop(){}' } });
    assert.equal(response.status, 503);
    assert.equal(json.error, 'compiler_unavailable');
  });
});

describe('when Google\'s keys cannot be fetched', () => {
  const server = serve(() =>
    createCompileHandler({
      verify: async () => {
        throw new TypeError('fetch failed');
      },
      log: quiet,
    }),
  );
  test('503, not 401: the student did nothing wrong', async () => {
    const { response, json } = await post(`${server.url}/api/compile`, { token: 'a.b.c', body: {} });
    assert.equal(response.status, 503);
    assert.equal(json.error, 'compiler_unavailable');
  });
});

describe('when Google\'s key server answers badly (the real jose remote key set)', () => {
  // A stand-in for Google's JWKS endpoint that answers 503, then something that is not a key set.
  let jwksServer;
  let jwksUrl = '';
  let mode = 'error';
  before(async () => {
    jwksServer = http.createServer((req, res) => {
      if (mode === 'error') {
        res.writeHead(503, { 'Content-Type': 'text/plain' }).end('down for maintenance');
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"not":"a key set"}');
      }
    });
    await new Promise((resolve) => jwksServer.listen(0, '127.0.0.1', resolve));
    jwksUrl = `http://127.0.0.1:${jwksServer.address().port}/jwks`;
  });
  after(() => new Promise((resolve) => jwksServer.close(resolve)));

  const server = serve(() => {
    let verify = null;
    // Built on the first request, once the stand-in's address is known.
    return async (req, res) => {
      if (!verify) {
        const { createRemoteJWKSet } = await import('jose');
        verify = createTokenVerifier({ projectId: PROJECT, keys: createRemoteJWKSet(new URL(jwksUrl), { cacheMaxAge: 0, cooldownDuration: 0 }) });
      }
      return createCompileHandler({ verify, log: quiet })(req, res);
    };
  });

  test('an error answer is an outage (503), not a refused sign-in (401)', async () => {
    mode = 'error';
    const { response, json } = await post(`${server.url}/api/compile`, { token: await idToken(), body: { sketch: 'void setup(){} void loop(){}' } });
    assert.equal(response.status, 503);
    assert.equal(json.error, 'compiler_unavailable');
  });

  test('an answer that is not a key set is an outage too', async () => {
    mode = 'garbage';
    const { response, json } = await post(`${server.url}/api/compile`, { token: await idToken(), body: { sketch: 'void setup(){} void loop(){}' } });
    assert.equal(response.status, 503);
    assert.equal(json.error, 'compiler_unavailable');
  });

  test('a forged token is still refused with 401 when the keys load', async () => {
    const forger = await generateKeyPair('RS256');
    const now = Math.floor(Date.now() / 1000);
    const forged = await new SignJWT({ aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, sub: 'x', iat: now - 10, exp: now + 3600 })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .sign(forger.privateKey);
    const verifyLocal = createTokenVerifier({ projectId: PROJECT, keys });
    await assert.rejects(verifyLocal(forged), (error) => error.name === 'AuthError');
  });
});

describe('GET /api/health', () => {
  const server = serve(() =>
    createHealthHandler({
      describe: () =>
        toolchain
          ? { toolchain: true, manifest: { core: { version: toolchain.coreVersion }, boards: toolchain.boards, libraries: toolchain.libraries } }
          : { toolchain: false, manifest: null },
    }),
  );

  test('says what can be compiled', async (t) => {
    if (!toolchain) return t.skip(reason);
    const response = await fetch(`${server.url}/api/health`, { headers: { Origin: ORIGIN } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), ORIGIN);
    const json = await response.json();
    assert.equal(json.ok, true);
    assert.equal(json.toolchain, true);
    assert.equal(json.core, '1.8.8');
    assert.deepEqual(json.boards, ['uno']);
    const names = json.libraries.map((lib) => `${lib.name} ${lib.version}`);
    for (const expected of [
      'Wire 1.0',
      'EEPROM 2.0',
      'SPI 1.0',
      'SoftwareSerial 1.0',
      'Servo 1.3.0',
      'LiquidCrystal I2C 1.1.2',
      'LiquidCrystal 1.0.7',
      'DHT sensor library 1.4.7',
      'Adafruit Unified Sensor 1.1.15',
      'Adafruit NeoPixel 1.15.5',
      'NewPing 1.9.7',
    ]) {
      assert.ok(names.includes(expected), `${expected} missing from ${names.join(', ')}`);
    }
    assert.deepEqual(json.libraries.find((lib) => lib.name === 'Servo').headers, ['Servo.h']);
    assert.ok(!JSON.stringify(json).includes(toolchain.root), 'no server paths');
  });
});
