/**
 * Puzzles for the printer: word searches, picture sudokus and counting
 * sheets. Every print is a new one, and each comes with its answer page.
 */
import { PICTURES, type Picture } from './pictures';
import { randomInt, shuffled, type Rng } from './rng';

// ---------------------------------------------------------------- word search

export type WordLevel = 'easy' | 'middle' | 'hard';

type Step = readonly [number, number];
const ACROSS: Step = [1, 0];
const DOWN: Step = [0, 1];
const SLOPES: readonly Step[] = [[1, 1], [1, -1]];

export const WORD_LEVELS: Record<WordLevel, { label: string; ages: string; size: number; words: readonly string[]; steps: readonly Step[] }> = {
  easy: { label: 'Easy', ages: 'Ages 6–7', size: 8, words: ['TREE', 'STAR', 'BELL', 'SNOW', 'GIFT', 'ELF'], steps: [ACROSS, DOWN] },
  middle: {
    label: 'Medium',
    ages: 'Ages 8–9',
    size: 11,
    words: ['SANTA', 'SLEIGH', 'CANDLE', 'COOKIE', 'ROBOT', 'WINTER', 'ANGEL', 'LIGHTS', 'SCARF', 'CAROL'],
    steps: [ACROSS, DOWN, ...SLOPES],
  },
  hard: {
    label: 'Hard',
    ages: 'Ages 10–15',
    size: 15,
    words: ['REINDEER', 'SNOWFLAKE', 'STOCKING', 'CHIMNEY', 'ORNAMENT', 'WORKSHOP', 'PRESENTS', 'DECEMBER', 'BLIZZARD', 'ALGORITHM', 'SENSOR', 'CIRCUIT', 'BATTERY', 'ICICLE'],
    steps: [ACROSS, DOWN, ...SLOPES, [-1, 0], [0, -1], [-1, -1], [-1, 1]],
  },
};

export interface WordSearch {
  size: number;
  words: readonly string[];
  /** The letters, row after row. */
  letters: string[];
  /** Which squares belong to a word: for the answer page. */
  used: boolean[];
}

/** How often a word stands in the grid, in all eight directions. */
export function countWord(letters: readonly (string | null)[], size: number, word: string): number {
  let found = 0;
  for (let at = 0; at < size * size; at++) {
    if (letters[at] !== word[0]) continue;
    for (const [dx, dy] of WORD_LEVELS.hard.steps) {
      const fits = Array.from(word).every((l, i) => {
        const x = (at % size) + dx * i;
        const y = Math.floor(at / size) + dy * i;
        return x >= 0 && x < size && y >= 0 && y < size && letters[y * size + x] === l;
      });
      if (fits) found++;
    }
  }
  return found;
}

const FILL = 'BCDGHJLMNPQRSTVWXZ';

/**
 * Words that no child should find. Letters meet by accident, more often than
 * you would think: a grid that spells one of these, in any direction, is
 * thrown away.
 */
export const RUDE: readonly string[] = [
  'SEX', 'ASS', 'ARSE', 'TIT', 'CUM', 'FAG', 'PORN', 'SHIT', 'PISS', 'RAPE', 'NAZI', 'CUNT', 'COCK', 'DICK', 'FUCK', 'SLUT', 'BITCH', 'NIGG',
  'CUL', 'CON', 'PUTE', 'BITE', 'MERDE', 'KOS',
];

export function makeWordSearch(level: WordLevel, rng: Rng): WordSearch {
  const { size, words, steps } = WORD_LEVELS[level];
  for (;;) {
    const grid: (string | null)[] = Array(size * size).fill(null);
    // The longest words first: they are the hardest to place.
    const fits = [...words]
      .sort((a, b) => b.length - a.length)
      .every((word) => {
        for (let attempt = 0; attempt < 200; attempt++) {
          const [dx, dy] = steps[randomInt(rng, steps.length)];
          const x = randomInt(rng, size);
          const y = randomInt(rng, size);
          const endX = x + dx * (word.length - 1);
          const endY = y + dy * (word.length - 1);
          if (endX < 0 || endX >= size || endY < 0 || endY >= size) continue;
          const squares = Array.from(word, (_, i) => (y + dy * i) * size + x + dx * i);
          if (squares.some((s, i) => grid[s] !== null && grid[s] !== word[i])) continue;
          squares.forEach((s, i) => (grid[s] = word[i]));
          return true;
        }
        return false;
      });
    if (!fits) continue;
    const letters = grid.map((l) => l ?? FILL[randomInt(rng, FILL.length)]);
    // Every word exactly once: a short one can also turn up inside the others. Otherwise start again.
    if (words.some((w) => countWord(letters, size, w) !== 1) || RUDE.some((w) => countWord(letters, size, w) > 0)) continue;
    return { size, words, letters, used: grid.map((l) => l !== null) };
  }
}

// ------------------------------------------------------------- picture sudoku

export type SudokuSize = 4 | 6;

export interface Sudoku {
  size: SudokuSize;
  pictures: Picture[];
  /** The number of the picture in each square; null is for the child to draw. */
  given: (number | null)[];
  answer: number[];
}

/** Squares filled in at the start. */
const GIVEN: Record<SudokuSize, number> = { 4: 7, 6: 16 };
/** Pictures a child can draw in a small square. */
const DRAWABLE = ['tree', 'star', 'gift', 'heart', 'moon', 'candle', 'carrot', 'lollipop'];

/** Boxes are 2 × 2 in the small sudoku and 3 × 2 in the larger one. */
export const boxWidth = (size: SudokuSize) => size / 2;

/** Whether `v` can go in the square. */
function allowed(grid: readonly (number | null)[], size: SudokuSize, square: number, v: number): boolean {
  const col = square % size;
  const row = Math.floor(square / size);
  const bw = boxWidth(size);
  return grid.every((g, i) => {
    if (g !== v || i === square) return true;
    const c = i % size;
    const r = Math.floor(i / size);
    const sameBox = Math.floor(c / bw) === Math.floor(col / bw) && Math.floor(r / 2) === Math.floor(row / 2);
    return c !== col && r !== row && !sameBox;
  });
}

/** The solutions, but no more than `most` of them. */
export function solveSudoku(grid: readonly (number | null)[], size: SudokuSize, most: number, order: readonly number[] = Array.from({ length: size }, (_, i) => i)): number[][] {
  const empty = grid.indexOf(null);
  if (empty < 0) return [grid as number[]];
  const found: number[][] = [];
  for (const v of order) {
    if (found.length >= most) break;
    if (!allowed(grid, size, empty, v)) continue;
    const next = [...grid];
    next[empty] = v;
    found.push(...solveSudoku(next, size, most - found.length, order));
  }
  return found;
}

export function makeSudoku(size: SudokuSize, rng: Rng): Sudoku {
  const numbers = Array.from({ length: size }, (_, i) => i);
  const first: (number | null)[] = [...shuffled(rng, numbers), ...Array(size * (size - 1)).fill(null)];
  const answer = solveSudoku(first, size, 1, shuffled(rng, numbers))[0];
  const given: (number | null)[] = [...answer];
  let left = size * size;
  for (const square of shuffled(rng, given.map((_, i) => i))) {
    if (left <= GIVEN[size]) break;
    const was = given[square];
    given[square] = null;
    // Taken away only while there is still exactly one solution.
    if (solveSudoku(given, size, 2).length === 1) left--;
    else given[square] = was;
  }
  const pictures = shuffled(rng, PICTURES.filter((p) => DRAWABLE.includes(p.id))).slice(0, size);
  return { size, pictures, given, answer };
}

// ------------------------------------------------------------ counting sheets

export type CountLevel = 5 | 10;

export interface CountSheet {
  /** The pictures in the big box, mixed. */
  scene: Picture[];
  /** What to count, and how many there are. */
  counts: { picture: Picture; n: number }[];
}

/** A sheet with four things to count, none of them more than `most` times. */
export function makeCountSheet(most: CountLevel, rng: Rng): CountSheet {
  const low = most === 5 ? 1 : 4;
  const numbers = shuffled(rng, Array.from({ length: most - low + 1 }, (_, i) => low + i)).slice(0, 4);
  const counts = shuffled(rng, PICTURES).slice(0, 4).map((picture, i) => ({ picture, n: numbers[i] }));
  return { counts, scene: shuffled(rng, counts.flatMap((c) => Array<Picture>(c.n).fill(c.picture))) };
}
