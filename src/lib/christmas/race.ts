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

/** A player taps. */
export function tap(s: RaceState, player: number): { state: RaceState; result: TapResult } {
  if (s.winner !== null || (!s.go && s.since < MERCY)) return { state: s, result: 'nothing' };
  const place = s.go ? s.places[player] + 1 : Math.max(0, s.places[player] - SLIP);
  const places = s.places.map((p, i) => (i === player ? place : p));
  return { state: { ...s, places, winner: place >= RACE_LENGTH ? player : null }, result: s.go ? 'run' : 'slip' };
}
