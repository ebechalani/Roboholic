import { describe, expect, it } from 'vitest';
import { FIELD, POINTS, ROUND_SECONDS, SLEIGH, SPEEDS, newCatcher, stepCatcher, type CatcherState, type Speed } from '@/lib/christmas/catcher';
import { AGES, GAMES, gameById, isChristmasSeason } from '@/lib/christmas/games';
import { ROUNDS, makeRound } from '@/lib/christmas/patterns';
import { PICTURES, makeBingoCards, makeMemoryDeck } from '@/lib/christmas/pictures';
import { PLANS, TONIGHT, planClock, planMinutes } from '@/lib/christmas/plan';
import { QUESTIONS, QUIZ_LENGTH, QUIZ_LEVELS, drawQuiz, type QuizLevel } from '@/lib/christmas/quiz';
import { seededRng, shuffled } from '@/lib/christmas/rng';
import { ALL_LESSONS } from '@/lib/curricula';

describe('the games list', () => {
  it('has unique ids and something for every age', () => {
    expect(new Set(GAMES.map((g) => g.id)).size).toBe(GAMES.length);
    for (const age of AGES) expect(GAMES.filter((g) => g.ages.includes(age.id)).length, age.id).toBeGreaterThanOrEqual(4);
    expect(gameById('quiz')?.title).toBe('Christmas Quiz Show');
    expect(gameById('nope')).toBeUndefined();
  });

  it('shows the seasonal links from 1 December to 10 January only', () => {
    expect(isChristmasSeason(new Date(2026, 10, 30))).toBe(false);
    expect(isChristmasSeason(new Date(2026, 11, 1))).toBe(true);
    expect(isChristmasSeason(new Date(2026, 11, 23))).toBe(true);
    expect(isChristmasSeason(new Date(2027, 0, 10))).toBe(true);
    expect(isChristmasSeason(new Date(2027, 0, 11))).toBe(false);
  });
});

describe('Follow the Lights', () => {
  const periodic = (bulbs: readonly string[], p: number) => bulbs.every((b, i) => i < p || b === bulbs[i - p]);

  it('always has exactly one bulb that fits, in every round', () => {
    const wrong: string[] = [];
    for (let seed = 1; seed <= 300; seed++) {
      const rng = seededRng(seed);
      for (let n = 0; n < ROUNDS; n++) {
        const round = makeRound(n, rng);
        const unit = [2, 3].find((p) => periodic(round.bulbs, p)) ?? 99;
        const fits = round.choices.filter((c) => periodic(round.bulbs.map((b, i) => (i === round.missing ? c : b)), unit));
        const fine =
          round.choices.length === 3 &&
          new Set(round.choices).size === 3 &&
          fits.length === 1 &&
          fits[0] === round.bulbs[round.missing] &&
          // Two whole turns of the pattern can be seen, and the string fits on a phone.
          round.bulbs.length - 1 >= unit * 2 &&
          round.bulbs.length <= 9;
        if (!fine) wrong.push(`seed ${seed} round ${n}: ${JSON.stringify(round)}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('the picture cards', () => {
  it('has 24 different pictures', () => {
    expect(PICTURES).toHaveLength(24);
    expect(new Set(PICTURES.map((p) => p.id)).size).toBe(24);
    expect(new Set(PICTURES.map((p) => p.emoji)).size).toBe(24);
  });

  it.each([3, 4] as const)('makes 40 different %i × %i bingo cards without a double picture', (size) => {
    const cards = makeBingoCards(40, size, seededRng(7));
    expect(cards).toHaveLength(40);
    const sets = cards.map((c) => c.map((p) => p.id).sort().join());
    expect(new Set(sets).size).toBe(40);
    for (const c of cards) expect(new Set(c.map((p) => p.id)).size).toBe(size * size);
  });

  it('makes a memory deck of pairs', () => {
    for (const pairs of [6, 8, 10]) {
      const deck = makeMemoryDeck(pairs, seededRng(pairs));
      expect(deck).toHaveLength(pairs * 2);
      expect(new Set(deck.map((c) => c.key)).size).toBe(pairs * 2);
      expect(new Set(deck.map((c) => c.picture.id)).size).toBe(pairs);
    }
  });

  it('shuffles without losing anything', () => {
    const items = Array.from({ length: 50 }, (_, i) => i);
    const out = shuffled(seededRng(3), items);
    expect(out).not.toEqual(items);
    expect([...out].sort((a, b) => a - b)).toEqual(items);
  });
});

describe('Gift Catcher', () => {
  const still = { dir: 0, target: null } as const;

  /** Play a whole round at 60 pictures a second; `aim` says where to steer. */
  function play(speed: Speed, seed: number, aim: (s: CatcherState) => number | null): CatcherState {
    const rng = seededRng(seed);
    let s = newCatcher();
    let left: number = FIELD.w;
    let right = 0;
    let lowest = 0;
    for (let i = 0; i < 60 * (ROUND_SECONDS + 5) && !s.over; i++) {
      s = stepCatcher(s, SPEEDS[speed], 1 / 60, { dir: 0, target: aim(s) }, rng);
      left = Math.min(left, s.x);
      right = Math.max(right, s.x);
      lowest = Math.min(lowest, s.score);
    }
    // At no moment did the sleigh leave the field or the score go below zero.
    expect(left).toBeGreaterThanOrEqual(SLEIGH.half);
    expect(right).toBeLessThanOrEqual(FIELD.w - SLEIGH.half);
    expect(lowest).toBe(0);
    return s;
  }
  /** A sensible player: go for the lowest good thing, ignore coal. */
  const good = (s: CatcherState) => {
    const wanted = s.things.filter((t) => t.kind !== 'coal' && t.y < SLEIGH.y).sort((a, b) => b.y - a.y)[0];
    return wanted ? wanted.x : null;
  };

  it.each(['gentle', 'fast', 'storm'] as const)('%s: ends after a minute, and playing beats standing still', (speed) => {
    let played = 0;
    let stood = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = play(speed, seed, good);
      expect(s.over).toBe(true);
      expect(s.t).toBeGreaterThanOrEqual(ROUND_SECONDS);
      played += s.score;
      stood += play(speed, seed, () => null).score;
    }
    expect(played / 6).toBeGreaterThan(20);
    expect(played).toBeGreaterThan(stood * 2);
  });

  it('counts what was caught', () => {
    const catching = (kind: 'gift' | 'star' | 'coal', score: number) =>
      stepCatcher(
        { ...newCatcher(), score, wait: 99, things: [{ id: 1, kind, x: FIELD.w / 2, y: SLEIGH.y - 1, vy: 200 }] },
        SPEEDS.gentle,
        1 / 60,
        still,
        seededRng(1),
      );
    expect(catching('gift', 4)).toMatchObject({ score: 4 + POINTS.gift, gifts: 1, things: [] });
    expect(catching('star', 4)).toMatchObject({ score: 4 + POINTS.star, stars: 1 });
    expect(catching('coal', 4)).toMatchObject({ score: 4 + POINTS.coal, coal: 1 });
    expect(catching('coal', 1).score).toBe(0);
    expect(catching('gift', 0).caught).toEqual([{ kind: 'gift', x: FIELD.w / 2 }]);
  });

  it('misses what falls beside the sleigh', () => {
    const s = stepCatcher(
      { ...newCatcher(), wait: 99, things: [{ id: 1, kind: 'gift', x: FIELD.w / 2 + SLEIGH.half + 5, y: SLEIGH.y - 1, vy: 200 }] },
      SPEEDS.gentle,
      1 / 60,
      still,
      seededRng(1),
    );
    expect(s.score).toBe(0);
    expect(s.things).toHaveLength(1);
  });

  it('steers with the keys and with a finger at the same speed', () => {
    const keys = stepCatcher(newCatcher(), SPEEDS.gentle, 0.1, { dir: 1, target: null }, seededRng(1));
    const finger = stepCatcher(newCatcher(), SPEEDS.gentle, 0.1, { dir: 0, target: FIELD.w }, seededRng(1));
    expect(finger.x).toBeCloseTo(keys.x, 5);
    const near = stepCatcher(newCatcher(), SPEEDS.gentle, 0.1, { dir: 0, target: FIELD.w / 2 + 3 }, seededRng(1));
    expect(near.x).toBeCloseTo(FIELD.w / 2 + 3, 5);
  });
});

describe('the quiz', () => {
  const levels = Object.keys(QUESTIONS) as QuizLevel[];

  it('has 64 questions, 16 at each level', () => {
    expect(levels.sort()).toEqual(Object.keys(QUIZ_LEVELS).sort());
    for (const l of levels) expect(QUESTIONS[l], l).toHaveLength(16);
    const all = levels.flatMap((l) => QUESTIONS[l].map((q) => q.q));
    expect(new Set(all).size).toBe(64);
  });

  it('has different answers and a fact for every question', () => {
    for (const l of levels) {
      for (const q of QUESTIONS[l]) {
        expect(q.answers.length, q.q).toBe(l === 'little' ? 3 : 4);
        expect(new Set(q.answers.map((a) => a.toLowerCase())).size, q.q).toBe(q.answers.length);
        expect(q.fact.length, q.q).toBeGreaterThan(8);
      }
    }
  });

  it('draws different questions and still knows the right answer after shuffling', () => {
    for (const l of levels) {
      const places = new Set<number>();
      for (let seed = 1; seed <= 40; seed++) {
        const game = drawQuiz(l, seededRng(seed));
        expect(game).toHaveLength(QUIZ_LENGTH);
        expect(new Set(game.map((g) => g.question.q)).size).toBe(QUIZ_LENGTH);
        for (const g of game) {
          expect(g.answers[g.right]).toBe(g.question.answers[0]);
          places.add(g.right);
        }
      }
      // The right answer is not always in the same place.
      expect(places.size).toBe(l === 'little' ? 3 : 4);
    }
  });

  it('gets the sums right', () => {
    // The answers that can be computed, computed.
    let gifts = 0;
    for (let day = 1; day <= 12; day++) for (let n = 1; n <= day; n++) gifts += n;
    expect(gifts).toBe(364);
    expect(parseInt('101', 2)).toBe(5);
    expect((0b1010 + 0b0110).toString(2)).toBe('10000');
    expect(1200 / 40).toBe(30);
    expect(90 / 1.5).toBe(60);
    expect(8 * 4).toBe(32);
  });
});

describe('the coach plan', () => {
  it('has a plan for every age group and one for all together', () => {
    expect(PLANS.map((p) => p.id)).toEqual([...AGES.map((a) => a.id), 'mixed']);
  });

  it.each(PLANS.map((p) => [p.id, p] as const))('%s: every activity is complete', (_id, plan) => {
    for (const a of plan.activities) {
      expect(a.steps.length, a.title).toBeGreaterThanOrEqual(2);
      expect(a.needs.length, a.title).toBeGreaterThanOrEqual(1);
      expect(a.minutes % 5, a.title).toBe(0);
      expect(a.goal.length, a.title).toBeGreaterThan(10);
      // Robots need a plan B.
      if (a.kind === 'robot') expect(a.without, a.title).toBeTruthy();
    }
    expect(plan.activities.filter((a) => a.kind === 'break')).toHaveLength(1);
    expect(planMinutes(plan)).toBeGreaterThanOrEqual(110);
    expect(planMinutes(plan)).toBeLessThanOrEqual(180);
  });

  it('only names games made for that age group', () => {
    for (const plan of PLANS) {
      for (const a of plan.activities) {
        if (!a.game) continue;
        const game = gameById(a.game);
        expect(game, a.title).toBeDefined();
        if (plan.id !== 'mixed') expect(game!.ages, `${plan.id} ${a.title}`).toContain(plan.id);
      }
    }
  });

  it('links to lessons that exist', () => {
    for (const plan of PLANS) for (const a of plan.activities) if (a.lesson) expect(ALL_LESSONS[a.lesson.id], a.lesson.id).toBeDefined();
  });

  it('works out the clock', () => {
    const plan = PLANS[0];
    const clock = planClock(plan, '09:30');
    expect(clock[0]).toEqual(['09:30', '09:45']);
    expect(clock).toHaveLength(plan.activities.length);
    for (let i = 1; i < clock.length; i++) expect(clock[i][0]).toBe(clock[i - 1][1]);
    expect(planClock(plan, '')[0][0]).toBe('09:00');
  });

  it('lists what to prepare', () => {
    expect(TONIGHT.map((t) => t.title)).toEqual(['Charge and test', 'Print', 'Buy or find', 'Ask the parents']);
  });
});
