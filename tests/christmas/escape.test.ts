/**
 * Solves every lock of the Locked Workshop from its puzzle alone, without
 * looking at the answer, and checks that there is exactly one solution.
 */
import { describe, expect, it } from 'vitest';
import { ROOMS, opens, tidyAnswer, walkFloor, type Lock, type Puzzle, type ShelfPuzzle, type SumsPuzzle } from '@/lib/christmas/escape';
import { HUNT_CARDS, HUNT_SHIFT, HUNT_WORD, shiftText } from '@/lib/christmas/hunt';

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
}

/** Every way to give the pictures whole numbers from 0 to 20 that makes all lines true. */
function solveSums(p: SumsPuzzle): string[] {
  const names = [...new Set(p.lines.flatMap((l) => l.terms))];
  const found: string[] = [];
  const values: Record<string, number> = {};
  const tryFrom = (i: number): void => {
    if (i === names.length) {
      if (p.lines.every((l) => l.terms.reduce((n, t) => n + values[t], 0) === l.total)) found.push(p.ask.map((t) => values[t]).join(''));
      return;
    }
    for (let v = 0; v <= 20; v++) {
      values[names[i]] = v;
      tryFrom(i + 1);
    }
  };
  tryFrom(0);
  return found;
}

function solveShelf(p: ShelfPuzzle): string[] {
  return permutations(p.presents.map((x) => x.name))
    .filter((row) => p.clues.every((c) => c.ok(row)))
    .map((row) => row.map((name) => p.presents.find((x) => x.name === name)!.number).join(''));
}

const worth = (bulbs: readonly (boolean | 0 | 1)[]) => bulbs.reduce<number>((n, on, i) => n + (on ? 8 >> i : 0), 0);

/** Every solution of a puzzle; a good puzzle has one. */
function solve(p: Puzzle): string[] {
  switch (p.kind) {
    case 'sums':
      return solveSums(p);
    case 'shelf':
      return solveShelf(p);
    case 'cipher':
      return [shiftText(p.secret, -p.shift).split(' ').pop()!];
    case 'bulbs':
      return [p.rows.map(worth).join('')];
    case 'floor':
      return [walkFloor(p)];
    case 'hex':
      return [p.bytes.map((b) => String.fromCharCode(parseInt(b, 16))).join('')];
    case 'gates':
      return [p.rows.map(([a, b, c]) => worth(p.bulbs.map((bulb) => bulb.on(!!a, !!b, !!c)))).join('')];
    case 'code': {
      if (p.language === 'Python') {
        // The program, line by line, in JavaScript.
        const [, from, to] = p.code.match(/range\((\d+), (\d+)\)/)!.map(Number);
        const [, factor] = p.code.match(/print\(gifts \* (\d+)\)/)!.map(Number);
        let gifts = 0;
        for (let day = from; day < to; day++) gifts += day;
        return [String(gifts * factor)];
      }
      const delays = [...p.code.matchAll(/delay\((\d+)\)/g)].map((m) => Number(m[1]));
      return [String(60000 / delays.reduce((a, b) => a + b, 0))];
    }
  }
}

const LOCKS: [string, Lock][] = Object.values(ROOMS).flatMap((room) => room.locks.map((l) => [l.id, l] as [string, Lock]));

describe('The Locked Workshop', () => {
  it('has five locks in each set, with unique ids', () => {
    for (const room of Object.values(ROOMS)) expect(room.locks).toHaveLength(5);
    expect(new Set(LOCKS.map(([id]) => id)).size).toBe(LOCKS.length);
  });

  it.each(LOCKS)('%s has exactly one solution, and it is the answer', (_id, lock) => {
    const solutions = [...new Set(solve(lock.puzzle))];
    expect(solutions).toEqual([lock.answer]);
  });

  it.each(LOCKS)('%s opens with its answer however it is typed, and with nothing else', (_id, lock) => {
    expect(lock.answer).toBe(tidyAnswer(lock.answer));
    expect(opens(lock, lock.answer)).toBe(true);
    expect(opens(lock, ` ${lock.answer.toLowerCase().split('').join(' ')} `)).toBe(true);
    expect(opens(lock, '')).toBe(false);
    expect(opens(lock, lock.answer.slice(0, -1))).toBe(false);
    expect(opens(lock, `${lock.answer}1`)).toBe(false);
  });

  it.each(LOCKS)('%s does not give the answer away in its text or first hint', (_id, lock) => {
    for (const text of [lock.title, lock.task, lock.hints[0]]) expect(tidyAnswer(text)).not.toContain(lock.answer);
  });

  it('keeps the bulbs and gates to single digits', () => {
    for (const [, lock] of LOCKS) {
      if (lock.puzzle.kind === 'bulbs' || lock.puzzle.kind === 'gates') expect(lock.answer).toHaveLength(lock.puzzle.rows.length);
    }
  });

  it('never walks the robot off the floor of letters', () => {
    for (const [, lock] of LOCKS) if (lock.puzzle.kind === 'floor') expect(walkFloor(lock.puzzle)).not.toContain('?');
  });
});

describe('The great present hunt', () => {
  it('spells the word when the letters are decoded and put where the bells say', () => {
    const word = [...HUNT_CARDS].sort((a, b) => a.bells - b.bells).map((c) => shiftText(c.secret, -HUNT_SHIFT));
    expect(word.join('')).toBe(HUNT_WORD);
    expect(HUNT_CARDS.map((c) => c.bells).sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('does not spell the word in the order of the walk', () => {
    expect(HUNT_CARDS.map((c) => shiftText(c.secret, -HUNT_SHIFT)).join('')).not.toBe(HUNT_WORD);
  });

  it('has a place of its own for every card', () => {
    expect(new Set(HUNT_CARDS.map((c) => c.place)).size).toBe(6);
  });

  it('shifts letters round the corner', () => {
    expect(shiftText('XYZ abc', 3)).toBe('ABC DEF');
    expect(shiftText('WKH NHB LV VQRZ', -3)).toBe('THE KEY IS SNOW');
    // The example in the plan for ages 8–9.
    expect(shiftText('KDSSB FKULVWPDV', -3)).toBe('HAPPY CHRISTMAS');
  });
});
