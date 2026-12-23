import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEVELS, MOST_SCORE, versusOf } from '@/lib/christmas/challenge';
import { ALL_FOUND_POINTS, PAIR_POINTS, VERSUS_PAIRS, makeMemoryDeck, makeVersusDeck, memoryPoints } from '@/lib/christmas/pictures';
import { seededRng } from '@/lib/christmas/rng';

const keys = (seed: number, level: 0 | 1 | 2) => makeVersusDeck(level, seededRng(seed)).map((c) => c.key);

describe('Elf Memory in a challenge: the deck', () => {
  it('is the same for every team with the same seed', () => {
    for (const { level } of LEVELS) {
      for (const seed of [1, 77, 1_766_400_000, 2 ** 31 - 1]) expect(keys(seed, level)).toEqual(keys(seed, level));
    }
  });

  it('is another one with another seed', () => {
    for (const { level } of LEVELS) {
      const decks = new Set(Array.from({ length: 30 }, (_, i) => keys(1000 + i, level).join()));
      expect(decks.size).toBe(30);
    }
  });

  it('has 6, 8 or 10 pairs: easy, medium, hard', () => {
    expect(VERSUS_PAIRS).toEqual([6, 8, 10]);
    for (const { level } of LEVELS) {
      const deck = makeVersusDeck(level, seededRng(5));
      const pairs = VERSUS_PAIRS[level];
      expect(deck).toHaveLength(pairs * 2);
      expect(new Set(deck.map((c) => c.key)).size).toBe(pairs * 2);
      // Every picture lies there twice.
      const count = new Map<string, number>();
      for (const c of deck) count.set(c.picture.id, (count.get(c.picture.id) ?? 0) + 1);
      expect(count.size).toBe(pairs);
      expect(Array.from(count.values()).every((n) => n === 2)).toBe(true);
    }
  });

  it('is the deck of the normal game with so many pairs', () => {
    for (const { level } of LEVELS) expect(makeVersusDeck(level, seededRng(9))).toEqual(makeMemoryDeck(VERSUS_PAIRS[level], seededRng(9)));
  });

  it('has the sizes that the tablet offers, so a finished challenge earns its stars', () => {
    const source = readFileSync('src/components/christmas/ElfMemory.tsx', 'utf8');
    const offered = Array.from(source.matchAll(/\{ value: (\d+), label: '\d+ pairs'/g), (m) => Number(m[1]));
    expect(offered).toEqual([...VERSUS_PAIRS]);
  });
});

describe('Elf Memory in a challenge: the points', () => {
  it('100 for every pair', () => {
    expect(PAIR_POINTS).toBe(100);
    expect(memoryPoints(0, 6)).toBe(0);
    expect(memoryPoints(1, 6)).toBe(100);
    expect(memoryPoints(5, 6, 90_000)).toBe(500);
    expect(memoryPoints(9, 10, 1)).toBe(900);
  });

  it('all pairs: 1000 more, and the tenths of seconds that are left', () => {
    expect(ALL_FOUND_POINTS).toBe(1000);
    expect(memoryPoints(6, 6, 0)).toBe(1600);
    expect(memoryPoints(6, 6, 45_000)).toBe(600 + 1000 + 450);
    expect(memoryPoints(8, 8, 12_340)).toBe(800 + 1000 + 123);
    expect(memoryPoints(10, 10, 119_960)).toBe(1000 + 1000 + 1200);
  });

  it('who is through first is in front, and who is through beats who is not', () => {
    for (const pairs of VERSUS_PAIRS) {
      expect(memoryPoints(pairs, pairs, 30_000)).toBeGreaterThan(memoryPoints(pairs, pairs, 29_800));
      // In the last moment, against a team that had all but one pair for a long time.
      expect(memoryPoints(pairs, pairs, 0)).toBeGreaterThan(memoryPoints(pairs - 1, pairs, 100_000));
    }
  });

  it('more pairs are never fewer points', () => {
    for (const pairs of VERSUS_PAIRS) {
      for (let found = 1; found <= pairs; found++) expect(memoryPoints(found, pairs, 500)).toBeGreaterThan(memoryPoints(found - 1, pairs, 500));
    }
  });

  it('whole numbers that the TV takes, whatever comes in', () => {
    const seconds = versusOf('memory')!.seconds;
    expect(seconds).toBeGreaterThanOrEqual(20);
    for (const pairs of VERSUS_PAIRS) {
      // The longest challenge that the TV allows is ten minutes.
      for (const ms of [0, 1, 49, 50, 99.6, seconds * 1000, 600_000]) {
        const points = memoryPoints(pairs, pairs, ms);
        expect(Number.isInteger(points)).toBe(true);
        expect(points).toBeGreaterThan(0);
        expect(points).toBeLessThanOrEqual(MOST_SCORE);
      }
    }
    // A clock that is already past the end takes nothing away.
    expect(memoryPoints(6, 6, -3000)).toBe(1600);
    // No pair can count twice, and less than nothing is nothing.
    expect(memoryPoints(7, 6, 0)).toBe(1600);
    expect(memoryPoints(-1, 6)).toBe(0);
    // Without a deck nobody is through.
    expect(memoryPoints(0, 0, 60_000)).toBe(0);
  });
});
