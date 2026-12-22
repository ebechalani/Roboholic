/** The strokes of "Snowflake Maker". One stroke is drawn twelve times: six arms, and each arm mirrored. */
import { randomInt, type Rng } from './rng';

export interface Stroke {
  /** Points from the middle of the flake; the flake reaches to 300. */
  points: [number, number][];
  colour: string;
  width: number;
}

export const FLAKE_R = 300;

/** The twelve places of a stroke, as SVG transforms. */
export const FLAKE_TURNS: readonly string[] = [0, 60, 120, 180, 240, 300].flatMap((a) => [`rotate(${a})`, `rotate(${a}) scale(-1 1)`]);

/** A stroke as an SVG path. A single tap becomes a dot. */
export function strokePath(points: readonly [number, number][]): string {
  const at = ([x, y]: readonly [number, number]) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  if (points.length === 1) return `M${at(points[0])} h0.1`;
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${at(p)}`).join(' ');
}

/** A flake drawn by the computer: a stem with pairs of twigs. */
export function surpriseFlake(rng: Rng, colours: readonly string[]): Stroke[] {
  const colour = () => colours[randomInt(rng, colours.length)];
  const long = 230 + rng() * 55;
  const strokes: Stroke[] = [{ points: [[0, 0], [0, -long]], colour: colour(), width: 10 }];
  const twigs = 3 + randomInt(rng, 3);
  for (let i = 1; i <= twigs; i++) {
    const y = -(long * i) / (twigs + 0.4);
    // Twigs stay inside their own slice of 30 degrees, so the arms never tangle.
    const reach = Math.min(-y * 0.45, 25 + rng() * 60);
    const lift = reach * (0.4 + rng() * 0.6);
    strokes.push({ points: [[0, y], [reach, y - lift]], colour: colour(), width: 7 });
    if (rng() < 0.4) strokes.push({ points: [[reach, y - lift]], colour: colour(), width: 18 });
  }
  return strokes.filter((s) => s.points.every(([x, y]) => Math.hypot(x, y) < FLAKE_R));
}
