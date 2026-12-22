/**
 * "The Locked Workshop": five locks, five puzzles, one countdown. Two sets:
 * for ages 10–12 and for ages 13–15.
 *
 * Each puzzle is written down as data, not as a picture, so that
 * `tests/christmas/escape.test.ts` can solve it on its own and prove that
 * the lock's answer is right and is the only one.
 */

/** Pictures standing for numbers: "tree + tree + tree = 15". */
export interface SumsPuzzle {
  kind: 'sums';
  lines: readonly { terms: readonly string[]; total: number }[];
  /** The pictures whose numbers, one after the other, make the code. */
  ask: readonly string[];
}

/** Every letter was moved the same number of places along the alphabet. */
export interface CipherPuzzle {
  kind: 'cipher';
  shift: number;
  secret: string;
}

/** Rows of four bulbs worth 8, 4, 2 and 1. One digit per row. */
export interface BulbsPuzzle {
  kind: 'bulbs';
  rows: readonly (readonly (0 | 1)[])[];
}

/** A robot walks over a floor of letters and reads one at the end of each order. */
export interface FloorPuzzle {
  kind: 'floor';
  letters: readonly string[];
  start: { x: number; y: number };
  /** Where it looks at the start: 0 up, 1 right, 2 down, 3 left. */
  facing: 0 | 1 | 2 | 3;
  /** Each order: an optional turn, then some steps forward, then it reads the letter it stands on. */
  orders: readonly { turn: 'left' | 'right' | null; steps: number }[];
}

/** Presents to put in a row. `ok` says whether an arrangement (names from left to right) obeys the clue. */
export interface ShelfPuzzle {
  kind: 'shelf';
  presents: readonly { name: string; colour: string; number: number }[];
  clues: readonly { text: string; ok: (row: readonly string[]) => boolean }[];
}

/** A short program: what does it do? */
export interface CodePuzzle {
  kind: 'code';
  language: 'Python' | 'Arduino';
  code: string;
  question: string;
}

/** Letters written as hexadecimal ASCII codes. */
export interface HexPuzzle {
  kind: 'hex';
  bytes: readonly string[];
}

/** Switches A, B and C drive four bulbs worth 8, 4, 2 and 1. One digit per row of switches. */
export interface GatesPuzzle {
  kind: 'gates';
  /** What lights each bulb, the bulb worth 8 first. */
  bulbs: readonly { text: string; on: (a: boolean, b: boolean, c: boolean) => boolean }[];
  rows: readonly (readonly [0 | 1, 0 | 1, 0 | 1])[];
}

export type Puzzle =
  | SumsPuzzle
  | CipherPuzzle
  | BulbsPuzzle
  | FloorPuzzle
  | ShelfPuzzle
  | CodePuzzle
  | HexPuzzle
  | GatesPuzzle;

export interface Lock {
  id: string;
  title: string;
  /** What the puzzle is about and what to type. */
  task: string;
  puzzle: Puzzle;
  answer: string;
  /** Two hints: a push in the right direction, then nearly the way there. */
  hints: readonly [string, string];
}

export type EscapeSet = 'elves' | 'engineers';

export interface EscapeRoom {
  label: string;
  ages: string;
  minutes: number;
  locks: readonly Lock[];
}

/** Minutes a hint costs. */
export const HINT_MINUTES = 1;

export const STORY =
  'It is the night before Christmas and the power has failed. The toy workshop locked itself, with all the presents inside. The emergency computer still works, but it wants five codes. Can your team open the doors before the time is up?';

const before = (row: readonly string[], a: string, b: string) => row.indexOf(a) < row.indexOf(b);
const beside = (row: readonly string[], a: string, b: string) => Math.abs(row.indexOf(a) - row.indexOf(b)) === 1;

export const ROOMS: Record<EscapeSet, EscapeRoom> = {
  elves: {
    label: 'Elves',
    ages: 'Ages 10–12',
    minutes: 30,
    locks: [
      {
        id: 'e1',
        title: 'The picture sums',
        task: 'Every picture stands for a number. Work out the three numbers and type them in this order.',
        puzzle: {
          kind: 'sums',
          lines: [
            { terms: ['🎄', '🎄', '🎄'], total: 15 },
            { terms: ['🎄', '🔔', '🔔'], total: 13 },
            { terms: ['🔔', '🎁'], total: 11 },
          ],
          ask: ['🎄', '🔔', '🎁'],
        },
        answer: '547',
        hints: ['Start with the first line. Three trees make 15, so one tree is…?', 'A tree is 5. So two bells are 13 − 5 = 8, and one bell is 4.'],
      },
      {
        id: 'e2',
        title: 'The secret message',
        task: 'The elves moved every letter 3 places along the alphabet, so A is written D. Read the message and type the key word.',
        puzzle: { kind: 'cipher', shift: 3, secret: 'WKH NHB LV VQRZ' },
        answer: 'SNOW',
        hints: ['To read it, go 3 letters back. D becomes A, E becomes B.', 'WKH means THE. The key word is the last one.'],
      },
      {
        id: 'e3',
        title: 'The light bulbs',
        task: 'A bulb that is lit counts, a dark bulb does not. Add up each row and type the three numbers.',
        puzzle: {
          kind: 'bulbs',
          rows: [
            [0, 1, 1, 0],
            [1, 0, 0, 1],
            [0, 0, 1, 1],
          ],
        },
        answer: '693',
        hints: ['The numbers above the bulbs say what each bulb is worth: 8, 4, 2 and 1.', 'In the first row the bulbs worth 4 and 2 are lit. 4 + 2 = 6.'],
      },
      {
        id: 'e4',
        title: 'The robot on the floor',
        task: 'The robot starts on the arrow. Follow its orders. After each order, write down the letter it stands on. Type the word.',
        puzzle: {
          kind: 'floor',
          letters: ['BARLE', 'NICYS', 'TEMOK', 'WUPGA', 'HDVFR'],
          start: { x: 0, y: 4 },
          facing: 0,
          orders: [
            { turn: null, steps: 2 },
            { turn: 'right', steps: 3 },
            { turn: 'left', steps: 1 },
            { turn: 'right', steps: 1 },
          ],
        },
        answer: 'TOYS',
        hints: ['Put your finger on the arrow and turn the page when the robot turns.', 'The first order takes it from the arrow up to the T.'],
      },
      {
        id: 'e5',
        title: 'The top shelf',
        task: 'Put the four presents in the right order, from left to right. Then type their numbers.',
        puzzle: {
          kind: 'shelf',
          presents: [
            { name: 'red', colour: '#C4213D', number: 8 },
            { name: 'blue', colour: '#2B6CB0', number: 2 },
            { name: 'gold', colour: '#D69E1E', number: 5 },
            { name: 'green', colour: '#2F855A', number: 6 },
          ],
          clues: [
            { text: 'The red present is not at either end.', ok: (r) => r[0] !== 'red' && r[r.length - 1] !== 'red' },
            { text: 'The gold present is right next to the blue one.', ok: (r) => beside(r, 'gold', 'blue') },
            { text: 'The green present is somewhere to the left of the blue one.', ok: (r) => before(r, 'green', 'blue') },
            { text: 'The gold present is the last one on the right.', ok: (r) => r[r.length - 1] === 'gold' },
          ],
        },
        answer: '6825',
        hints: ['Start with the last clue: it tells you exactly where one present goes.', 'Gold is last and blue stands next to it. Only two places are left for red and green.'],
      },
    ],
  },
  engineers: {
    label: 'Engineers',
    ages: 'Ages 13–15',
    minutes: 35,
    locks: [
      {
        id: 'g1',
        title: 'The gift counter',
        task: 'The gift counter still runs this program. Type the number it prints.',
        puzzle: {
          kind: 'code',
          language: 'Python',
          code: 'gifts = 0\nfor day in range(1, 13):\n    gifts = gifts + day\nprint(gifts * 2)',
          question: 'What does it print?',
        },
        answer: '156',
        hints: ['range(1, 13) gives 1, 2, 3 … up to 12. It stops before 13.', '1 + 2 + 3 + … + 12 = 78. Look at the last line once more.'],
      },
      {
        id: 'g2',
        title: 'The label printer',
        task: 'The label printer writes letters as hexadecimal ASCII codes. A is 41, B is 42, C is 43. Type the word.',
        puzzle: { kind: 'hex', bytes: ['4E', '4F', '45', '4C'] },
        answer: 'NOEL',
        hints: ['Hexadecimal has sixteen digits: after 49 come 4A, 4B, 4C, 4D, 4E, 4F and then 50.', '49 is I and 4A is J. Count on from there.'],
      },
      {
        id: 'g3',
        title: 'The control panel',
        task: 'Switches A, B and C control four bulbs. For each row of switches, find out which bulbs are lit and add up what they are worth. Type the three numbers.',
        puzzle: {
          kind: 'gates',
          bulbs: [
            { text: 'A AND B', on: (a, b) => a && b },
            { text: 'B OR C', on: (_a, b, c) => b || c },
            { text: 'A XOR C', on: (a, _b, c) => a !== c },
            { text: 'NOT B', on: (_a, b) => !b },
          ],
          rows: [
            [0, 0, 1],
            [1, 0, 0],
            [0, 1, 1],
          ],
        },
        answer: '736',
        hints: ['XOR is true when the two switches are different. NOT B is true when B is off.', 'First row: B OR C is on (4), A XOR C is on (2), NOT B is on (1). 4 + 2 + 1 = 7.'],
      },
      {
        id: 'g4',
        title: 'The star on the roof',
        task: 'An Arduino makes the star on the roof blink. Type how many times it blinks in one minute.',
        puzzle: {
          kind: 'code',
          language: 'Arduino',
          code: 'void loop() {\n  digitalWrite(STAR, HIGH);\n  delay(350);\n  digitalWrite(STAR, LOW);\n  delay(150);\n}',
          question: 'How many blinks in one minute?',
        },
        answer: '120',
        hints: ['delay() counts in milliseconds. How long does one blink take, on and off together?', 'One blink takes 500 milliseconds, so there are two blinks every second.'],
      },
      {
        id: 'g5',
        title: 'The loading ramp',
        task: 'Five presents stand on the ramp in a row. Work out their order, from left to right, and type their numbers.',
        puzzle: {
          kind: 'shelf',
          presents: [
            { name: 'red', colour: '#C4213D', number: 4 },
            { name: 'blue', colour: '#2B6CB0', number: 9 },
            { name: 'gold', colour: '#D69E1E', number: 1 },
            { name: 'green', colour: '#2F855A', number: 7 },
            { name: 'purple', colour: '#6B46C1', number: 3 },
          ],
          clues: [
            { text: 'The green present is exactly in the middle.', ok: (r) => r[2] === 'green' },
            { text: 'The red and the gold present are not next to each other.', ok: (r) => !beside(r, 'red', 'gold') },
            { text: 'The blue present is right next to the gold one.', ok: (r) => beside(r, 'blue', 'gold') },
            { text: 'The purple present is somewhere to the left of the blue one.', ok: (r) => before(r, 'purple', 'blue') },
            { text: 'Neither end of the row is blue or purple.', ok: (r) => !['blue', 'purple'].includes(r[0]) && !['blue', 'purple'].includes(r[r.length - 1]) },
          ],
        },
        answer: '43791',
        hints: ['Green is in the middle, so blue and gold share one side of it.', 'Purple is to the left of blue, so blue and gold are the two on the right. Blue cannot be at the end.'],
      },
    ],
  },
};

/** What was typed, made comparable: capitals, and no spaces or dashes. */
export function tidyAnswer(typed: string): string {
  return typed.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Whether the typed code opens the lock. */
export function opens(lock: Lock, typed: string): boolean {
  return tidyAnswer(typed) === lock.answer;
}

/** The letters the robot of a floor puzzle reads, as one word. */
export function walkFloor(puzzle: FloorPuzzle): string {
  const dx = [0, 1, 0, -1];
  const dy = [-1, 0, 1, 0];
  let { x, y } = puzzle.start;
  let facing: number = puzzle.facing;
  let word = '';
  for (const order of puzzle.orders) {
    if (order.turn === 'right') facing = (facing + 1) % 4;
    if (order.turn === 'left') facing = (facing + 3) % 4;
    x += dx[facing] * order.steps;
    y += dy[facing] * order.steps;
    word += puzzle.letters[y]?.[x] ?? '?';
  }
  return word;
}
