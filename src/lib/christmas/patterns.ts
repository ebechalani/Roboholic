/**
 * "Follow the Lights": a string of bulbs follows a pattern and one bulb is
 * out. For children who cannot read yet, so every colour also has a shape:
 * the game works for a colour-blind child too.
 */
import type { Level } from './challenge';
import { pick, randomInt, seededRng, shuffled, type Rng } from './rng';

export type BulbId = 'red' | 'gold' | 'green' | 'blue' | 'purple';

export const BULBS: readonly BulbId[] = ['red', 'gold', 'green', 'blue', 'purple'];

export interface Round {
  /** The whole string, the missing bulb included. */
  bulbs: BulbId[];
  /** Which bulb is out. */
  missing: number;
  /** The bulbs to choose from; exactly one fits. */
  choices: BulbId[];
}

/** Rounds in one game: one for each part of the tree that lights up. */
export const ROUNDS = 10;

/**
 * The shape of each round's pattern, easiest first: two bulbs taking turns,
 * then doubles, then three different bulbs. The last two rounds hide a bulb
 * in the middle instead of at the end.
 */
const SHAPES: readonly { units: readonly string[]; middle: boolean }[] = [
  { units: ['AB'], middle: false },
  { units: ['AB'], middle: false },
  { units: ['AB'], middle: false },
  { units: ['AAB', 'ABB'], middle: false },
  { units: ['AAB', 'ABB'], middle: false },
  { units: ['AAB', 'ABB'], middle: false },
  { units: ['ABC'], middle: false },
  { units: ['ABC'], middle: false },
  { units: ['AAB', 'ABB', 'ABC'], middle: true },
  { units: ['AAB', 'ABB', 'ABC'], middle: true },
];

/** Make round `n` (0 to ROUNDS - 1). */
export function makeRound(n: number, rng: Rng): Round {
  const shape = SHAPES[Math.min(n, SHAPES.length - 1)];
  const unit = pick(rng, shape.units);
  const colours = shuffled(rng, BULBS);
  const names = [...new Set(unit)];
  // At the end: two whole turns to look at, then the string stops anywhere in the third.
  // In the middle: three whole turns, with the gap somewhere in the second.
  const length = shape.middle ? unit.length * 3 : unit.length * 2 + 1 + randomInt(rng, unit.length);
  const bulbs = Array.from({ length }, (_, i) => colours[names.indexOf(unit[i % unit.length])]);
  const missing = shape.middle ? unit.length + randomInt(rng, unit.length) : length - 1;
  const right = bulbs[missing];
  const wrong = [
    // The pattern's other colours come first: they are the mistakes worth making.
    ...colours.slice(0, names.length).filter((c) => c !== right),
    ...colours.slice(names.length),
  ].slice(0, 2);
  return { bulbs, missing, choices: shuffled(rng, [right, ...wrong]) };
}

// ── A challenge: all groups get the same puzzles ─────────────────

/**
 * In a challenge the puzzles do not stop after ten. A level walks up the rounds
 * above from `from`; at the top it goes back to `back` and up again. The small
 * ones begin like the game itself, the big ones only get a gap in the middle.
 */
const VERSUS_LEVELS: readonly { from: number; back: number }[] = [
  { from: 0, back: 3 },
  { from: 3, back: 6 },
  { from: 8, back: 8 },
];

/** Which round of the game the puzzle `i` (0, 1, 2 and so on) of a challenge is like. */
export function versusStep(i: number, level: Level): number {
  const { from, back } = VERSUS_LEVELS[level];
  const first = SHAPES.length - from;
  return i < first ? from + i : back + ((i - first) % (SHAPES.length - back));
}

/**
 * Puzzle `i` of a challenge. Every puzzle has its own luck from the seed of
 * the challenge: all tablets get the same one, also a tablet that comes late.
 */
export function versusRound(i: number, level: Level, seed: number): Round {
  return makeRound(versusStep(i, level), seededRng(seed ^ Math.imul(i + 1, 0x9e3779b1)));
}

/** So many wrong answers, and the puzzle is over. */
export const VERSUS_TRIES = 2;

/** The points for a puzzle that was solved after so many wrong answers. Guessing must not pay. */
export const versusPoints = (wrong: number): number => (wrong <= 0 ? 10 : wrong < VERSUS_TRIES ? 5 : 0);

/**
 * Milliseconds that a challenge waits: after a right answer (a look at the
 * whole string), after a wrong one (look again: fast fingers must not win) and
 * after the second wrong one (the right light is shown).
 */
export const VERSUS_WAIT = { right: 1000, wrong: 2500, skip: 4500 } as const;
