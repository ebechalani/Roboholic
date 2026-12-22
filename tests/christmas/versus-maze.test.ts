/** Santa's Maze in a challenge: the same maze for every team, and the points that the TV ranks them by. */
import { describe, expect, it } from 'vitest';
import { MOST_SCORE, versusOf, type Level } from '@/lib/christmas/challenge';
import { MAZE_LEVELS, VERSUS_MAZES, makeMaze, mazePoints, route } from '@/lib/christmas/maze';
import { seededRng } from '@/lib/christmas/rng';

const LEVELS: readonly Level[] = [0, 1, 2];
/** The maze that a tablet makes from the note of the challenge. */
const mazeOf = (level: Level, seed: number) => makeMaze(VERSUS_MAZES[level], seededRng(seed));

describe('the maze of a challenge', () => {
  it.each(LEVELS)('level %i: the same seed gives every team the same maze with the same presents', (level) => {
    for (const seed of [1, 7, 2026, 2 ** 31 - 1]) expect(mazeOf(level, seed)).toEqual(mazeOf(level, seed));
  });

  it.each(LEVELS)('level %i: another seed gives another maze', (level) => {
    const all = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(mazeOf(level, i + 1))));
    expect(all.size).toBe(40);
  });

  it('is the small maze for the little ones, the medium one, and the big one for the big ones', () => {
    expect(VERSUS_MAZES).toEqual(['small', 'middle', 'big']);
    const squares = LEVELS.map((level) => {
      const m = mazeOf(level, 12);
      const { cols, rows, gifts } = MAZE_LEVELS[VERSUS_MAZES[level]];
      expect([m.cols, m.rows, m.gifts.length]).toEqual([cols, rows, gifts]);
      return m.cols * m.rows;
    });
    expect(squares[0]).toBeLessThan(squares[1]);
    expect(squares[1]).toBeLessThan(squares[2]);
  });

  it.each(LEVELS)('level %i: every present and the house can be reached', (level) => {
    for (let seed = 1; seed <= 25; seed++) {
      const m = mazeOf(level, seed * 7919);
      for (const goal of [...m.gifts, m.home]) expect(route(m, m.start, goal).length).toBeGreaterThan(1);
    }
  });
});

describe('the points of a team in the maze', () => {
  it('are 100 for every present, and nothing before the first one', () => {
    expect(mazePoints(0, false)).toBe(0);
    expect(mazePoints(1, false)).toBe(100);
    expect(mazePoints(5, false)).toBe(500);
    // The time that is left counts only at home.
    expect(mazePoints(3, false, 60_000)).toBe(300);
  });

  it('are 1000 more at home, and one more for every tenth of a second that is left', () => {
    expect(mazePoints(2, true)).toBe(1200);
    expect(mazePoints(2, true, 0)).toBe(1200);
    expect(mazePoints(2, true, 41_230)).toBe(1200 + 412);
    expect(mazePoints(5, true, 100)).toBe(1501);
    // A clock that is a moment late takes nothing away.
    expect(mazePoints(5, true, -250)).toBe(1500);
  });

  it('put the team that is home earlier in front, and home before every team that is still in the maze', () => {
    expect(mazePoints(3, true, 30_000)).toBeGreaterThan(mazePoints(3, true, 29_800));
    for (const { gifts } of Object.values(MAZE_LEVELS)) expect(mazePoints(gifts, true, 0)).toBeGreaterThan(mazePoints(gifts, false, 600_000));
  });

  it('are whole numbers that the TV takes, however long the round is', () => {
    const seconds = Math.max(180, versusOf('maze')?.seconds ?? 0);
    for (const { gifts } of Object.values(MAZE_LEVELS)) {
      for (const ms of [0, 1, 49, 50, 12_345, seconds * 1000]) {
        const points = mazePoints(gifts, true, ms);
        expect(Number.isInteger(points)).toBe(true);
        expect(points).toBeLessThanOrEqual(MOST_SCORE);
      }
    }
  });
});
