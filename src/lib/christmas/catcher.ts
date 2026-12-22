/**
 * The rules of "Gift Catcher", without any drawing: things fall, the sleigh
 * moves, points are counted. The page draws whatever this says.
 */
import { randomInt, type Rng } from './rng';

/** The playing field, in its own units; the page scales it to the screen. */
export const FIELD = { w: 800, h: 520 } as const;
/** The sleigh: how wide its basket is and how high above the bottom it rides. */
export const SLEIGH = { half: 58, y: 455, speed: 620 } as const;
/** How long a round lasts, in seconds. */
export const ROUND_SECONDS = 60;

export type Speed = 'gentle' | 'fast' | 'storm';

export interface SpeedRules {
  label: string;
  /** For the button: who it suits. */
  forWhom: string;
  /** Seconds between two things at the start of the round, and at the end. */
  every: readonly [number, number];
  /** Falling speed at the start of the round, and at the end. */
  fall: readonly [number, number];
  /** Out of 100 things, how many are coal and how many are stars. */
  coal: number;
  star: number;
}

export const SPEEDS: Record<Speed, SpeedRules> = {
  gentle: { label: 'Gentle snow', forWhom: 'Ages 6–7', every: [1.25, 0.95], fall: [115, 165], coal: 12, star: 10 },
  fast: { label: 'Fast snow', forWhom: 'Ages 8–9', every: [0.95, 0.6], fall: [165, 260], coal: 22, star: 9 },
  storm: { label: 'Snowstorm', forWhom: 'Ages 10 and up', every: [0.7, 0.36], fall: [230, 390], coal: 30, star: 8 },
};

export type ThingKind = 'gift' | 'star' | 'coal';

/** What catching each thing is worth. The score never goes below zero. */
export const POINTS: Record<ThingKind, number> = { gift: 1, star: 3, coal: -2 };

export interface Thing {
  id: number;
  kind: ThingKind;
  x: number;
  y: number;
  /** Falling speed, fixed when it appears. */
  vy: number;
}

/** Something just caught, so the page can play a sound and show "+1". */
export interface Caught {
  kind: ThingKind;
  x: number;
}

export interface CatcherState {
  /** Seconds played. */
  t: number;
  /** Middle of the sleigh. */
  x: number;
  things: Thing[];
  score: number;
  gifts: number;
  stars: number;
  coal: number;
  /** Seconds until the next thing appears. */
  wait: number;
  nextId: number;
  over: boolean;
  /** What was caught in the last step. */
  caught: Caught[];
}

export function newCatcher(): CatcherState {
  return { t: 0, x: FIELD.w / 2, things: [], score: 0, gifts: 0, stars: 0, coal: 0, wait: 0.6, nextId: 1, over: false, caught: [] };
}

/** How the player steers: with keys (`dir`), or by pointing at a place (`target`). */
export interface Steering {
  dir: -1 | 0 | 1;
  target: number | null;
}

const between = ([from, to]: readonly [number, number], k: number) => from + (to - from) * k;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Play on for `dt` seconds. */
export function stepCatcher(s: CatcherState, rules: SpeedRules, dt: number, steer: Steering, rng: Rng): CatcherState {
  if (s.over) return s.caught.length > 0 ? { ...s, caught: [] } : s;
  const t = s.t + dt;
  const progress = Math.min(1, t / ROUND_SECONDS);

  // The sleigh. Pointing moves it at the same top speed as the keys, so nobody can teleport.
  const reach = SLEIGH.speed * dt;
  const wanted = steer.target === null ? s.x + steer.dir * reach : s.x + clamp(steer.target - s.x, -reach, reach);
  const x = clamp(wanted, SLEIGH.half, FIELD.w - SLEIGH.half);

  let { score, gifts, stars, coal, wait, nextId } = s;
  const caught: Caught[] = [];
  const things: Thing[] = [];
  for (const thing of s.things) {
    const y = thing.y + thing.vy * dt;
    // Caught when it passes the height of the basket while it is over the basket.
    if (thing.y < SLEIGH.y && y >= SLEIGH.y && Math.abs(thing.x - x) <= SLEIGH.half) {
      caught.push({ kind: thing.kind, x: thing.x });
      score = Math.max(0, score + POINTS[thing.kind]);
      if (thing.kind === 'gift') gifts++;
      else if (thing.kind === 'star') stars++;
      else coal++;
      continue;
    }
    if (y < FIELD.h + 40) things.push({ ...thing, y });
  }

  // Nothing new in the last moments: what is falling can still land before the end.
  const landing = SLEIGH.y / between(rules.fall, progress);
  wait -= dt;
  if (wait <= 0) {
    wait += between(rules.every, progress);
    if (t < ROUND_SECONDS - landing) {
      const draw = randomInt(rng, 100);
      const kind: ThingKind = draw < rules.coal ? 'coal' : draw < rules.coal + rules.star ? 'star' : 'gift';
      const margin = 45;
      things.push({
        id: nextId++,
        kind,
        x: margin + rng() * (FIELD.w - 2 * margin),
        y: -30,
        vy: between(rules.fall, progress) * (0.9 + rng() * 0.2) * (kind === 'star' ? 1.25 : 1),
      });
    }
  }
  return { t, x, things, score, gifts, stars, coal, wait, nextId, over: t >= ROUND_SECONDS, caught };
}
