import { describe, expect, it, vi } from 'vitest';
import { CANNON_LEVELS } from '@/lib/christmas/cannon';
import { ROOMS } from '@/lib/christmas/escape';
import { GAMES } from '@/lib/christmas/games';
import { ROUNDS } from '@/lib/christmas/patterns';
import { LEVELS } from '@/lib/christmas/reindeer';
import { BOARD_HOURS, BUDGET, CODE_LENGTH, EMPTY_SEAT, GOALS, GROUPS, MOST_PIC, MOST_SAID, ONE_BOARD, STAR_RULES, STOP_PICTURES, addResult, byHand, cleanBest, cleanNews, cleanShow, digits, gridFor, isCode, isOpen, mostStars, readSeat, restBetween, starsOf, steps } from '@/lib/christmas/tv';

describe('The groups on the live TV', () => {
  it('are twelve different animals in twelve different colours', () => {
    for (const key of ['id', 'name', 'emoji', 'colour'] as const) expect(new Set(GROUPS.map((g) => g[key])).size).toBe(12);
  });

  it('can be read: the text stands out from every colour', () => {
    const light = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const g of GROUPS) {
      const [a, b] = [light(g.colour), light(g.ink)].sort((x, y) => y - x);
      expect((a + 0.05) / (b + 0.05), g.name).toBeGreaterThan(4.5);
    }
  });

  it('all find room on one TV', () => {
    for (let n = 1; n <= GROUPS.length; n++) {
      const { cols, rows } = gridFor(n);
      expect(cols * rows, `${n} groups`).toBeGreaterThanOrEqual(n);
      expect(cols * (rows - 1), `${n} groups`).toBeLessThan(n);
    }
  });
});

describe('Stars', () => {
  it('count the best result of every game, and what the coach gave', () => {
    expect(starsOf({ maze: 3, quiz: 1 }, 2)).toBe(6);
    expect(starsOf({ maze: 1 }, -5)).toBe(0);
  });

  it('are never owed: after too many taps on minus, the next star is seen', () => {
    const best = { maze: 2 };
    let extra = 1;
    for (let i = 0; i < 9; i++) extra = byHand(best, extra, -1);
    expect(starsOf(best, extra)).toBe(0);
    expect(starsOf(best, byHand(best, extra, 1))).toBe(1);
    expect(byHand({}, 0, -1)).toBe(0);
  });

  it('come once for every level, whatever a tablet knows about the levels before', () => {
    const best = {};
    const levels = {};
    const play = (...names: string[]) => names.map((n) => addResult(best, levels, 'cannon', n));
    expect(play('one', 'one', 'two')).toEqual([1, 0, 1]);
    expect(best).toEqual({ cannon: 2 });
    // Another tablet goes on for the group: it knows the stars and not the levels.
    expect(addResult({ cannon: 2 }, {}, 'cannon', 'one')).toBe(1);
    // There are only so many, and the best result of the other games counts.
    expect(play('three', 'four', 'five', 'six', 'seven', 'eight')).toEqual([1, 1, 1, 1, 0, 0]);
    expect([1, 3, 2, 9].map((n) => addResult(best, levels, 'maze', n))).toEqual([1, 2, 0, 0]);
    expect(starsOf(best, 0)).toBe(9);
  });

  it('can all be won', () => {
    expect(mostStars('reindeer')).toBe(LEVELS.length);
    expect(mostStars('cannon')).toBe(CANNON_LEVELS.length);
    for (const room of Object.values(ROOMS)) expect(mostStars('escape')).toBe(room.locks.length);
    expect(GOALS.patterns[2]).toBe(ROUNDS);
  });

  it('get harder with every star', () => {
    for (const goal of Object.values(GOALS)) {
      expect(goal[0]).toBeLessThan(goal[1]);
      expect(goal[1]).toBeLessThan(goal[2]);
      expect([0, ...goal].map((v) => steps(v, goal))).toEqual([0, 1, 2, 3]);
    }
  });

  it('are explained to the coach, except where nobody can win or lose', () => {
    expect(GAMES.map((g) => g.id).filter((id) => !STAR_RULES[id])).toEqual(['bingo', 'wheel']);
  });
});

describe('What comes from a tablet', () => {
  it('keeps only games, whole numbers and short lines', () => {
    expect(cleanShow({ game: 'maze', line: '2 of 5 presents', done: 2, of: 5 })).toEqual({ game: 'maze', line: '2 of 5 presents', done: 2, of: 5, round: 0, score: 0, finished: false });
    expect(cleanShow({ game: 'hack', line: 'a\u202Ebig\nmaze' + ' a'.repeat(200), done: 9, of: 5 })).toEqual({ game: null, line: 'a big maze' + ' a'.repeat(30), done: 5, of: 5, round: 0, score: 0, finished: false });
    expect(cleanShow({ line: { a: 1 }, done: 'x', of: NaN })).toEqual({ game: null, line: '', done: 0, of: 0, round: 0, score: 0, finished: false });
    // The points of a challenge: whole numbers, and not more than anybody can have.
    expect(cleanShow({ round: 1766400000000, score: 41.6, finished: true })).toMatchObject({ round: 1766400000000, score: 42, finished: true });
    expect(cleanShow({ round: -5, score: 1e9, finished: 'yes' })).toMatchObject({ round: 0, score: 99_999, finished: false });
  });

  it('cannot claim more stars than a game has', () => {
    expect(cleanBest({ maze: 99, quiz: -3, snap: 2.4, __proto__: 5, hack: 3 })).toEqual({ maze: 3, snap: 2 });
    // Where every new level is a star there are more of them.
    expect(cleanBest({ reindeer: 99, escape: 99, cannon: 99 })).toEqual({ reindeer: 15, escape: 5, cannon: 6 });
    expect(cleanBest('all')).toEqual({});
  });

  it('tells two messages apart by their time', () => {
    const now = Date.UTC(2026, 11, 23, 9);
    const first = cleanNews({ n: now, text: 'finished the big maze', stars: 3 })!;
    const second = cleanNews({ n: now + 1, text: 'cleared level 1', stars: 0 })!;
    expect(second.n).toBeGreaterThan(first.n);
    expect(cleanNews({ n: now, text: '  ' })).toBeNull();
    expect(cleanNews(null)).toBeNull();
  });

  it('a document of the database is always complete', () => {
    expect(readSeat({})).toEqual(EMPTY_SEAT);
    expect(readSeat({ pic: 'x'.repeat(MOST_PIC + 1), extra: Infinity, left: 'yes' })).toEqual(EMPTY_SEAT);
  });
});

describe('The code and the free plan', () => {
  it('a code has only digits and no zero in front', () => {
    expect(isCode('1'.repeat(CODE_LENGTH))).toBe(true);
    for (const no of ['', '0'.repeat(CODE_LENGTH), '1'.repeat(CODE_LENGTH + 1), '12a45', 12345, null]) expect(isCode(no)).toBe(false);
  });

  it('digits count on every keyboard', () => {
    expect(digits('٥٢٢٠٧')).toBe('52207');
    expect(digits('۵۲۲۰۷')).toBe('52207');
    expect(digits(' 52-207x')).toBe('52207');
  });

  it('a board is over after the day of the camp, and not when it is midnight in California', () => {
    const at = (time: string, opened: string, skew = 0) => {
      vi.setSystemTime(new Date(time).getTime() - skew);
      return isOpen({ closes: new Date(opened).getTime() + BOARD_HOURS * 3_600_000, skew });
    };
    vi.useFakeTimers();
    try {
      const morning = '2026-12-23T09:30:00+02:00';
      expect(at('2026-12-23T09:30:01+02:00', morning)).toBe(true);
      // Midnight in California, in New York and in London.
      for (const time of ['10:00:01', '07:30:00', '02:00:01']) expect(at(`2026-12-23T${time}+02:00`, '2026-12-23T01:00:00+02:00')).toBe(true);
      expect(at('2026-12-23T23:29:00+02:00', morning)).toBe(true);
      expect(at('2026-12-23T23:31:00+02:00', morning)).toBe(false);
      // Somebody tried it the evening before.
      const evening = '2026-12-22T19:00:00+02:00';
      expect(at('2026-12-22T23:59:00+02:00', evening)).toBe(true);
      expect(at('2026-12-23T00:01:00+02:00', evening)).toBe(false);
      expect(at('2026-12-23T08:00:00+02:00', evening)).toBe(false);
      // A tablet whose clock is wrong by days, before or after.
      for (const skew of [-3, 3, 400].map((days) => days * 24 * 3_600_000 + 7_000_000)) {
        expect(at('2026-12-23T14:00:00+02:00', morning, skew)).toBe(true);
        expect(at('2026-12-23T08:00:00+02:00', evening, skew)).toBe(false);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('a camp without a single direct line has pictures all day, and the free plan is enough for it', () => {
    // Groups on a board, boards, and TVs for each board.
    for (const [here, boards, tvs] of [
      [6, 1, 1],
      [12, 1, 1],
      [6, 6, 1],
      [12, 1, 6],
      [6, 10, 1],
    ]) {
      const all = here * boards;
      let said = 0;
      let slowest = 0;
      for (let ms = 0; ms < 5 * 3_600_000; said++) {
        const rest = restBetween(said, { all, here, tvs });
        slowest = Math.max(slowest, rest);
        ms += rest;
      }
      // After three minutes without a word the TV says that a group takes a break.
      expect(slowest).toBeLessThanOrEqual(150_000);
      // One board, and all of them, stay below the point where pictures end.
      const reads = 1 + tvs;
      expect(said * here).toBeLessThan(BUDGET.writes * STOP_PICTURES * ONE_BOARD);
      expect(said * here * reads).toBeLessThan(BUDGET.reads * STOP_PICTURES * ONE_BOARD);
      expect(said * all).toBeLessThan(BUDGET.writes * STOP_PICTURES);
      expect(said * all * reads).toBeLessThan(BUDGET.reads * STOP_PICTURES);
    }
    // And a small camp is quick.
    expect(restBetween(0, { all: 2, here: 2, tvs: 1 })).toBe(8000);
    expect(restBetween(MOST_SAID, { all: 1, here: 1, tvs: 1 })).toBe(600_000);
  });
});
