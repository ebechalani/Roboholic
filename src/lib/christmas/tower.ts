/**
 * The rules of "Present Tower": a present slides to and fro, you drop it.
 * What hangs over the edge falls off, so the tower gets thinner and thinner.
 */

/** Width of the field. */
export const TOWER_W = 400;

export type TowerLevel = 'calm' | 'quick';

export const TOWER_LEVELS: Record<TowerLevel, { label: string; ages: string; width: number; speed: number; faster: number; top: number; near: number }> = {
  calm: { label: 'Calm', ages: 'Ages 4–7', width: 200, speed: 105, faster: 3, top: 320, near: 14 },
  quick: { label: 'Quick', ages: 'Ages 8 and up', width: 160, speed: 185, faster: 8, top: 430, near: 6 },
};

/**
 * In a challenge the coach chooses easy, medium or hard for all teams. The
 * calm tower is for the small and the middle children (it gets faster with
 * every present anyway), the quick one for the big ones.
 */
export const VERSUS_TOWER: readonly [TowerLevel, TowerLevel, TowerLevel] = ['calm', 'calm', 'quick'];

export interface Box {
  /** Left edge. */
  x: number;
  w: number;
}

export interface TowerState {
  boxes: Box[];
  over: boolean;
  /** Exact drops in a row. */
  streak: number;
  /** The piece that fell off in the last drop. */
  cut: Box | null;
}

export function newTower(level: TowerLevel): TowerState {
  const w = TOWER_LEVELS[level].width;
  return { boxes: [{ x: (TOWER_W - w) / 2, w }], over: false, streak: 0, cut: null };
}

/** How high the tower is, not counting the first present on the ground. */
export const towerHeight = (s: TowerState) => s.boxes.length - 1;

/**
 * The points of a team in a challenge: ten for every present of its highest
 * tower so far. The tower that is growing counts at once, and a new start
 * takes nothing away, so the points never go down.
 */
export const towerPoints = (best: number, s: TowerState) => 10 * Math.max(best, towerHeight(s));

/** How fast the next present slides. */
export function towerSpeed(level: TowerLevel, s: TowerState): number {
  const l = TOWER_LEVELS[level];
  return Math.min(l.top, l.speed + l.faster * towerHeight(s));
}

/** Where the sliding present is after `t` seconds: from wall to wall and back. */
export function slideX(level: TowerLevel, s: TowerState, t: number): number {
  const room = TOWER_W - s.boxes[s.boxes.length - 1].w;
  if (room <= 0) return 0;
  const way = (towerSpeed(level, s) * t) % (2 * room);
  // Every second present comes from the other side.
  const x = way <= room ? way : 2 * room - way;
  return s.boxes.length % 2 === 0 ? room - x : x;
}

/** Let the present go at `x`. */
export function drop(level: TowerLevel, s: TowerState, x: number): TowerState {
  if (s.over) return s;
  const { near, width } = TOWER_LEVELS[level];
  const under = s.boxes[s.boxes.length - 1];
  if (Math.abs(x - under.x) <= Math.min(near, under.w / 2)) {
    // Near enough counts as exact. Three in a row, and the tower grows a little wider again.
    const streak = s.streak + 1;
    const w = streak % 3 === 0 ? Math.min(width, under.w + 24) : under.w;
    const left = Math.max(0, Math.min(TOWER_W - w, under.x - (w - under.w) / 2));
    return { boxes: [...s.boxes, { x: left, w }], over: false, streak, cut: null };
  }
  const from = Math.max(x, under.x);
  const to = Math.min(x + under.w, under.x + under.w);
  if (to - from <= 2) return { ...s, over: true, streak: 0, cut: { x, w: under.w } };
  const cut = x < under.x ? { x, w: from - x } : { x: to, w: x + under.w - to };
  return { boxes: [...s.boxes, { x: from, w: to - from }], over: false, streak: 0, cut };
}
