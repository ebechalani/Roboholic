// Per-user rate limiting (lib/ratelimit.js) and the compile slots (createGate), on a fake clock.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { config } from '../lib/config.js';
import { createGate } from '../lib/pipeline.js';
import { createRateLimiter } from '../lib/ratelimit.js';

const clock = (start = 1_000_000) => {
  let t = start;
  return { now: () => t, advance: (ms) => (t += ms) };
};

test('the configured rules: 10 a minute, 150 an hour', () => {
  assert.deepEqual(config.limits.rate, [
    { windowMs: 60_000, max: 10 },
    { windowMs: 3_600_000, max: 150 },
  ]);
});

test('a user gets max requests per window, then waits until the oldest one leaves it', () => {
  const c = clock();
  const limiter = createRateLimiter([{ windowMs: 60_000, max: 3 }], { now: c.now });
  assert.equal(limiter.check('a').ok, true);
  c.advance(10_000);
  assert.equal(limiter.check('a').ok, true);
  c.advance(10_000);
  assert.equal(limiter.check('a').ok, true);
  const refused = limiter.check('a');
  assert.deepEqual(refused, { ok: false, retryAfterMs: 40_000 });
  // Refused requests do not count: after the first request leaves the window, one more is let in.
  c.advance(39_999);
  assert.equal(limiter.check('a').ok, false);
  c.advance(1);
  assert.equal(limiter.check('a').ok, true);
  assert.equal(limiter.check('a').ok, false);
});

test('users are counted separately', () => {
  const c = clock();
  const limiter = createRateLimiter([{ windowMs: 60_000, max: 1 }], { now: c.now });
  assert.equal(limiter.check('a').ok, true);
  assert.equal(limiter.check('a').ok, false);
  assert.equal(limiter.check('b').ok, true);
});

test('the longer rule holds when the shorter one would allow', () => {
  const c = clock();
  const limiter = createRateLimiter(
    [
      { windowMs: 60_000, max: 10 },
      { windowMs: 3_600_000, max: 15 },
    ],
    { now: c.now },
  );
  for (let i = 0; i < 10; i++) assert.equal(limiter.check('a').ok, true);
  assert.equal(limiter.check('a').ok, false);
  c.advance(60_000);
  for (let i = 0; i < 5; i++) assert.equal(limiter.check('a').ok, true);
  const refused = limiter.check('a');
  assert.equal(refused.ok, false);
  // Free again an hour after the first request of the hour (made at time 0 of this test).
  assert.equal(refused.retryAfterMs, 3_600_000 - 60_000);
});

test('memory stays bounded: old users are forgotten', () => {
  const c = clock();
  const limiter = createRateLimiter([{ windowMs: 1_000, max: 1 }], { now: c.now, maxKeys: 100 });
  for (let i = 0; i < 1_000; i++) limiter.check(`user-${i}`);
  assert.ok(limiter.size() <= 100, `size ${limiter.size()}`);
  c.advance(5_000);
  limiter.check('late');
  for (let i = 0; i < 200; i++) limiter.check(`next-${i}`);
  assert.ok(limiter.size() <= 100);
});

test('the gate runs max at once, queues the rest, and gives up after queueMs', async () => {
  const gate = createGate(2, 50);
  const r1 = await gate.acquire();
  const r2 = await gate.acquire();
  assert.equal(gate.active(), 2);
  const third = gate.acquire();
  r1();
  const r3 = await third;
  assert.equal(gate.active(), 2);
  await assert.rejects(gate.acquire(), /busy/);
  r2();
  r3();
  assert.equal(gate.active(), 0);
});
