/** Follow the Lights in a challenge: the same puzzles for all groups, and what they are worth. */
import { describe, expect, it } from 'vitest';
import type { Level } from '@/lib/christmas/challenge';
import { ROUNDS, VERSUS_TRIES, VERSUS_WAIT, makeRound, versusPoints, versusRound, versusStep, type Round } from '@/lib/christmas/patterns';
import { seededRng } from '@/lib/christmas/rng';

const LEVELS: readonly Level[] = [0, 1, 2];
/** More puzzles than anybody solves before the time is up. */
const MANY = 120;
const game = (level: Level, seed: number, count = 30) => Array.from({ length: count }, (_, i) => versusRound(i, level, seed));

const periodic = (bulbs: readonly string[], p: number) => bulbs.every((b, i) => i < p || b === bulbs[i - p]);
/** How long the turn of the pattern is: 2 for red, gold, red, gold. */
const turnOf = (r: Round) => [2, 3].find((p) => periodic(r.bulbs, p)) ?? 99;
const atTheEnd = (r: Round) => r.missing === r.bulbs.length - 1;

describe('the puzzles of a challenge', () => {
  it('are the same on every tablet with the same seed', () => {
    for (const level of LEVELS) expect(game(level, 2024)).toEqual(game(level, 2024));
    // Whatever a tablet asked for before: a puzzle only depends on its number.
    const late = versusRound(7, 0, 2024);
    versusRound(3, 0, 2024);
    versusRound(40, 2, 5);
    expect(versusRound(7, 0, 2024)).toEqual(late);
    expect(game(0, 2024)[7]).toEqual(late);
  });

  it('are other ones with another seed', () => {
    for (const level of LEVELS) {
      const games = new Set([1, 2, 3, 1_766_400_000, 2 ** 31 - 1].map((seed) => JSON.stringify(game(level, seed))));
      expect(games.size, `level ${level}`).toBe(5);
    }
    // And the next puzzle is not the last one again.
    const one = game(1, 99);
    expect(new Set(one.map((r) => JSON.stringify(r))).size).toBeGreaterThan(20);
  });

  it('always have exactly one bulb that fits, on every level, as long as the time may be', () => {
    const wrong: string[] = [];
    for (const level of LEVELS) {
      for (let seed = 1; seed <= 60; seed++) {
        game(level, seed * 7919, MANY).forEach((round, i) => {
          const unit = turnOf(round);
          const fits = round.choices.filter((c) => periodic(round.bulbs.map((b, k) => (k === round.missing ? c : b)), unit));
          const fine =
            round.choices.length === 3 &&
            new Set(round.choices).size === 3 &&
            fits.length === 1 &&
            fits[0] === round.bulbs[round.missing] &&
            // Two whole turns can be seen, and the string fits on a phone.
            round.bulbs.length - 1 >= unit * 2 &&
            round.bulbs.length <= 9;
          if (!fine) wrong.push(`level ${level} seed ${seed} puzzle ${i}: ${JSON.stringify(round)}`);
        });
      }
    }
    expect(wrong).toEqual([]);
  });

  it('are made like the rounds of the game', () => {
    for (const level of LEVELS) {
      for (let i = 0; i < MANY; i++) {
        const step = versusStep(i, level);
        expect(Number.isInteger(step) && step >= 0 && step < ROUNDS, `level ${level} puzzle ${i}: ${step}`).toBe(true);
      }
    }
    // The same luck makes the same round.
    expect(turnOf(versusRound(0, 0, 5))).toBe(turnOf(makeRound(0, seededRng(5))));
  });

  it('hide the right bulb at any of the three places: always the left one does not win', () => {
    const places = [0, 0, 0];
    for (let seed = 1; seed <= 100; seed++) for (const r of game(0, seed)) places[r.choices.indexOf(r.bulbs[r.missing])]++;
    for (const n of places) {
      expect(n / 3000).toBeGreaterThan(0.29);
      expect(n / 3000).toBeLessThan(0.38);
    }
  });
});

describe('the levels of a challenge', () => {
  it('easy: begins like the game itself, and goes on after ten', () => {
    for (let i = 0; i < ROUNDS; i++) expect(versusStep(i, 0)).toBe(i);
    for (let seed = 1; seed <= 20; seed++) {
      const g = game(0, seed, MANY);
      // Two bulbs taking turns, the gap at the end.
      for (const r of g.slice(0, 3)) expect(turnOf(r) === 2 && atTheEnd(r)).toBe(true);
      for (const r of g.slice(3, 8)) expect(turnOf(r) === 3 && atTheEnd(r)).toBe(true);
      for (const r of g.slice(8, ROUNDS)) expect(atTheEnd(r)).toBe(false);
      // After that the easiest ones do not come back, but not everything has its gap in the middle.
      for (const r of g.slice(ROUNDS)) expect(turnOf(r)).toBe(3);
      expect(g.slice(ROUNDS).some(atTheEnd)).toBe(true);
      expect(g.slice(ROUNDS).every(atTheEnd)).toBe(false);
    }
  });

  it('medium: no two bulbs taking turns, and soon a gap in the middle', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const g = game(1, seed, MANY);
      for (const r of g) expect(turnOf(r)).toBe(3);
      for (const r of g.slice(0, 5)) expect(atTheEnd(r)).toBe(true);
      for (const r of g.slice(5, 7)) expect(atTheEnd(r)).toBe(false);
      expect(g.slice(7).filter(atTheEnd).length).toBeGreaterThan(40);
      expect(g.slice(7).filter((r) => !atTheEnd(r)).length).toBeGreaterThan(40);
    }
  });

  it('hard: the gap is always in the middle', () => {
    for (let seed = 1; seed <= 20; seed++) {
      for (const r of game(2, seed, MANY)) {
        expect(turnOf(r)).toBe(3);
        expect(r.bulbs).toHaveLength(9);
        expect(r.missing >= 3 && r.missing <= 5).toBe(true);
      }
    }
  });

  it('a harder level is never the easier way to a number of puzzles', () => {
    // The ten rounds of the game: three with two bulbs, three with doubles, two with three bulbs, two with the gap in the middle.
    const HARD = [0, 0, 0, 1, 1, 1, 2, 2, 3, 3];
    const sum: Record<Level, number> = { 0: 0, 1: 0, 2: 0 };
    for (let i = 0; i < MANY; i++) {
      for (const level of LEVELS) sum[level] += HARD[versusStep(i, level)];
      expect(sum[1], `after puzzle ${i}`).toBeGreaterThan(sum[0]);
      expect(sum[2], `after puzzle ${i}`).toBeGreaterThan(sum[1]);
    }
  });
});

describe('the points of a challenge', () => {
  it('10 at once, 5 after one wrong answer, nothing after two', () => {
    expect(versusPoints(0)).toBe(10);
    expect(versusPoints(1)).toBe(5);
    expect(versusPoints(2)).toBe(0);
    expect(versusPoints(3)).toBe(0);
    expect(VERSUS_TRIES).toBe(2);
    // With three bulbs to choose from, the second wrong answer leaves nothing to find.
    expect(versusRound(0, 0, 1).choices.length - 1).toBe(VERSUS_TRIES);
    expect(versusPoints(VERSUS_TRIES)).toBe(0);
  });

  it('guessing does not win against a team that looks', () => {
    const tap = 300;
    // A blind finger: right at once, right at the second tap, or wrong twice. Each of them one time in three.
    const guessing = [
      { points: versusPoints(0), ms: tap + VERSUS_WAIT.right },
      { points: versusPoints(1), ms: tap + VERSUS_WAIT.wrong + tap + VERSUS_WAIT.right },
      { points: versusPoints(2), ms: tap + VERSUS_WAIT.wrong + tap + VERSUS_WAIT.skip },
    ];
    const perSecond = (1000 * guessing.reduce((sum, g) => sum + g.points, 0)) / guessing.reduce((sum, g) => sum + g.ms, 0);
    // A team that needs six seconds for every puzzle and is right.
    const looking = (1000 * versusPoints(0)) / (6000 + VERSUS_WAIT.right);
    expect(perSecond).toBeLessThan(looking);
    // The waits are short enough for a small child, and a right answer is the quickest way on.
    expect(VERSUS_WAIT.right).toBeLessThan(VERSUS_WAIT.wrong);
    expect(VERSUS_WAIT.wrong).toBeLessThan(VERSUS_WAIT.skip);
    expect(VERSUS_WAIT.skip).toBeLessThanOrEqual(5000);
  });
});
