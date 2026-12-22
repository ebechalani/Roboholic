/**
 * A challenge on the live TV: the coach starts one game for all groups at the
 * same moment, the TV shows who is in front, and the best three win stars.
 * Everything a tablet has to know is one small note with a seed in it, so
 * every group gets the same presents, the same maze, the same questions.
 */
import { GAMES, type GameId } from './games';
import { groupById, type GroupId } from './tv';

export interface VersusGame {
  game: GameId;
  /** How long everybody plays. */
  seconds: number;
  /** What to do, for the countdown on the tablets and on the TV. */
  how: string;
}

/** The games that can be played as a challenge. Each of them counts points, and more is better. */
export const VERSUS: readonly VersusGame[] = [
  { game: 'race', seconds: 45, how: 'Tap fast on GO. Do not tap on STOP! Who is home first?' },
  { game: 'catcher', seconds: 60, how: 'Catch presents and stars. Keep away from the coal!' },
  { game: 'quiz', seconds: 160, how: 'Everybody gets the same question. Tap the right answer, and be quick!' },
  { game: 'memory', seconds: 120, how: 'Turn two cards and find the pairs. Who has them all first?' },
  { game: 'maze', seconds: 150, how: 'Find the presents, then bring Santa home. Be quick!' },
  { game: 'patterns', seconds: 90, how: 'Which light is missing? 10 points for every right one. Do not guess!' },
  { game: 'tower', seconds: 75, how: 'Tap to drop each present on the tower. The highest tower wins!' },
  { game: 'cannon', seconds: 90, how: 'Hit the coal with your snowballs. Mind the wind!' },
];

export const versusOf = (game: unknown): VersusGame | undefined => VERSUS.find((v) => v.game === game);

/** Under this name the note lies among the groups of the board: every TV listens there already. */
export const CHALLENGE_DOC = 'challenge';
/** Milliseconds from the tap of the coach to GO: every tablet has to hear of it, and the children have to look up. */
export const LEAD_IN = 9000;
/** After the end the TV waits so long for the last points: a tablet without a direct line needs a moment. */
export const LAST_WORD = 4500;
/** So long after its end a challenge is still on the screens. */
export const SHOWN_AFTER = 45_000;
/** When the coach stopped it, everybody only has to read that. */
const STOPPED_FOR = 5000;
/** Stars for the first, the second and the third. */
export const PRIZES: readonly number[] = [3, 2, 1];
export const MOST_SCORE = 99_999;
const MOST_SEED = 2 ** 31 - 1;

export type Level = 0 | 1 | 2;
export const LEVELS: readonly { level: Level; label: string; forWhom: string }[] = [
  { level: 0, label: 'Easy', forWhom: 'Ages 4–7' },
  { level: 1, label: 'Medium', forWhom: 'Ages 8–9' },
  { level: 2, label: 'Hard', forWhom: 'Ages 10 and up' },
];
export const readLevel = (v: unknown): Level => (v === 0 || v === 2 ? v : 1);

/** A group in the final order. */
export interface Place {
  group: GroupId;
  score: number;
  /** What it won. */
  stars: number;
}

export interface Challenge {
  /** A new number for every challenge: the time when it was made. */
  n: number;
  game: GameId;
  /** The same for everybody. */
  seed: number;
  /** How hard: 0 for the small ones, 1, or 2 for the big ones. Every game knows what that means for it. */
  level: Level;
  /** On the clock of the server. */
  starts: number;
  ends: number;
  /** Who came where: null until the TV of the coach has said it. */
  result: Place[] | null;
  /** The coach stopped it: nobody wins. */
  off: boolean;
}

const time = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const points = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(MOST_SCORE, Math.round(v))) : 0);

/** The groups in the order they were given, each of them once, without those that have no points. */
export function readRanks(v: unknown): { group: GroupId; score: number }[] {
  const ranks: { group: GroupId; score: number }[] = [];
  if (!Array.isArray(v)) return ranks;
  for (const one of v.slice(0, 40) as unknown[]) {
    if (typeof one !== 'object' || one === null) continue;
    const group = groupById((one as Record<string, unknown>).group)?.id;
    const score = points((one as Record<string, unknown>).score);
    if (group && score > 0 && ranks.every((r) => r.group !== group)) ranks.push({ group, score });
  }
  return ranks;
}

/** The stars for an order: only who has points can win. */
export const prizes = (ranks: readonly { group: GroupId; score: number }[]): Place[] => ranks.map((r, i) => ({ ...r, stars: PRIZES[i] ?? 0 }));

/** A note from the database, whatever is in it. */
export function readChallenge(v: unknown): Challenge | null {
  if (typeof v !== 'object' || v === null) return null;
  const { n, game, seed, level, starts, ends, result, off } = v as Record<string, unknown>;
  const c: Challenge = {
    n: time(n),
    game: GAMES.find((g) => g.id === game && versusOf(g.id))?.id ?? 'catcher',
    seed: Math.min(MOST_SEED, time(seed)),
    level: readLevel(level),
    starts: time(starts),
    ends: time(ends),
    result: Array.isArray(result) ? prizes(readRanks(result)) : null,
    off: off === true,
  };
  // The game has to be one of ours, and the times have to make sense: at most ten minutes.
  if (c.game !== game || !c.n || !c.seed || !c.starts || c.ends < c.starts || c.ends - c.starts > 600_000) return null;
  return c;
}

/** Changes whenever the note changes: a TV tells its tablets this much, and they look for the rest themselves. */
export const stampOf = (c: Challenge | null) => (c ? `${c.n} ${c.ends} ${c.result ? 1 : 0} ${c.off ? 1 : 0}` : '');

/** Whether note `a` says more than `b`: a later challenge, or the same one further on. */
export const saysMore = (a: Challenge | null, b: Challenge | null) => a !== null && (b === null || a.n > b.n || (a.n === b.n && Number(a.off || a.result !== null) > Number(b.off || b.result !== null)));

/** `soon`: the countdown. `go`: everybody plays. `over`: who has won? `gone`: nobody has to see it any more. */
export type Phase = 'soon' | 'go' | 'over' | 'gone';

/** `now`: on the clock of the server. */
export function phaseOf(c: Challenge, now: number): Phase {
  if (c.off) return now - c.ends < STOPPED_FOR ? 'over' : 'gone';
  if (!c.result && now < c.starts) return 'soon';
  if (!c.result && now < c.ends) return 'go';
  return now - c.ends < SHOWN_AFTER ? 'over' : 'gone';
}

/** When this phase ends by itself. */
export const phaseEnds = (c: Challenge, phase: Phase) => (phase === 'soon' ? c.starts : phase === 'go' ? c.ends : phase === 'over' ? c.ends + (c.off ? STOPPED_FOR : SHOWN_AFTER) : Infinity);

/** What a TV knows about a group in the challenge. */
export interface Entry {
  group: GroupId;
  score: number;
  /** When it had these points. */
  at: number;
}

/** Who is in front: more points first. With the same points it is the group that had them first. */
export function rank<T extends Entry>(entries: readonly T[]): T[] {
  return entries.filter((e) => e.score > 0).sort((a, b) => b.score - a.score || a.at - b.at);
}

/** 1 is '1st'. */
export function placeName(place: number): string {
  const tens = place % 100;
  const end = tens >= 11 && tens <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][place % 10] ?? 'th';
  return `${place}${end}`;
}

/** A medal for the first three. */
export const medal = (place: number) => ['🥇', '🥈', '🥉'][place - 1] ?? '';
