/** Present Tower in a challenge: the same game for every team, and ten points for every present of the highest tower. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEVELS, MOST_SCORE } from '@/lib/christmas/challenge';
import { seededRng } from '@/lib/christmas/rng';
import { TOWER_LEVELS, VERSUS_TOWER, drop, newTower, slideX, towerHeight, towerPoints, type TowerLevel, type TowerState } from '@/lib/christmas/tower';

const SECONDS = 75;

/**
 * One challenge as the page plays it, 60 pictures a second: a tap counts 400
 * or 250 ms after a present came, and 1.5 s after a fall the next tower comes
 * by itself. `taps`: whether the team taps now, with the present at `x`.
 */
function challenge(level: TowerLevel, taps: (x: number, s: TowerState, now: number) => boolean) {
  const dt = 1 / 60;
  let s = newTower(level);
  let t = 0;
  let best = 0;
  let wait = 0;
  const towers: TowerState[] = [];
  const points: number[] = [];
  for (let now = 0; now < SECONDS; now += dt) {
    if (wait > 0) {
      wait -= dt;
      if (wait <= 0) s = newTower(level);
    } else {
      t += dt;
      const x = slideX(level, s, t);
      if (t >= (s.boxes.length === 1 ? 0.4 : 0.25) && taps(x, s, now)) {
        s = drop(level, s, x);
        t = 0;
        if (s.over) {
          towers.push(s);
          best = Math.max(best, towerHeight(s));
          wait = 1.5;
        }
      }
    }
    points.push(towerPoints(best, s));
  }
  return { towers: [...towers, s], points, last: points[points.length - 1] };
}

/** A team that taps when it feels like it. */
const moody = (seed: number) => {
  const rng = seededRng(seed);
  return () => rng() < 0.03;
};
/** A team that looks: it lets go when the present is at most `off` beside the tower. */
const careful = (off: number) => (x: number, s: TowerState) => Math.abs(x - s.boxes[s.boxes.length - 1].x) <= off;
/** A team that only hammers on the glass, every `every` seconds. */
const hammer = (every: number) => {
  let last = -1;
  return (_x: number, _s: TowerState, now: number) => {
    if (now - last < every) return false;
    last = now;
    return true;
  };
};

afterEach(() => vi.restoreAllMocks());

describe('Present Tower in a challenge', () => {
  it('has a tower for every level, and it never gets easier', () => {
    expect(VERSUS_TOWER).toHaveLength(LEVELS.length);
    const rules = LEVELS.map((l) => TOWER_LEVELS[VERSUS_TOWER[l.level]]);
    for (const r of rules) expect(r).toBeDefined();
    for (let i = 1; i < rules.length; i++) {
      expect(rules[i].speed).toBeGreaterThanOrEqual(rules[i - 1].speed);
      expect(rules[i].width).toBeLessThanOrEqual(rules[i - 1].width);
      expect(rules[i].near).toBeLessThanOrEqual(rules[i - 1].near);
    }
    // The small ones get the calm tower, the big ones the quick one.
    expect(VERSUS_TOWER[0]).toBe('calm');
    expect(VERSUS_TOWER[2]).toBe('quick');
  });

  it.each(LEVELS.map((l) => l.level))('level %i: nothing in it is luck, so every tablet has the same game', (n) => {
    const level = VERSUS_TOWER[n];
    const luck = vi.spyOn(Math, 'random');
    // Two teams with the same fingers build the same towers, present for present.
    const one = challenge(level, moody(7));
    const two = challenge(level, moody(7));
    expect(two).toEqual(one);
    expect(one.towers.length).toBeGreaterThan(3);
    // Other fingers, other towers.
    expect(challenge(level, moody(8)).towers).not.toEqual(one.towers);
    expect(luck).not.toHaveBeenCalled();
  });

  it('gives ten points for every present of the highest tower', () => {
    let s = newTower('calm');
    expect(towerPoints(0, s)).toBe(0);
    // The tower that is growing counts at once.
    for (let i = 1; i <= 4; i++) {
      s = drop('calm', s, s.boxes[s.boxes.length - 1].x);
      expect(towerPoints(0, s)).toBe(10 * i);
    }
    // A lower tower after a higher one changes nothing, a higher one does.
    expect(towerPoints(7, s)).toBe(70);
    expect(towerPoints(3, s)).toBe(40);
    // A miss takes nothing away, and neither does a new start.
    const fallen = drop('calm', { ...s, boxes: s.boxes.map((b) => ({ x: b.x, w: 20 })) }, 0);
    expect(fallen.over).toBe(true);
    expect(towerPoints(0, fallen)).toBe(40);
    expect(towerPoints(4, newTower('calm'))).toBe(40);
  });

  it.each(LEVELS.map((l) => l.level))('level %i: the points never go down, and they are whole numbers that the TV takes', (n) => {
    for (const seed of [1, 2, 3]) {
      const { towers, points, last } = challenge(VERSUS_TOWER[n], moody(seed));
      expect(points[0]).toBe(0);
      for (let i = 1; i < points.length; i++) expect(points[i]).toBeGreaterThanOrEqual(points[i - 1]);
      for (const p of points) expect(Number.isInteger(p) && p >= 0 && p <= MOST_SCORE).toBe(true);
      expect(last).toBe(10 * Math.max(...towers.map(towerHeight)));
      expect(last).toBeGreaterThan(0);
    }
  });

  it.each(LEVELS.map((l) => l.level))('level %i: who looks wins, and who only hammers does not', (n) => {
    const level = VERSUS_TOWER[n];
    // Fast fingers without eyes: the present is still at the wall, so the tower is over after two or three.
    const hammered = [0.05, 0.1, 0.15, 0.2, 0.3, 0.5].map((every) => challenge(level, hammer(every)).last);
    expect(Math.max(...hammered)).toBeLessThanOrEqual(30);
    // A team that is a little beside the tower every time still gets much higher.
    const good = challenge(level, careful(TOWER_LEVELS[level].near + 6)).last;
    expect(good).toBeGreaterThanOrEqual(3 * Math.max(...hammered));
    // And the better the eye, the higher the tower. Even a machine stays far below the most that the TV can count.
    const best = challenge(level, careful(TOWER_LEVELS[level].near)).last;
    expect(best).toBeGreaterThan(good);
    expect(best).toBeLessThan(MOST_SCORE / 10);
  });
});
