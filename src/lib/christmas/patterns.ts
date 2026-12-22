/**
 * "Follow the Lights": a string of bulbs follows a pattern and one bulb is
 * out. For children who cannot read yet, so every colour also has a shape:
 * the game works for a colour-blind child too.
 */
import { pick, randomInt, shuffled, type Rng } from './rng';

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
