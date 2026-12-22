import { describe, expect, it } from 'vitest';
import { LEVELS, MOST_SCORE, versusOf } from '@/lib/christmas/challenge';
import { QUESTIONS, VERSUS_ANSWER, VERSUS_SHOWN, drawQuiz, drawVersusQuiz, versusLength, versusNow, versusPoints, versusScore, type QuizLevel, type VersusPick } from '@/lib/christmas/quiz';
import { seededRng } from '@/lib/christmas/rng';

const WINDOW = (VERSUS_ANSWER + VERSUS_SHOWN) * 1000;
const draw = (seed: number, level: 0 | 1 | 2, length = 8) => drawVersusQuiz(level, seededRng(seed), length);
const levelOf = (q: string) => (Object.keys(QUESTIONS) as QuizLevel[]).find((l) => QUESTIONS[l].some((x) => x.q === q));

describe('The quiz in a challenge: the questions', () => {
  it('are the same for every team with the same seed, answers and all', () => {
    for (const { level } of LEVELS) {
      for (const seed of [1, 77, 1_766_400_000, 2 ** 31 - 1]) expect(draw(seed, level)).toEqual(draw(seed, level));
    }
  });

  it('are other ones with another seed', () => {
    for (const { level } of LEVELS) {
      const all = new Set(Array.from({ length: 30 }, (_, i) => draw(1000 + i, level).map((a) => `${a.question.q} ${a.right}`).join()));
      expect(all.size).toBe(30);
    }
  });

  it('come from the little ones, the juniors, or the explorers and then the engineers', () => {
    for (let seed = 1; seed <= 20; seed++) {
      expect(draw(seed, 0).map((a) => levelOf(a.question.q))).toEqual(Array(8).fill('little'));
      expect(draw(seed, 1).map((a) => levelOf(a.question.q))).toEqual(Array(8).fill('junior'));
      expect(draw(seed, 2).map((a) => levelOf(a.question.q))).toEqual([...Array(4).fill('explorer'), ...Array(4).fill('engineer')]);
      // With an odd number the easier level has one more.
      expect(draw(seed, 2, 7).map((a) => levelOf(a.question.q))).toEqual([...Array(4).fill('explorer'), ...Array(3).fill('engineer')]);
      expect(draw(seed, 2, 1).map((a) => levelOf(a.question.q))).toEqual(['explorer']);
    }
  });

  it('are all different, as many as asked for, and each knows its right answer', () => {
    for (const { level } of LEVELS) {
      const places = new Set<number>();
      for (let seed = 1; seed <= 40; seed++) {
        for (const length of [1, 6, 8, 9]) {
          const quiz = draw(seed, level, length);
          expect(quiz).toHaveLength(length);
          expect(new Set(quiz.map((a) => a.question.q)).size).toBe(length);
          for (const a of quiz) {
            expect(a.answers[a.right]).toBe(a.question.answers[0]);
            expect([...a.answers].sort()).toEqual([...a.question.answers].sort());
            places.add(a.right);
          }
        }
      }
      // The right answer is not always in the same place.
      expect(places.size).toBe(level === 0 ? 3 : 4);
    }
  });

  it('a very long round gets no more questions than there are', () => {
    expect(draw(3, 0, 40)).toHaveLength(16);
    expect(draw(3, 1, 40)).toHaveLength(16);
    expect(draw(3, 2, 40)).toHaveLength(32);
    expect(new Set(draw(3, 2, 40).map((a) => a.question.q)).size).toBe(32);
  });

  it('with one level it is the draw of the normal game, which is as it was', () => {
    expect(draw(9, 0)).toEqual(drawQuiz('little', seededRng(9), 8));
    expect(draw(9, 1, 5)).toEqual(drawQuiz('junior', seededRng(9), 5));
    expect(drawQuiz('junior', seededRng(9))).toHaveLength(10);
  });
});

describe('The quiz in a challenge: the clock', () => {
  it('gives every question 16 seconds to answer and shows the answer for 4', () => {
    expect([VERSUS_ANSWER, VERSUS_SHOWN]).toEqual([16, 4]);
  });

  it('so many whole questions fit into a round', () => {
    expect(versusLength(120)).toBe(6);
    expect(versusLength(160)).toBe(8);
    expect(versusLength(179)).toBe(8);
    expect(versusLength(20)).toBe(1);
    // Never none at all.
    expect(versusLength(5)).toBe(1);
  });

  it('the round of the list has room for five whole questions at least, and the level has that many', () => {
    const length = versusLength(versusOf('quiz')!.seconds);
    expect(length).toBeGreaterThanOrEqual(5);
    expect(length).toBeLessThanOrEqual(16);
  });

  it('says which question is on, and how long there is to answer', () => {
    expect(versusNow(0, 8)).toEqual({ k: 0, shown: false, left: 16_000 });
    expect(versusNow(4000, 8)).toEqual({ k: 0, shown: false, left: 12_000 });
    expect(versusNow(15_999, 8)).toEqual({ k: 0, shown: false, left: 1 });
    expect(versusNow(16_000, 8)).toEqual({ k: 0, shown: true, left: 0 });
    expect(versusNow(19_999, 8)).toEqual({ k: 0, shown: true, left: 0 });
    expect(versusNow(20_000, 8)).toEqual({ k: 1, shown: false, left: 16_000 });
    // A tablet that comes late is in the middle of it.
    expect(versusNow(7 * WINDOW + 5500, 8)).toEqual({ k: 7, shown: false, left: 10_500 });
    expect(versusNow(7 * WINDOW + 17_000, 8)).toEqual({ k: 7, shown: true, left: 0 });
  });

  it('before GO the first question waits, after the last one all are over', () => {
    expect(versusNow(-3000, 8)).toEqual({ k: 0, shown: false, left: 16_000 });
    expect(versusNow(8 * WINDOW, 8)).toEqual({ k: 8, shown: true, left: 0 });
    expect(versusNow(8 * WINDOW + 99_000, 8)).toEqual({ k: 8, shown: true, left: 0 });
    expect(versusNow(Infinity, 8)).toEqual({ k: 8, shown: true, left: 0 });
  });

  it('every tablet is at the same place at the same moment, whenever it looks', () => {
    for (let ms = 0; ms <= 8 * WINDOW; ms += 137) {
      const { k, shown, left } = versusNow(ms, 8);
      expect(k).toBe(Math.min(8, Math.floor(ms / WINDOW)));
      if (k < 8) expect(left).toBe(Math.max(0, k * WINDOW + 16_000 - ms));
      expect(shown).toBe(left === 0);
    }
  });
});

describe('The quiz in a challenge: the points', () => {
  it('100 for a right answer, and up to 50 more for a quick one', () => {
    expect(versusPoints(true, 16_000)).toBe(150);
    expect(versusPoints(true, 8000)).toBe(125);
    expect(versusPoints(true, 0)).toBe(100);
    // Whole numbers, and never more or less than that.
    expect(versusPoints(true, 5555)).toBe(117);
    expect(versusPoints(true, 99_000)).toBe(150);
    expect(versusPoints(true, -5)).toBe(100);
  });

  it('nothing for a wrong one, however quick: guessing does not pay', () => {
    expect(versusPoints(false, 16_000)).toBe(0);
    expect(versusPoints(false, 0)).toBe(0);
    // A right answer in the last moment is worth more than two wrong ones at once.
    expect(versusPoints(true, 1)).toBeGreaterThan(2 * versusPoints(false, 16_000));
  });

  it('an earlier right answer beats a later one', () => {
    for (let left = 1000; left <= 16_000; left += 1000) expect(versusPoints(true, left)).toBeGreaterThan(versusPoints(true, left - 1000));
  });

  const quiz = draw(42, 1);
  const good = (k: number, left: number): VersusPick => ({ choice: quiz[k].right, left });
  const wrong = (k: number, left: number): VersusPick => ({ choice: (quiz[k].right + 1) % quiz[k].answers.length, left });

  it('come only when the answer is on the screen: the TV must not give it away', () => {
    const picks = [good(0, 16_000)];
    expect(versusScore(quiz, picks, versusNow(500, 8))).toEqual({ points: 0, right: 0 });
    expect(versusScore(quiz, picks, versusNow(15_999, 8))).toEqual({ points: 0, right: 0 });
    expect(versusScore(quiz, picks, versusNow(16_000, 8))).toEqual({ points: 150, right: 1 });
    expect(versusScore(quiz, picks, versusNow(WINDOW + 3000, 8))).toEqual({ points: 150, right: 1 });
  });

  it('are the sum of all answers so far, and the questions without an answer count nothing', () => {
    // Right and quick, wrong, nothing, right in the last second, and one that is still open.
    const picks = [good(0, 16_000), wrong(1, 16_000), undefined, good(3, 800), good(4, 12_000)];
    expect(versusScore(quiz, picks, versusNow(4 * WINDOW + 4000, 8))).toEqual({ points: 150 + 103, right: 2 });
    expect(versusScore(quiz, picks, versusNow(4 * WINDOW + 16_000, 8))).toEqual({ points: 150 + 103 + 138, right: 3 });
    expect(versusScore(quiz, picks, versusNow(Infinity, 8))).toEqual({ points: 391, right: 3 });
    expect(versusScore(quiz, [], versusNow(Infinity, 8))).toEqual({ points: 0, right: 0 });
  });

  it('who knows everything at once has the most, and it fits on the TV', () => {
    const all = quiz.map((_, k) => good(k, 16_000));
    expect(versusScore(quiz, all, versusNow(Infinity, 8))).toEqual({ points: 1200, right: 8 });
    const long = draw(42, 2, 32);
    expect(versusScore(long, long.map((a) => ({ choice: a.right, left: 16_000 })), versusNow(Infinity, 32)).points).toBeLessThanOrEqual(MOST_SCORE);
  });

  it('a team that only guesses stays far behind one that knows', () => {
    // Always the first answer, at once, in many quizzes.
    let guessed = 0;
    let known = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const q = draw(seed, 1);
      guessed += versusScore(q, q.map(() => ({ choice: 0, left: 16_000 })), versusNow(Infinity, 8)).points;
      // The team that knows takes half the time for every answer.
      known += versusScore(q, q.map((a) => ({ choice: a.right, left: 8000 })), versusNow(Infinity, 8)).points;
    }
    expect(guessed).toBeLessThan(known / 2);
  });
});
