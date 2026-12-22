import { describe, expect, it } from 'vitest';
import {
  COMMANDS,
  LEVELS,
  MAX_TIMES,
  countBlocks,
  fewestOrders,
  levelsOf,
  readWorld,
  runProgram,
  type Block,
  type Command,
  type Level,
} from '@/lib/christmas/reindeer';

const order = (command: Command): Block => ({ kind: 'order', command });
const orders = (...commands: Command[]): Block[] => commands.map(order);
const repeat = (times: number, ...body: Command[]): Block => ({ kind: 'repeat', times, body });
const level = (id: string): Level => LEVELS.find((l) => l.id === id)!;

/** One way through each Repeat level that respects its limit on blocks. */
const REPEAT_SOLUTIONS: Record<string, Block[]> = {
  p1: [repeat(8, 'forward')],
  p2: [repeat(4, 'forward', 'turnRight', 'forward', 'turnLeft')],
  p3: [repeat(4, 'forward', 'forward', 'forward', 'turnLeft')],
  p4: [repeat(5, 'forward'), order('turnLeft'), repeat(5, 'forward'), order('turnRight'), order('forward')],
  p5: [repeat(3, 'forward', 'forward', 'turnRight', 'forward', 'turnLeft'), order('turnRight'), order('forward')],
};

describe('Code the Reindeer: the levels', () => {
  it('has five levels of each kind, with unique ids', () => {
    for (const mode of ['arrows', 'robot', 'repeat'] as const) expect(levelsOf(mode)).toHaveLength(5);
    expect(new Set(LEVELS.map((l) => l.id)).size).toBe(LEVELS.length);
  });

  it.each(LEVELS.map((l) => [l.id, l] as const))('%s has a proper map', (_id, l) => {
    const width = l.rows[0].length;
    for (const row of l.rows) {
      expect(row).toHaveLength(width);
      expect(row).toMatch(/^[SHBGT.]+$/);
    }
    const marks = l.rows.join('');
    const count = (c: string) => [...marks].filter((m) => m === c).length;
    // One start and one house: two places, or one place that is both.
    expect(count('B') === 1 ? count('S') + count('H') : count('S') === 1 && count('H') === 1 ? 0 : -1).toBe(0);
    expect(l.hint.length).toBeGreaterThan(10);
  });

  it.each(LEVELS.filter((l) => l.mode !== 'repeat').map((l) => [l.id, l] as const))('%s can be solved', (_id, l) => {
    const best = fewestOrders(l);
    expect(best, l.id).not.toBeNull();
    expect(best!).toBeLessThanOrEqual(22);
  });

  it('gets harder inside each kind', () => {
    for (const mode of ['arrows', 'robot'] as const) {
      const best = levelsOf(mode).map((l) => fewestOrders(l)!);
      expect(best, mode).toEqual([...best].sort((a, b) => a - b));
    }
  });

  it.each(levelsOf('repeat').map((l) => [l.id, l] as const))('%s needs a repeat, and one fits its limit', (_id, l) => {
    const solution = REPEAT_SOLUTIONS[l.id];
    expect(countBlocks(solution)).toBeLessThanOrEqual(l.maxBlocks!);
    expect(runProgram(l, solution).outcome).toBe('home');
    for (const b of solution) if (b.kind === 'repeat') expect(b.times).toBeLessThanOrEqual(MAX_TIMES);
    // Without a repeat the limit would be too tight.
    expect(fewestOrders(l)!).toBeGreaterThan(l.maxBlocks!);
  });
});

describe('Code the Reindeer: running a program', () => {
  it('walks, picks up the present and goes home', () => {
    const { frames, outcome } = runProgram(level('a2'), orders('up', 'up', 'right', 'right', 'right', 'right'));
    expect(outcome).toBe('home');
    expect(frames.map((f) => f.event)).toEqual(['start', 'move', 'move', 'move', 'gift', 'move', 'home']);
  });

  it('does not count the house while presents are still outside', () => {
    const { outcome } = runProgram(level('a2'), orders('right', 'right', 'right', 'right', 'up', 'up'));
    expect(outcome).toBe('gifts-left');
  });

  it('stops at the first bump and says which block it was', () => {
    const { frames, outcome } = runProgram(level('a1'), orders('up', 'up', 'right'));
    expect(outcome).toBe('bump');
    const last = frames[frames.length - 1];
    expect(last.event).toBe('bump');
    expect(last.at).toEqual({ block: 1, inner: null });
    expect(frames).toHaveLength(3);
  });

  it('bumps into trees', () => {
    expect(runProgram(level('a3'), orders('up', 'right')).outcome).toBe('bump');
  });

  it('stops at home: orders after that are not carried out', () => {
    const { frames, outcome } = runProgram(level('a1'), orders('right', 'right', 'right', 'right', 'right', 'right'));
    expect(outcome).toBe('home');
    expect(frames).toHaveLength(4);
  });

  it('says so when the program is empty or stops too early', () => {
    expect(runProgram(level('a1'), []).outcome).toBe('empty');
    expect(runProgram(level('a1'), [repeat(3)]).outcome).toBe('empty');
    expect(runProgram(level('a1'), orders('right')).outcome).toBe('not-home');
  });

  it('turns on the spot, and always the short way round', () => {
    const { frames } = runProgram(level('r1'), orders('turnLeft', 'turnLeft', 'turnLeft', 'turnLeft', 'turnRight'));
    expect(frames.map((f) => f.facing)).toEqual([1, 0, 3, 2, 1, 2]);
    for (let i = 1; i < frames.length; i++) {
      expect(Math.abs(frames[i].angle - frames[i - 1].angle)).toBe(90);
      expect({ x: frames[i].x, y: frames[i].y }).toEqual({ x: 0, y: 1 });
    }
  });

  it('points at the order inside a repeat while it runs', () => {
    const { frames } = runProgram(level('p1'), [repeat(2, 'forward')]);
    expect(frames.map((f) => f.at)).toEqual([null, { block: 0, inner: 0 }, { block: 0, inner: 0 }]);
  });

  it('starts and ends in the same place on the square', () => {
    const world = readWorld(level('p3'));
    expect(world.start).toEqual(world.house);
    expect(world.gifts).toHaveLength(3);
  });

  it('offers only the orders each kind of level understands', () => {
    expect(COMMANDS.arrows).not.toContain('forward');
    expect(COMMANDS.robot).toEqual(['forward', 'turnLeft', 'turnRight']);
    expect(COMMANDS.repeat).toEqual(COMMANDS.robot);
  });
});
