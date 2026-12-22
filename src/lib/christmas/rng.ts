/**
 * Random numbers for the Christmas games. Every game takes its generator as
 * an argument, so the tests can replay the same "random" game with a seed.
 */

/** Gives a number from 0 (included) to 1 (not included), like Math.random. */
export type Rng = () => number;

/** A small seeded generator (mulberry32): the same seed gives the same game. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A whole number from 0 to n - 1. */
export function randomInt(rng: Rng, n: number): number {
  return Math.floor(rng() * n);
}

/** One of the items. */
export function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[randomInt(rng, items.length)];
}

/** The same items in a random order (the original is left alone). */
export function shuffled<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(rng, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
