/** Reindeer Race in a challenge: one reindeer on every tablet, and the same light in the whole room. */
import { describe, expect, it } from 'vitest';
import { MOST_SCORE, versusOf, type Level } from '@/lib/christmas/challenge';
import { FASTEST, HOME_POINTS, MERCY, RACE_LENGTH, SLIP, STRIDE, VERSUS_LENGTHS, lightAt, lightPlan, newRace, passTime, stride, tap, versusPoints } from '@/lib/christmas/race';
import { seededRng } from '@/lib/christmas/rng';

/** How long the room races. */
const SECONDS = versusOf('race')?.seconds ?? 45;
const LEVELS: readonly Level[] = [0, 1, 2];
const plan = (seed: number, seconds = SECONDS) => lightPlan(seededRng(seed), seconds);

describe('the light of a challenge', () => {
  it('is the same on every tablet with the same seed, and another one with another seed', () => {
    expect(plan(7)).toEqual(plan(7));
    expect(plan(8)).not.toEqual(plan(7));
    // A longer round begins with the same light.
    expect(plan(7, 180).slice(0, plan(7).length)).toEqual(plan(7));
  });

  it('starts at GO, changes in turn and lasts for the whole round', () => {
    for (const seconds of [20, SECONDS, 180]) {
      for (let seed = 1; seed <= 50; seed++) {
        const p = plan(seed, seconds);
        expect(lightAt(p, 0)).toMatchObject({ go: true, since: 0 });
        p.forEach((at, i) => {
          const lasts = at - (i > 0 ? p[i - 1] : 0);
          // GO is long enough to get somewhere, and STOP is short enough to hold still.
          expect(lasts).toBeGreaterThanOrEqual(i % 2 === 0 ? 2.2 : 1.3);
          expect(lasts).toBeLessThan(i % 2 === 0 ? 5 : 2.7);
          expect(lightAt(p, at - 0.001).go).toBe(i % 2 === 0);
          expect(lightAt(p, at).go).toBe(i % 2 === 1);
        });
        expect(p[p.length - 1]).toBeGreaterThan(seconds);
      }
    }
  });

  it('is read by the clock', () => {
    const p = plan(3);
    const stop = lightAt(p, p[0]);
    expect(stop.go).toBe(false);
    expect(stop.since).toBe(0);
    expect(stop.left).toBeCloseTo(p[1] - p[0]);
    const go = lightAt(p, p[1] + 0.5);
    expect(go.go).toBe(true);
    expect(go.since).toBeCloseTo(0.5);
    expect(go.left).toBeCloseTo(p[2] - p[1] - 0.5);
    // A clock that is a little early, and one that looks after the end.
    expect(lightAt(p, -0.3)).toEqual({ go: true, since: 0, left: p[0] + 0.3 });
    expect(lightAt(p, 9999).left).toBe(Infinity);
  });

  it('is the light of the normal game with that seed', () => {
    for (const seed of [1, 2, 3]) {
      const rng = seededRng(seed);
      const dt = 0.001;
      const changes: number[] = [];
      let s = newRace(1, rng);
      for (let tick = 1; tick * dt < SECONDS; tick++) {
        const was = s.go;
        s = passTime(s, dt, rng);
        if (s.go !== was) changes.push(tick * dt);
      }
      const p = plan(seed);
      expect(changes.length).toBeGreaterThan(8);
      // The normal game looks at the light once in every tick, so each change may come a tick late.
      changes.forEach((at, i) => {
        expect(at).toBeGreaterThan(p[i] - 1e-6);
        expect(at).toBeLessThan(p[i] + (i + 1) * dt + 1e-6);
      });
    }
  });
});

describe('the way home', () => {
  it('is shorter for the small ones, the normal one in the middle, longer for the big ones', () => {
    expect(VERSUS_LENGTHS).toHaveLength(3);
    expect(VERSUS_LENGTHS[0]).toBeLessThan(RACE_LENGTH);
    expect(VERSUS_LENGTHS[1]).toBe(RACE_LENGTH);
    expect(VERSUS_LENGTHS[2]).toBeGreaterThan(RACE_LENGTH);
    for (const length of VERSUS_LENGTHS) {
      expect(Number.isInteger(length)).toBe(true);
      // Who is on the way never has the points of who is home.
      expect(length).toBeLessThan(HOME_POINTS);
    }
  });

  it.each(LEVELS)('level %i: the reindeer is home after its own way, and not before', (level) => {
    const length = VERSUS_LENGTHS[level];
    let s = newRace(1, seededRng(1));
    for (let i = 1; i < length; i++) s = tap(s, 0, length).state;
    expect(s.places).toEqual([length - 1]);
    expect(s.winner).toBeNull();
    s = tap(s, 0, length).state;
    expect(s.winner).toBe(0);
    expect(tap(s, 0, length)).toEqual({ state: s, result: 'nothing' });
  });

  it('slips on STOP as in the normal game', () => {
    const p = plan(1);
    let s = newRace(1, seededRng(1));
    for (let i = 0; i < 10; i++) s = tap(s, 0, VERSUS_LENGTHS[0]).state;
    // A finger that is late costs nothing, a finger that goes on costs gallops.
    expect(tap({ ...s, ...lightAt(p, p[0] + MERCY / 2) }, 0, VERSUS_LENGTHS[0]).result).toBe('nothing');
    const slip = tap({ ...s, ...lightAt(p, p[0] + MERCY + 0.01) }, 0, VERSUS_LENGTHS[0]);
    expect(slip.result).toBe('slip');
    expect(slip.state.places).toEqual([10 - SLIP]);
  });

  it('leaves the normal game as it was', () => {
    let s = newRace(2, seededRng(1));
    for (let i = 1; i < RACE_LENGTH; i++) s = tap(s, 1).state;
    expect(s.winner).toBeNull();
    expect(tap(s, 1).state.winner).toBe(1);
  });
});

describe('the top speed of a reindeer', () => {
  /** How many of these taps make a gallop. */
  const counted = (taps: readonly number[]) => {
    let due = 0;
    return taps.filter((at) => {
      const next = stride(due, at);
      if (next !== null) due = next;
      return next !== null;
    }).length;
  };
  /** Taps for ten seconds, so many in a second. */
  const steady = (pace: number) => Array.from({ length: pace * 10 }, (_, i) => 5000 + (i * 1000) / pace);

  it('is nothing that one finger notices', () => {
    for (const pace of [1, 3, 5, 7, 8]) expect(counted(steady(pace))).toBe(pace * 10);
  });

  it('is eight gallops a second, however many hands hammer', () => {
    expect(1000 / STRIDE).toBe(8);
    // Never more than the top speed and a step, and nearly all of it: a quick beat is not cut in half.
    for (const pace of [9, 10, 12, 16, 40, 100]) {
      expect(counted(steady(pace)), `${pace} a second`).toBeLessThanOrEqual(82);
      expect(counted(steady(pace)), `${pace} a second`).toBeGreaterThanOrEqual(78);
    }
    // Many hands without a beat.
    const rng = seededRng(5);
    let at = 5000;
    const wild = Array.from({ length: 300 }, () => (at += rng() * 66));
    const seconds = (at - 5000) / 1000;
    expect(counted(wild)).toBeLessThanOrEqual(seconds * 8 + 2);
    expect(counted(wild)).toBeGreaterThan(seconds * 8 * 0.9);
  });

  it('lets a tap come one stride early, and not two', () => {
    const first = stride(0, 5000);
    expect(first).toBe(5000 + STRIDE);
    const second = stride(first!, 5001);
    expect(second).toBe(5000 + 2 * STRIDE);
    expect(stride(second!, 5002)).toBeNull();
    // After a rest nothing is saved up.
    expect(stride(second!, 60_000)).toBe(60_000 + STRIDE);
  });

  it('keeps every race going until the light has said STOP', () => {
    // The longest GO is shorter than five seconds.
    for (const length of VERSUS_LENGTHS.slice(1)) expect((length - 2) * STRIDE).toBeGreaterThan(5000);
    expect((VERSUS_LENGTHS[0] - 2) * STRIDE).toBeGreaterThan(4700);
  });
});

describe('the points', () => {
  it('are the gallops so far, as long as the reindeer is on the way', () => {
    expect(versusPoints(0, 60, null)).toBe(0);
    expect(versusPoints(17, 60, null)).toBe(17);
    expect(versusPoints(59, 60, null)).toBe(59);
    // Never as many as the whole way, and never fewer than none.
    expect(versusPoints(60, 60, null)).toBe(59);
    expect(versusPoints(-2, 60, null)).toBe(0);
  });

  it('are a thousand and the tenths of seconds that are left, when it is home', () => {
    expect(versusPoints(60, 60, 30_000)).toBe(HOME_POINTS + 300);
    expect(versusPoints(60, 60, 12_340)).toBe(HOME_POINTS + 123);
    expect(versusPoints(40, 40, 0)).toBe(HOME_POINTS);
    // A tap in the very last moment: the clock of the tablet says that the time is up already.
    expect(versusPoints(40, 40, -80)).toBe(HOME_POINTS);
  });

  it('put who is home earlier in front, and everybody who is home before those on the way', () => {
    expect(versusPoints(60, 60, 20_000)).toBeGreaterThan(versusPoints(60, 60, 19_000));
    for (const length of VERSUS_LENGTHS) expect(versusPoints(length, length, 0)).toBeGreaterThan(versusPoints(length - 1, length, null));
  });

  it('are whole numbers that the TV takes, also after the longest round', () => {
    for (const spare of [null, 0, 55, 44_999, 600_000]) {
      const points = versusPoints(90, 90, spare);
      expect(Number.isInteger(points)).toBe(true);
      expect(points).toBeGreaterThanOrEqual(0);
      expect(points).toBeLessThanOrEqual(MOST_SCORE);
    }
  });
});

/**
 * A team plays a whole challenge: it taps `pace` times a second and goes on
 * for `late` seconds after STOP (Infinity: it never stops). Returns its points.
 */
function play(seed: number, level: Level, pace: number, late: number): number {
  const p = plan(seed);
  const length = VERSUS_LENGTHS[level];
  let s = newRace(1, seededRng(seed));
  let next = 0;
  let last = -FASTEST;
  let due = 0;
  for (let t = 0; t < SECONDS; t += 0.01) {
    s = { ...s, ...lightAt(p, t) };
    if (t < next || (!s.go && s.since > late)) continue;
    next = t + 1 / pace;
    // What the tablet does with a tap.
    if (t * 1000 - last < FASTEST) continue;
    last = t * 1000;
    const can = stride(due, last);
    if (can === null) continue;
    due = can;
    s = tap(s, 0, length).state;
    if (s.winner !== null) return versusPoints(s.places[0], length, (SECONDS - t) * 1000);
  }
  return versusPoints(s.places[0], length, null);
}

describe('a whole challenge', () => {
  it('gives two tablets with the same seed the same race', () => {
    for (const level of LEVELS) expect(play(11, level, 6, 0.9)).toBe(play(11, level, 6, 0.9));
  });

  it.each([
    ['children of four to seven', 0, 3.5, 1.2],
    ['children of eight and nine', 1, 5.5, 1],
    ['the big ones', 2, 7, 0.8],
  ] as const)('%s come home before the time is up', (_, level, pace, late) => {
    for (let seed = 1; seed <= 100; seed++) expect(play(seed, level, pace, late), `seed ${seed}`).toBeGreaterThan(HOME_POINTS);
  });

  it.each(LEVELS)('level %i: who taps on through STOP is never in front of who stands still', (level) => {
    // As fast as the tablet counts: a whole team hammers on it.
    const pace = 1000 / FASTEST;
    let better = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const still = play(seed, level, pace, MERCY / 2);
      const wild = play(seed, level, pace, Infinity);
      expect(still, `seed ${seed}`).toBeGreaterThanOrEqual(wild);
      if (still > wild) better++;
    }
    // On the short way a team without a fault can just be home in the longest first GO. On the other ways no team can.
    expect(better).toBeGreaterThan(level === 0 ? 90 : 99);
  });
});
