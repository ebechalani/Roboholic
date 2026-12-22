/**
 * The cards of "Santa Snap": two cards at a time. Do they belong together?
 * Then the first hand on the button gets the point.
 */
import { PICTURES, type Picture } from './pictures';
import { pick, shuffled, type Rng } from './rng';

export type SnapLevel = 'slow' | 'fast' | 'words';

export const SNAP_LEVELS: Record<SnapLevel, { label: string; ages: string; seconds: number; rule: string }> = {
  slow: { label: 'Slow', ages: 'Ages 4–6', seconds: 3, rule: 'Two pictures the same? Hit your button!' },
  fast: { label: 'Fast', ages: 'Ages 7–9', seconds: 1.7, rule: 'Two pictures the same? Hit your button!' },
  words: { label: 'Words', ages: 'Ages 10 and up', seconds: 1.5, rule: 'Does the word say what the picture shows? Hit your button!' },
};

/** Points to win. */
export const SNAP_GOAL = 7;

export interface SnapTurn {
  left: Picture;
  right: Picture;
}

export const isSnap = (t: SnapTurn) => t.left.id === t.right.id;

/** Few pictures in one game, so that children know them all after a moment. */
export function snapPictures(rng: Rng): Picture[] {
  return shuffled(rng, PICTURES).slice(0, 8);
}

/**
 * The next two cards. After five turns without a pair there is always one. The
 * left card always changes: the same pair twice would look like no new turn.
 */
export function nextTurn(pictures: readonly Picture[], sincePair: number, rng: Rng, last: SnapTurn | null = null): SnapTurn {
  const left = pick(rng, pictures.filter((p) => p.id !== last?.left.id));
  if (sincePair >= 5 || rng() < 0.3) return { left, right: left };
  return { left, right: pick(rng, pictures.filter((p) => p.id !== left.id)) };
}
