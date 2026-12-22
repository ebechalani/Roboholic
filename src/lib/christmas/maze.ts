/**
 * The rules of "Santa's Maze": making a maze with exactly one way between any
 * two squares, and moving through it. The page only draws it.
 */
import { pick, shuffled, type Rng } from './rng';

export type MazeLevel = 'small' | 'middle' | 'big';

export const MAZE_LEVELS: Record<MazeLevel, { label: string; ages: string; cols: number; rows: number; gifts: number }> = {
  small: { label: 'Small', ages: 'Ages 4–5', cols: 6, rows: 4, gifts: 2 },
  middle: { label: 'Medium', ages: 'Ages 6–8', cols: 10, rows: 7, gifts: 3 },
  big: { label: 'Big', ages: 'Ages 9 and up', cols: 17, rows: 11, gifts: 5 },
};

export type Dir = 'up' | 'down' | 'left' | 'right';

export interface Maze {
  cols: number;
  rows: number;
  /** For every square: can you walk to the square on its right, and to the one below it? */
  right: boolean[];
  below: boolean[];
  start: number;
  /** Santa's house. */
  home: number;
  /** Squares with a present. */
  gifts: number[];
}

/** The square next to `cell` in that direction, or null when there is a wall. */
export function neighbour(m: Maze, cell: number, dir: Dir): number | null {
  const col = cell % m.cols;
  switch (dir) {
    case 'right':
      return col < m.cols - 1 && m.right[cell] ? cell + 1 : null;
    case 'left':
      return col > 0 && m.right[cell - 1] ? cell - 1 : null;
    case 'down':
      return cell + m.cols < m.cols * m.rows && m.below[cell] ? cell + m.cols : null;
    case 'up':
      return cell >= m.cols && m.below[cell - m.cols] ? cell - m.cols : null;
  }
}

const DIRS: readonly Dir[] = ['up', 'down', 'left', 'right'];

/** The way from one square to another, both included. */
export function route(m: Maze, from: number, to: number): number[] {
  const before = new Map<number, number>([[from, from]]);
  const queue = [from];
  for (let i = 0; i < queue.length && !before.has(to); i++) {
    for (const d of DIRS) {
      const next = neighbour(m, queue[i], d);
      if (next === null || before.has(next)) continue;
      before.set(next, queue[i]);
      queue.push(next);
    }
  }
  if (!before.has(to)) return [];
  const way = [to];
  while (way[0] !== from) way.unshift(before.get(way[0])!);
  return way;
}

export function makeMaze(level: MazeLevel, rng: Rng): Maze {
  const { cols, rows, gifts } = MAZE_LEVELS[level];
  const size = cols * rows;
  const m: Maze = { cols, rows, right: Array(size).fill(false), below: Array(size).fill(false), start: 0, home: size - 1, gifts: [] };

  // Walk around at random, opening walls to squares nobody has been to; step back when stuck.
  const seen = new Set([0]);
  const trail = [0];
  while (trail.length > 0) {
    const here = trail[trail.length - 1];
    const col = here % cols;
    const fresh = [
      ...(col > 0 ? [here - 1] : []),
      ...(col < cols - 1 ? [here + 1] : []),
      ...(here >= cols ? [here - cols] : []),
      ...(here + cols < size ? [here + cols] : []),
    ].filter((c) => !seen.has(c));
    if (fresh.length === 0) {
      trail.pop();
      continue;
    }
    const next = pick(rng, fresh);
    if (Math.abs(next - here) === 1) m.right[Math.min(here, next)] = true;
    else m.below[Math.min(here, next)] = true;
    seen.add(next);
    trail.push(next);
  }

  // Presents lie in dead ends first: that is what makes the walk interesting.
  const others = Array.from({ length: size }, (_, i) => i).filter((c) => c !== m.start && c !== m.home);
  const deadEnd = (c: number) => DIRS.filter((d) => neighbour(m, c, d) !== null).length === 1;
  m.gifts = [...shuffled(rng, others.filter(deadEnd)), ...shuffled(rng, others.filter((c) => !deadEnd(c)))].slice(0, gifts);
  return m;
}

/**
 * Follow a finger: walk from `from` towards `to` as long as no wall is in the
 * way and every step comes closer. Returns the squares walked, without `from`.
 */
export function follow(m: Maze, from: number, to: number): number[] {
  const steps: number[] = [];
  let here = from;
  while (here !== to) {
    const dx = (to % m.cols) - (here % m.cols);
    const dy = Math.floor(to / m.cols) - Math.floor(here / m.cols);
    const sideways: Dir[] = dx === 0 ? [] : [dx > 0 ? 'right' : 'left'];
    const upDown: Dir[] = dy === 0 ? [] : [dy > 0 ? 'down' : 'up'];
    const wanted = Math.abs(dx) >= Math.abs(dy) ? [...sideways, ...upDown] : [...upDown, ...sideways];
    const next = wanted.map((d) => neighbour(m, here, d)).find((c) => c !== null);
    if (next === undefined || next === null) break;
    steps.push(next);
    here = next;
  }
  return steps;
}

/** In a challenge the coach says how hard it is: 0, 1 or 2. The little ones get the small maze, the big ones the big one. */
export const VERSUS_MAZES: readonly MazeLevel[] = ['small', 'middle', 'big'];

/**
 * The points of a team in a challenge: 100 for every present. Home with all of
 * them is 1000 more, and one more for every tenth of a second that was left
 * (`msLeft`, in milliseconds): who is home earlier is in front.
 */
export function mazePoints(presents: number, home: boolean, msLeft = 0): number {
  return presents * 100 + (home ? 1000 + Math.max(0, Math.round(msLeft / 100)) : 0);
}
