/**
 * The rules of "Snowball Cannon": a ball flies with gravity and wind, and
 * knocks the coal off its place. The page draws whatever this says.
 */

export const CANNON_FIELD = { w: 960, h: 540, ground: 480 } as const;
/** Where the ball leaves, and how big it is. */
export const MUZZLE = { x: 80, y: 440 } as const;
export const BALL = 12;
export const COAL = 24;
const GRAVITY = 420;
/** Speed at full power. */
const FASTEST = 720;
/** One step of the calculation, in seconds: small, so a ball never jumps through a block. */
export const STEP = 1 / 120;

export interface Spot {
  x: number;
  y: number;
}

export interface Block extends Spot {
  w: number;
  h: number;
}

export interface CannonLevel {
  title: string;
  hint: string;
  coal: readonly Spot[];
  ice: readonly Block[];
  /** Pushes to the right when positive. */
  wind: number;
  shots: number;
}

export const CANNON_LEVELS: readonly CannonLevel[] = [
  { title: 'Warm up', hint: 'Aim, then fire. Too short? More power.', coal: [{ x: 420, y: 456 }], ice: [], wind: 0, shots: 5 },
  { title: 'Near and far', hint: 'Keep the angle and change only the power.', coal: [{ x: 330, y: 456 }, { x: 760, y: 456 }], ice: [], wind: 0, shots: 6 },
  {
    title: 'Over the wall',
    hint: 'A flat shot hits the ice. Aim higher.',
    coal: [{ x: 640, y: 456 }],
    ice: [{ x: 390, y: 310, w: 50, h: 170 }],
    wind: 0,
    shots: 6,
  },
  {
    title: 'On the shelf',
    hint: 'One is high, one hides under it.',
    coal: [{ x: 700, y: 256 }, { x: 760, y: 456 }],
    ice: [{ x: 640, y: 280, w: 130, h: 26 }],
    wind: 0,
    shots: 7,
  },
  {
    title: 'Storm from the front',
    hint: 'The wind pushes the ball back. Use more power.',
    coal: [{ x: 480, y: 456 }, { x: 720, y: 456 }],
    ice: [{ x: 580, y: 340, w: 44, h: 140 }],
    wind: -70,
    shots: 7,
  },
  {
    title: 'The coal castle',
    hint: 'Wind from behind now, and three to hit.',
    coal: [{ x: 500, y: 456 }, { x: 635, y: 306 }, { x: 850, y: 456 }],
    ice: [
      { x: 300, y: 370, w: 44, h: 110 },
      { x: 610, y: 330, w: 50, h: 150 },
    ],
    wind: 45,
    shots: 8,
  },
];

export interface Ball extends Spot {
  vx: number;
  vy: number;
}

/** The ball as it leaves the cannon. Angle in degrees above the ground, power from 0 to 100. */
export function fire(angle: number, power: number): Ball {
  const a = (angle * Math.PI) / 180;
  const v = (FASTEST * power) / 100;
  return { x: MUZZLE.x, y: MUZZLE.y, vx: v * Math.cos(a), vy: -v * Math.sin(a) };
}

export function fly(b: Ball, wind: number): Ball {
  const vx = b.vx + wind * STEP;
  const vy = b.vy + GRAVITY * STEP;
  return { x: b.x + vx * STEP, y: b.y + vy * STEP, vx, vy };
}

/** What the ball touches: a piece of coal (its number), something that stops it, or nothing. */
export function touches(b: Spot, level: CannonLevel, gone: readonly number[]): number | 'stop' | null {
  const hit = level.coal.findIndex((c, i) => !gone.includes(i) && Math.hypot(c.x - b.x, c.y - b.y) <= COAL + BALL);
  if (hit >= 0) return hit;
  for (const i of level.ice) {
    const dx = b.x - Math.max(i.x, Math.min(b.x, i.x + i.w));
    const dy = b.y - Math.max(i.y, Math.min(b.y, i.y + i.h));
    if (Math.hypot(dx, dy) <= BALL) return 'stop';
  }
  if (b.y >= CANNON_FIELD.ground - BALL) return 'stop';
  return b.x < -40 || b.x > CANNON_FIELD.w + 40 ? 'stop' : null;
}

/** A whole shot at once: its path and the coal it hits (or null). */
export function shoot(level: CannonLevel, angle: number, power: number, gone: readonly number[] = []): { path: Spot[]; hit: number | null } {
  let b = fire(angle, power);
  const path: Spot[] = [{ x: b.x, y: b.y }];
  // Twenty seconds are more than any ball needs.
  for (let i = 0; i < 20 / STEP; i++) {
    b = fly(b, level.wind);
    path.push({ x: b.x, y: b.y });
    const t = touches(b, level, gone);
    if (t !== null) return { path, hit: t === 'stop' ? null : t };
  }
  return { path, hit: null };
}
