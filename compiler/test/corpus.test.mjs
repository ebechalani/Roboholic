// End to end: every sketch of the corpus through POST /api/compile, compared
// byte for byte with the HEX the Arduino IDE's own arduino-cli built for it
// (scripts/oracle.mjs wrote test/fixtures/corpus/*.hex; blink-serial.hex is the lab's fixture).
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { createTokenVerifier } from '../lib/auth.js';
import { config } from '../lib/config.js';
import { createRateLimiter } from '../lib/ratelimit.js';
import { createCompileHandler } from '../lib/service.js';
import { corpus, hexRecords, toolchainOrReason } from './helpers.mjs';

/** The libraries each sketch must link, in arduino-cli's order ("Using library ..." of the oracle's log). */
const LIBRARIES = {
  blink: [],
  'blink-serial': [],
  'core-libraries': ['EEPROM', 'SPI', 'SoftwareSerial', 'Wire'],
  dht: ['DHT sensor library', 'Adafruit Unified Sensor'],
  'lcd-i2c': ['Wire', 'LiquidCrystal I2C'],
  liquidcrystal: ['LiquidCrystal'],
  neopixel: ['Adafruit NeoPixel'],
  newping: ['NewPing'],
  servo: ['Servo'],
  'unified-sensor': ['Adafruit Unified Sensor', 'DHT sensor library'],
  'weather-station': ['DHT sensor library', 'LiquidCrystal I2C', 'Wire', 'Servo', 'Adafruit NeoPixel', 'Adafruit Unified Sensor'],
};

describe('the corpus compiles to the same bytes as the Arduino IDE', () => {
  let url;
  let server;
  let token;
  let reason;

  before(async () => {
    let toolchain;
    ({ toolchain, reason } = await toolchainOrReason());
    if (!toolchain) return;
    const key = await generateKeyPair('RS256');
    const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(key.publicKey)), kid: 'k', alg: 'RS256' }] });
    const now = Math.floor(Date.now() / 1000);
    token = await new SignJWT({ aud: config.firebaseProjectId, iss: `https://securetoken.google.com/${config.firebaseProjectId}`, sub: 'corpus', iat: now, exp: now + 3600 })
      .setProtectedHeader({ alg: 'RS256', kid: 'k' })
      .sign(key.privateKey);
    server = http.createServer(
      createCompileHandler({
        verify: createTokenVerifier({ projectId: config.firebaseProjectId, keys }),
        limiter: createRateLimiter([{ windowMs: 60_000, max: 1000 }]),
        loadToolchain: async () => toolchain,
        log: () => {},
      }),
    );
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${server.address().port}/api/compile`;
  });
  after(() => server && new Promise((resolve) => server.close(resolve)));

  test('the corpus is complete', () => {
    assert.deepEqual(corpus().map((s) => s.name).sort(), Object.keys(LIBRARIES).sort());
  });

  for (const sketch of corpus()) {
    test(sketch.name, async (t) => {
      if (!url) return t.skip(reason);
      const started = Date.now();
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sketch: sketch.ino, board: 'uno' }),
      });
      const json = await response.json();
      assert.equal(response.status, 200);
      assert.equal(json.ok, true, JSON.stringify(json.errors ?? json));
      assert.deepEqual(json.libraries, LIBRARIES[sketch.name]);
      const got = hexRecords(json.hex);
      const want = hexRecords(sketch.hex);
      assert.equal(got.length, want.length, `${got.length} HEX records, the IDE's build has ${want.length}`);
      assert.deepEqual(got, want);
      t.diagnostic(`${sketch.name}: program ${json.sizes.program} bytes, data ${json.sizes.data} bytes, ${json.ms} ms compile, ${Date.now() - started} ms request`);
    });
  }
});
