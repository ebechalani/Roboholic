/**
 * "Code the Reindeer": a robot reindeer on a snowy grid follows a list of
 * orders. It has to pick up every present and stop at the house.
 *
 * Three kinds of level, each one idea harder than the last:
 *  - 'arrows'  the orders are directions: up, right, down, left;
 *  - 'robot'   the orders are the robot's own: forward, turn left, turn right;
 *  - 'repeat'  the same, plus "repeat N times", and only a few blocks allowed.
 *
 * Everything here is plain logic; `tests/christmas/reindeer.test.ts` proves
 * that every level can be solved.
 */

/** Which way the robot looks: 0 up, 1 right, 2 down, 3 left. */
export type Facing = 0 | 1 | 2 | 3;

export type Mode = 'arrows' | 'robot' | 'repeat';
export type Command = 'up' | 'right' | 'down' | 'left' | 'forward' | 'turnLeft' | 'turnRight';

/** One block of a program: a single order, or orders repeated a number of times. */
export type Block = { kind: 'order'; command: Command } | { kind: 'repeat'; times: number; body: Command[] };

export interface Level {
  id: string;
  mode: Mode;
  title: string;
  /** Said to the player above the board. */
  hint: string;
  /**
   * The map, one string per row: `S` start, `H` house, `B` start and house in
   * the same place, `G` present, `T` tree, `.` snow.
   */
  rows: readonly string[];
  /** Which way the robot looks at the start. */
  facing: Facing;
  /** The most blocks the program may have (a repeat counts as one, and so does each order inside it). */
  maxBlocks?: number;
}

export interface Cell {
  x: number;
  y: number;
}

/** A level's map, read into places. */
export interface World {
  width: number;
  height: number;
  start: Cell;
  house: Cell;
  gifts: Cell[];
  trees: Cell[];
}

/** Which block of the program a picture belongs to; `inner` is the order inside a repeat. */
export interface BlockRef {
  block: number;
  inner: number | null;
}

/** One picture of the run. */
export interface Frame {
  x: number;
  y: number;
  facing: Facing;
  /** Turning angle in degrees, never jumping by more than 180, so the drawing can glide. */
  angle: number;
  /** Presents picked up so far: bit i is `world.gifts[i]`. */
  gifts: number;
  at: BlockRef | null;
  event: 'start' | 'move' | 'turn' | 'gift' | 'bump' | 'home';
}

/** How a run ended. */
export type Outcome = 'home' | 'bump' | 'gifts-left' | 'not-home' | 'empty';

/** The most times a repeat block may repeat. */
export const MAX_TIMES = 9;

const DX = [0, 1, 0, -1] as const;
const DY = [-1, 0, 1, 0] as const;
const ARROW_FACING: Partial<Record<Command, Facing>> = { up: 0, right: 1, down: 2, left: 3 };

/** The orders the player can choose from in each kind of level. */
export const COMMANDS: Record<Mode, readonly Command[]> = {
  arrows: ['up', 'left', 'right', 'down'],
  robot: ['forward', 'turnLeft', 'turnRight'],
  repeat: ['forward', 'turnLeft', 'turnRight'],
};

/** Read a level's map. */
export function readWorld(level: Level): World {
  const world: World = {
    width: level.rows[0].length,
    height: level.rows.length,
    start: { x: 0, y: 0 },
    house: { x: 0, y: 0 },
    gifts: [],
    trees: [],
  };
  level.rows.forEach((row, y) => {
    [...row].forEach((mark, x) => {
      if (mark === 'S' || mark === 'B') world.start = { x, y };
      if (mark === 'H' || mark === 'B') world.house = { x, y };
      if (mark === 'G') world.gifts.push({ x, y });
      if (mark === 'T') world.trees.push({ x, y });
    });
  });
  return world;
}

/** How many blocks a program has: a repeat counts as one, plus one for each order inside it. */
export function countBlocks(program: readonly Block[]): number {
  return program.reduce((n, b) => n + 1 + (b.kind === 'repeat' ? b.body.length : 0), 0);
}

/** The orders of a program one after the other, each with the block it came from. */
export function unroll(program: readonly Block[]): { command: Command; at: BlockRef }[] {
  const out: { command: Command; at: BlockRef }[] = [];
  program.forEach((b, block) => {
    if (b.kind === 'order') {
      out.push({ command: b.command, at: { block, inner: null } });
      return;
    }
    for (let pass = 0; pass < b.times; pass++) {
      b.body.forEach((command, inner) => out.push({ command, at: { block, inner } }));
    }
  });
  return out;
}

const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;

/** The angle to turn to for a new facing, going the short way round from `angle`. */
function glide(angle: number, facing: Facing): number {
  const target = facing * 90;
  const turn = ((((target - angle) % 360) + 540) % 360) - 180;
  return angle + (turn === -180 ? 180 : turn);
}

/**
 * Run a program. The run stops at the first bump, or as soon as the robot is
 * at the house with every present (orders after that are not carried out).
 */
export function runProgram(level: Level, program: readonly Block[]): { frames: Frame[]; outcome: Outcome } {
  const world = readWorld(level);
  const allGifts = (1 << world.gifts.length) - 1;
  let now: Frame = {
    ...world.start,
    facing: level.facing,
    angle: level.facing * 90,
    gifts: 0,
    at: null,
    event: 'start',
  };
  const frames = [now];
  const orders = unroll(program);
  if (orders.length === 0) return { frames, outcome: 'empty' };

  for (const { command, at } of orders) {
    if (command === 'turnLeft' || command === 'turnRight') {
      const facing = ((now.facing + (command === 'turnRight' ? 1 : 3)) % 4) as Facing;
      now = { ...now, facing, angle: glide(now.angle, facing), at, event: 'turn' };
      frames.push(now);
      continue;
    }
    const facing = ARROW_FACING[command] ?? now.facing;
    const next = { x: now.x + DX[facing], y: now.y + DY[facing] };
    const angle = glide(now.angle, facing);
    const outside = next.x < 0 || next.y < 0 || next.x >= world.width || next.y >= world.height;
    if (outside || world.trees.some((t) => same(t, next))) {
      frames.push({ ...now, facing, angle, at, event: 'bump' });
      return { frames, outcome: 'bump' };
    }
    const found = world.gifts.findIndex((g, i) => same(g, next) && !(now.gifts & (1 << i)));
    const gifts = found >= 0 ? now.gifts | (1 << found) : now.gifts;
    const home = same(next, world.house) && gifts === allGifts;
    now = { ...next, facing, angle, gifts, at, event: home ? 'home' : found >= 0 ? 'gift' : 'move' };
    frames.push(now);
    if (home) return { frames, outcome: 'home' };
  }
  return { frames, outcome: same(now, world.house) ? 'gifts-left' : 'not-home' };
}

/**
 * The fewest single orders that solve a level (no repeats), or null when it
 * cannot be solved at all. Used by the tests and for the "best" the screen shows.
 */
export function fewestOrders(level: Level): number | null {
  const world = readWorld(level);
  const allGifts = (1 << world.gifts.length) - 1;
  const commands = COMMANDS[level.mode];
  const key = (x: number, y: number, f: number, g: number) => `${x},${y},${f},${g}`;
  // The facing only matters when the orders are the robot's own.
  const arrows = level.mode === 'arrows';
  const first: Cell & { facing: number; gifts: number } = { ...world.start, facing: arrows ? 0 : level.facing, gifts: 0 };
  const seen = new Set([key(first.x, first.y, first.facing, 0)]);
  let ring = [first];
  for (let steps = 0; ring.length > 0; steps++) {
    const nextRing: typeof ring = [];
    for (const s of ring) {
      if (steps > 0 && same(s, world.house) && s.gifts === allGifts) return steps;
      for (const command of commands) {
        let { x, y, facing, gifts } = s;
        if (command === 'turnLeft') facing = (facing + 3) % 4;
        else if (command === 'turnRight') facing = (facing + 1) % 4;
        else {
          const dir = ARROW_FACING[command] ?? facing;
          x += DX[dir];
          y += DY[dir];
          if (x < 0 || y < 0 || x >= world.width || y >= world.height) continue;
          if (world.trees.some((t) => t.x === x && t.y === y)) continue;
          const i = world.gifts.findIndex((g) => g.x === x && g.y === y);
          if (i >= 0) gifts |= 1 << i;
        }
        const k = key(x, y, facing, gifts);
        if (seen.has(k)) continue;
        seen.add(k);
        nextRing.push({ x, y, facing, gifts });
      }
    }
    ring = nextRing;
  }
  return null;
}

/** Every level, in playing order inside its mode. */
export const LEVELS: readonly Level[] = [
  // ── Arrows: point the way ────────────────────────────────────────
  {
    id: 'a1',
    mode: 'arrows',
    title: 'First steps',
    hint: 'Bring the reindeer home. How many steps to the right?',
    rows: ['.....', 'S..H.', '.....'],
    facing: 1,
  },
  {
    id: 'a2',
    mode: 'arrows',
    title: 'Pick up the present',
    hint: 'Get the present first, then go home.',
    rows: ['..G.H', '.....', 'S....'],
    facing: 1,
  },
  {
    id: 'a3',
    mode: 'arrows',
    title: 'Round the tree',
    hint: 'A tree is in the way. Go round it.',
    rows: ['..H..', '.TTT.', 'S.G..'],
    facing: 1,
  },
  {
    id: 'a4',
    mode: 'arrows',
    title: 'Two presents',
    hint: 'Two presents this time. Which one will you fetch first?',
    rows: ['G..H', 'T.T.', 'S..G'],
    facing: 1,
  },
  {
    id: 'a5',
    mode: 'arrows',
    title: 'The snowy maze',
    hint: 'Follow the path with your finger before you press.',
    rows: ['S.TG..', 'T.T.T.', 'G...T.', 'TTT.T.', '....TH'],
    facing: 1,
  },

  // ── Robot: forward and turn ──────────────────────────────────────
  {
    id: 'r1',
    mode: 'robot',
    title: 'Forward!',
    hint: 'This robot drives forward, the way its red nose points.',
    rows: ['.....', 'S..H.', '.....'],
    facing: 1,
  },
  {
    id: 'r2',
    mode: 'robot',
    title: 'Turn on the spot',
    hint: 'Turning does not move the robot. After a turn you still need “forward”.',
    rows: ['...H.', '.....', 'S....'],
    facing: 1,
  },
  {
    id: 'r3',
    mode: 'robot',
    title: 'Present on the corner',
    hint: 'Stand up and pretend to be the robot. Left or right?',
    rows: ['H..G.', '.TTT.', '...S.'],
    facing: 3,
  },
  {
    id: 'r4',
    mode: 'robot',
    title: 'Two deliveries',
    hint: 'Try one present first. If it works, add the next part.',
    rows: ['.G.T.', '.T...', '.T.TH', 'S..G.'],
    facing: 0,
  },
  {
    id: 'r5',
    mode: 'robot',
    title: 'Back streets',
    hint: 'Plan it on paper first. Real robot coders do that too.',
    rows: ['..G..T', '.TTT..', 'S.T..G', 'T.T.TT', '.....H'],
    facing: 0,
  },

  // ── Repeat: a long way with few blocks ───────────────────────────
  {
    id: 'p1',
    mode: 'repeat',
    title: 'The long road',
    hint: 'Eight steps, but only 2 blocks. Put “forward” inside a repeat.',
    rows: ['.........', 'S.......H', '.........'],
    facing: 1,
    maxBlocks: 2,
  },
  {
    id: 'p2',
    mode: 'repeat',
    title: 'The stairs',
    hint: 'One stair is: forward, turn right, forward, turn left. Now repeat it.',
    rows: ['TTT.H', 'TT..T', 'T..TT', '..TTT', 'S.TTT'],
    facing: 0,
    maxBlocks: 5,
  },
  {
    id: 'p3',
    mode: 'repeat',
    title: 'Round the square',
    hint: 'Visit the three corners and come back home. Every side is the same.',
    rows: ['G..G', '.TT.', '.TT.', 'B..G'],
    facing: 1,
    maxBlocks: 5,
  },
  {
    id: 'p4',
    mode: 'repeat',
    title: 'Two loops',
    hint: 'One loop for the first road, another loop for the second.',
    rows: ['TTTTT.H', 'TTTTT.T', 'TTTTT.T', 'TTTTT.T', 'TTTTT.T', 'S.....T'],
    facing: 1,
    maxBlocks: 7,
  },
  {
    id: 'p5',
    mode: 'repeat',
    title: 'Zigzag village',
    hint: 'Find the part that comes back again and again.',
    rows: ['TT..H', 'TT.TT', 'T.GTT', 'T.TTT', '.GTTT', '.TTTT', 'STTTT'],
    facing: 0,
    maxBlocks: 8,
  },
];

/** The levels of one mode. */
export function levelsOf(mode: Mode): Level[] {
  return LEVELS.filter((l) => l.mode === mode);
}
