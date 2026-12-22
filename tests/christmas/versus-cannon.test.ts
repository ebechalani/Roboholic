/** Snowball Cannon in a challenge: the same levels and the same wind for every team. */
import { describe, expect, it } from 'vitest';
import { CANNON_LEVELS, MISS_REST, VERSUS_FIRST, shoot, versusLevels, versusPoints } from '@/lib/christmas/cannon';
import { seededRng } from '@/lib/christmas/rng';

const winds = (skill: number, seed: number) => versusLevels(skill, seededRng(seed)).map((l) => l.wind);

describe('Snowball Cannon in a challenge', () => {
  it('the same seed gives every team the same levels and the same wind', () => {
    for (const skill of [0, 1, 2]) {
      expect(versusLevels(skill, seededRng(2026))).toEqual(versusLevels(skill, seededRng(2026)));
      // Whoever comes late starts with the first ones of the others.
      expect(versusLevels(skill, seededRng(2026), 5)).toEqual(versusLevels(skill, seededRng(2026)).slice(0, 5));
    }
  });

  it('another seed gives another wind, so nobody knows the aim by heart', () => {
    for (const skill of [0, 1, 2]) {
      const all = new Set(Array.from({ length: 40 }, (_, seed) => winds(skill, seed + 1).slice(0, 4).join(' ')));
      expect(all.size).toBeGreaterThan(30);
      // The very first level too.
      expect(new Set(Array.from({ length: 40 }, (_, seed) => winds(skill, seed + 1)[0])).size).toBeGreaterThan(4);
    }
  });

  it.each([
    [0, 'easy', [1, 2, 3, 4, 5, 6, 1, 2]],
    [1, 'medium', [3, 4, 5, 6, 3, 4, 5, 6]],
    [2, 'hard', [5, 6, 5, 6, 5, 6, 5, 6]],
  ] as const)('level %i (%s) starts at its own level, goes on to the last one and then round again', (skill, _name, order) => {
    const plan = versusLevels(skill, seededRng(7));
    expect(plan[0].n).toBe(VERSUS_FIRST[skill]);
    expect(plan.slice(0, order.length).map((l) => l.n + 1)).toEqual(order);
    // Enough of them for the longest round: nobody clears a level in less than a few seconds.
    expect(plan.length).toBeGreaterThanOrEqual(40);
  });

  it('an easy start is easier than a hard one, and a level that nobody knows is the middle one', () => {
    expect(VERSUS_FIRST).toHaveLength(3);
    expect(VERSUS_FIRST[0]).toBeLessThan(VERSUS_FIRST[1]);
    expect(VERSUS_FIRST[1]).toBeLessThan(VERSUS_FIRST[2]);
    for (const first of VERSUS_FIRST) expect(CANNON_LEVELS[first]).toBeDefined();
    expect(versusLevels(9, seededRng(3))).toEqual(versusLevels(1, seededRng(3)));
  });

  it('only the wind is new: the coal, the ice and the words are those of the game', () => {
    for (let seed = 1; seed <= 30; seed++) {
      for (const { n, wind, ...rest } of versusLevels(seed % 3, seededRng(seed))) {
        const { wind: own, ...level } = CANNON_LEVELS[n];
        expect(rest).toEqual(level);
        // There always is some, in steps that a child can feel, and never a hurricane.
        expect(Math.abs(wind)).toBeGreaterThanOrEqual(20);
        expect(Math.abs(wind)).toBeLessThanOrEqual(90);
        expect(Math.abs(wind) % 5).toBe(0);
        // The hint of a level with a wind of its own speaks of where it comes from.
        if (own !== 0) expect(Math.sign(wind)).toBe(Math.sign(own));
      }
    }
  });

  it('the wind comes from both sides where the hint allows it, and gets stronger with the levels', () => {
    const seen = new Map<number, number[]>();
    for (let seed = 1; seed <= 60; seed++) for (const l of versusLevels(0, seededRng(seed), 12)) seen.set(l.n, [...(seen.get(l.n) ?? []), l.wind]);
    expect(seen.size).toBe(CANNON_LEVELS.length);
    for (const [n, all] of Array.from(seen)) {
      if (CANNON_LEVELS[n].wind === 0) {
        expect(all.some((w) => w < 0), `level ${n + 1}`).toBe(true);
        expect(all.some((w) => w > 0), `level ${n + 1}`).toBe(true);
      }
    }
    const strongest = (n: number) => Math.max(...seen.get(n)!.map(Math.abs));
    expect(strongest(0)).toBeLessThan(strongest(2));
    expect(strongest(2)).toBeLessThan(strongest(4));
  });

  it('with every wind that can come, every piece of coal can be hit with several aims of the dials', () => {
    const all = new Map<string, (typeof CANNON_LEVELS)[number]>();
    for (let seed = 1; seed <= 150; seed++) for (const l of versusLevels(0, seededRng(seed))) all.set(`${l.n} ${l.wind}`, l);
    // Six levels, and about ten winds for each of them.
    expect(all.size).toBeGreaterThan(50);
    for (const [name, level] of Array.from(all)) {
      const ways = level.coal.map(() => 0);
      // What the sliders can set: 5 to 85 degrees, 35 to 100 per cent.
      for (let angle = 5; angle <= 85; angle += 2) {
        for (let power = 35; power <= 100; power += 2) {
          const { hit } = shoot(level, angle, power);
          if (hit !== null) ways[hit]++;
        }
      }
      for (const w of ways) expect(w, name).toBeGreaterThan(12);
    }
  });

  it('100 points for every piece of coal, and 50 more for every level that is cleared', () => {
    expect(versusPoints(0, 0)).toBe(0);
    expect(versusPoints(1, 0)).toBe(100);
    expect(versusPoints(1, 1)).toBe(150);
    expect(versusPoints(3, 1)).toBe(350);
    // The whole game once: eleven pieces in six levels.
    const coal = CANNON_LEVELS.reduce((sum, l) => sum + l.coal.length, 0);
    expect(versusPoints(coal, CANNON_LEVELS.length)).toBe(coal * 100 + 300);
    // More is better, whatever comes first.
    expect(versusPoints(2, 0)).toBeGreaterThan(versusPoints(1, 1));
    expect(versusPoints(2, 1)).toBeGreaterThan(versusPoints(2, 0));
    // The TV takes whole numbers up to 99999.
    expect(versusPoints(5000, 5000)).toBe(99_999);
    expect(Number.isInteger(versusPoints(7, 3))).toBe(true);
  });

  it('a miss costs a moment, but less than a flight', () => {
    expect(MISS_REST).toBeGreaterThan(0);
    expect(MISS_REST).toBeLessThanOrEqual(1);
  });
});
