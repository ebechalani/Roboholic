/** The rules of a challenge on the live TV: one game for all groups, and who has won it. */
import { describe, expect, it } from 'vitest';
import { LAST_WORD, LEAD_IN, MOST_SCORE, PRIZES, SHOWN_AFTER, VERSUS, medal, phaseEnds, phaseOf, placeName, prizes, rank, readChallenge, readLevel, readRanks, saysMore, stampOf, versusOf, type Challenge } from '@/lib/christmas/challenge';
import { GAMES } from '@/lib/christmas/games';

const T = 1_766_400_000_000;
const one = (more: Partial<Challenge> = {}): Challenge => ({ n: T, game: 'catcher', seed: 7, level: 1, starts: T + LEAD_IN, ends: T + LEAD_IN + 60_000, result: null, off: false, ...more });

describe('the games of a challenge', () => {
  it('are games of the camp, each of them once, with a time that a room can wait for', () => {
    expect(VERSUS.length).toBeGreaterThan(0);
    expect(new Set(VERSUS.map((v) => v.game)).size).toBe(VERSUS.length);
    for (const v of VERSUS) {
      expect(GAMES.some((g) => g.id === v.game)).toBe(true);
      expect(v.seconds).toBeGreaterThanOrEqual(20);
      expect(v.seconds).toBeLessThanOrEqual(180);
      expect(v.how.length).toBeGreaterThan(10);
      expect(v.how.length).toBeLessThanOrEqual(80);
    }
    expect(versusOf('catcher')?.game).toBe('catcher');
    expect(versusOf('wheel')).toBeUndefined();
    expect(versusOf(null)).toBeUndefined();
  });

  it('leave the children time to look up before GO', () => {
    expect(LEAD_IN).toBeGreaterThanOrEqual(6000);
    expect(LAST_WORD).toBeGreaterThanOrEqual(3000);
  });
});

describe('a note from the database', () => {
  it('is read as it was written', () => {
    const c = one();
    expect(readChallenge({ kind: 'challenge', ...c, at: T })).toEqual(c);
    const done = one({ result: [{ group: 'gold', score: 31, stars: 3 }, { group: 'red', score: 12, stars: 2 }] });
    expect(readChallenge(done)).toEqual(done);
  });

  it('is nothing when it makes no sense', () => {
    expect(readChallenge(undefined)).toBeNull();
    expect(readChallenge('challenge')).toBeNull();
    expect(readChallenge({})).toBeNull();
    // A game that is no challenge, or no game at all.
    expect(readChallenge(one({ game: 'wheel' }))).toBeNull();
    expect(readChallenge({ ...one(), game: 'hack' })).toBeNull();
    // Times that nobody can play.
    expect(readChallenge(one({ ends: T }))).toBeNull();
    expect(readChallenge(one({ ends: T + 3_600_000 }))).toBeNull();
    expect(readChallenge({ ...one(), starts: 'now' })).toBeNull();
    expect(readChallenge(one({ seed: 0 }))).toBeNull();
    expect(readChallenge(one({ n: 0 }))).toBeNull();
  });

  it('takes nothing on trust', () => {
    const c = readChallenge({ ...one(), level: 9, off: 'yes', seed: 2 ** 40, result: [{ group: 'gold', score: 5, stars: 99 }, { group: 'nobody', score: 9 }, { group: 'gold', score: 1 }, 'x'] })!;
    expect(c.level).toBe(1);
    expect(c.off).toBe(false);
    expect(c.seed).toBe(2 ** 31 - 1);
    // The stars follow from the order: nobody can write more of them into the note.
    expect(c.result).toEqual([{ group: 'gold', score: 5, stars: 3 }]);
    expect(readLevel(0)).toBe(0);
    expect(readLevel(2)).toBe(2);
    expect(readLevel('2')).toBe(1);
  });

  it('has a stamp that changes whenever it does', () => {
    const c = one();
    expect(stampOf(null)).toBe('');
    expect(stampOf(c)).toBe(stampOf({ ...c }));
    for (const next of [one({ n: T + 1 }), one({ off: true }), one({ result: [] }), one({ ends: c.ends - 1 })]) expect(stampOf(next)).not.toBe(stampOf(c));
  });
});

describe('a note that this TV knows already', () => {
  it('is not taken back by an older picture of the database', () => {
    const c = one();
    expect(saysMore(c, null)).toBe(true);
    expect(saysMore(null, c)).toBe(false);
    expect(saysMore(null, null)).toBe(false);
    expect(saysMore(c, { ...c })).toBe(false);
    expect(saysMore(one({ n: T + 5 }), c)).toBe(true);
    expect(saysMore(c, one({ n: T + 5 }))).toBe(false);
    expect(saysMore(one({ result: [] }), c)).toBe(true);
    expect(saysMore(one({ off: true }), c)).toBe(true);
    expect(saysMore(c, one({ off: true }))).toBe(false);
    // A new challenge counts more than the end of the one before.
    expect(saysMore(one({ result: [] }), one({ n: T + 5 }))).toBe(false);
  });
});

describe('the phases', () => {
  const c = one();
  it('are the countdown, the game and the end', () => {
    expect(phaseOf(c, T)).toBe('soon');
    expect(phaseOf(c, c.starts - 1)).toBe('soon');
    expect(phaseOf(c, c.starts)).toBe('go');
    expect(phaseOf(c, c.ends - 1)).toBe('go');
    expect(phaseOf(c, c.ends)).toBe('over');
    expect(phaseOf(c, c.ends + SHOWN_AFTER - 1)).toBe('over');
    expect(phaseOf(c, c.ends + SHOWN_AFTER)).toBe('gone');
    // Yesterday's challenge of a board that is still open.
    expect(phaseOf(c, T + 86_400_000)).toBe('gone');
  });

  it('end at once when the TV has said who won', () => {
    const early = one({ result: [], ends: c.starts + 20_000 });
    expect(phaseOf(early, c.starts + 20_001)).toBe('over');
    // Also on a screen whose clock is behind.
    expect(phaseOf(early, c.starts + 10_000)).toBe('over');
    expect(phaseOf(early, T)).toBe('over');
  });

  it('are short when the coach stopped it', () => {
    const off = one({ off: true, ends: c.starts + 5000 });
    expect(phaseOf(off, c.starts + 6000)).toBe('over');
    expect(phaseOf(off, c.starts + 5000 + 5000)).toBe('gone');
  });

  it('know when they end by themselves', () => {
    expect(phaseEnds(c, 'soon')).toBe(c.starts);
    expect(phaseEnds(c, 'go')).toBe(c.ends);
    expect(phaseEnds(c, 'over')).toBe(c.ends + SHOWN_AFTER);
    expect(phaseEnds(c, 'gone')).toBe(Infinity);
    for (const phase of ['soon', 'go', 'over'] as const) expect(phaseOf(c, phaseEnds(c, phase))).not.toBe(phase);
  });
});

describe('who is in front', () => {
  it('is who has more points, and with the same points who had them first', () => {
    const order = rank([
      { group: 'red', score: 5, at: 30 },
      { group: 'green', score: 9, at: 50 },
      { group: 'gold', score: 5, at: 10 },
      { group: 'blue', score: 0, at: 1 },
    ]);
    expect(order.map((e) => e.group)).toEqual(['green', 'gold', 'red']);
  });

  it('wins three, two and one stars; a fourth wins none', () => {
    expect(PRIZES).toEqual([3, 2, 1]);
    const places = prizes([
      { group: 'green', score: 9 },
      { group: 'gold', score: 5 },
      { group: 'red', score: 5 },
      { group: 'pink', score: 1 },
    ]);
    expect(places.map((p) => p.stars)).toEqual([3, 2, 1, 0]);
    expect(prizes([])).toEqual([]);
  });

  it('is only said about groups that exist and have points', () => {
    expect(readRanks('gold')).toEqual([]);
    expect(readRanks([{ group: 'gold', score: 4.4 }, { group: 'gold', score: 9 }, { group: 'x', score: 3 }, { group: 'red', score: 0 }, { group: 'blue', score: -3 }, null, { group: 'pink', score: 1e12 }])).toEqual([
      { group: 'gold', score: 4 },
      { group: 'pink', score: MOST_SCORE },
    ]);
    // Twelve groups are all there are.
    expect(readRanks(Array.from({ length: 500 }, () => ({ group: 'red', score: 1 }))).length).toBe(1);
  });

  it('has a name for every place', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(placeName)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']);
    expect([1, 2, 3, 4].map(medal)).toEqual(['🥇', '🥈', '🥉', '']);
  });
});
