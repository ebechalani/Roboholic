/**
 * The rules of "Reindeer Race": tap to gallop while the light says GO, and
 * stand still when it says STOP. A tap on STOP slides you back on the ice.
 */
import type { Rng } from './rng';

/** Gallops from the start to the finish: about ten seconds of tapping, so the light changes a few times. */
export const RACE_LENGTH = 60;
/**
 * What a tap on STOP costs. Small children need a second to notice the light
 * and tap on until then: with more than this they run back and forth for ever.
 */
export const SLIP = 2;
/** Seconds after STOP in which a tap costs nothing: nobody can stop a finger at once. */
export const MERCY = 0.6;
/** Milliseconds between two taps of one player. No finger is faster, but a flat hand is five fingers at once. */
export const FASTEST = 60;
/**
 * In a challenge all teams of the TV race against each other, and a tablet is
 * one reindeer. How far it is to the finish: shorter for the small ones (level
 * 0), longer for the big ones (level 2).
 */
export const VERSUS_LENGTHS: readonly [number, number, number] = [40, RACE_LENGTH, 90];
/**
 * Milliseconds between two gallops of a reindeer in a challenge: eight in a
 * second, however many hands hammer on its tablet. So a team of two has a
 * chance against a team of five, and almost no race is over before the first
 * STOP.
 */
export const STRIDE = 125;
/** Points for coming home in a challenge. A reindeer on the way has fewer: no track is as long as this. */
export const HOME_POINTS = 1000;

export interface RaceState {
  places: number[];
  go: boolean;
  /** Seconds since the light changed, and until it changes again. */
  since: number;
  left: number;
  winner: number | null;
}

const goFor = (rng: Rng) => 2.2 + rng() * 2.8;
const stopFor = (rng: Rng) => 1.3 + rng() * 1.4;

export function newRace(players: number, rng: Rng): RaceState {
  return { places: Array(players).fill(0), go: true, since: 0, left: goFor(rng), winner: null };
}

/** Time goes by: the light changes. */
export function passTime(s: RaceState, dt: number, rng: Rng): RaceState {
  if (s.winner !== null) return s;
  if (s.left > dt) return { ...s, since: s.since + dt, left: s.left - dt };
  return { ...s, go: !s.go, since: 0, left: s.go ? stopFor(rng) : goFor(rng) };
}

export type TapResult = 'run' | 'slip' | 'nothing';

/** A player taps. `length`: how far it is to the finish. */
export function tap(s: RaceState, player: number, length = RACE_LENGTH): { state: RaceState; result: TapResult } {
  if (s.winner !== null || (!s.go && s.since < MERCY)) return { state: s, result: 'nothing' };
  const place = s.go ? s.places[player] + 1 : Math.max(0, s.places[player] - SLIP);
  const places = s.places.map((p, i) => (i === player ? place : p));
  return { state: { ...s, places, winner: place >= length ? player : null }, result: s.go ? 'run' : 'slip' };
}

/**
 * A tap in a challenge at this moment (in milliseconds). `due`: when the
 * reindeer can gallop again. A tap may come one stride early, so that hands
 * without a steady beat lose nothing. Returns the new `due`, or null for a tap
 * that the reindeer is too slow for.
 */
export function stride(due: number, at: number): number | null {
  return at < due - STRIDE ? null : Math.max(due, at) + STRIDE;
}

/**
 * The light of a challenge: the seconds after GO at which it changes, to STOP
 * first. Every tablet makes this list from the same seed and reads it by the
 * clock, so the whole room has the same light, also a tablet that comes late.
 */
export function lightPlan(rng: Rng, seconds: number): number[] {
  const changes: number[] = [];
  for (let t = 0, go = true; t <= seconds; go = !go) {
    t += go ? goFor(rng) : stopFor(rng);
    changes.push(t);
  }
  return changes;
}

/** What that light says so many seconds after GO: the part of a RaceState that the time changes. */
export function lightAt(changes: readonly number[], t: number): Pick<RaceState, 'go' | 'since' | 'left'> {
  let n = 0;
  while (n < changes.length && changes[n] <= t) n++;
  return { go: n % 2 === 0, since: Math.max(0, t - (n > 0 ? changes[n - 1] : 0)), left: n < changes.length ? changes[n] - t : Infinity };
}

/**
 * The points of a team in a challenge: more is better. On the way they are its
 * gallops so far. `spare`: the milliseconds that were left on the clock when
 * its reindeer came home (null on the way); every tenth of a second is a point
 * more, so who is home earlier is in front.
 */
export function versusPoints(place: number, length: number, spare: number | null): number {
  if (spare === null) return Math.max(0, Math.min(length - 1, Math.round(place)));
  return HOME_POINTS + Math.max(0, Math.round(spare / 100));
}
