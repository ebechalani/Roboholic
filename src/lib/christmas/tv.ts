/**
 * The live TV of the Christmas camp: what the tablets, the TVs and the server
 * have to agree on. A group is an animal in a colour: no child types a name,
 * and small children find their group without reading.
 */
import { GAMES, type GameId } from './games';

export type GroupId = 'red' | 'green' | 'gold' | 'blue' | 'purple' | 'white' | 'orange' | 'pink' | 'turquoise' | 'silver' | 'brown' | 'black';

export interface Group {
  id: GroupId;
  name: string;
  emoji: string;
  colour: string;
  /** Colour of the text on it. */
  ink: string;
}

/** Not called by their colours: inside the games Red, Green, Gold and Blue are the players of one tablet. */
export const GROUPS: readonly Group[] = [
  { id: 'red', name: 'Crab', emoji: '🦀', colour: '#D7263D', ink: '#FFFFFF' },
  { id: 'green', name: 'Frog', emoji: '🐸', colour: '#1E7A4B', ink: '#FFFFFF' },
  { id: 'gold', name: 'Lion', emoji: '🦁', colour: '#F4B41A', ink: '#14213D' },
  { id: 'blue', name: 'Whale', emoji: '🐳', colour: '#2467C2', ink: '#FFFFFF' },
  { id: 'purple', name: 'Octopus', emoji: '🐙', colour: '#6D3FD1', ink: '#FFFFFF' },
  { id: 'white', name: 'Rabbit', emoji: '🐰', colour: '#F4F7FF', ink: '#14213D' },
  { id: 'orange', name: 'Fox', emoji: '🦊', colour: '#E8711A', ink: '#14213D' },
  { id: 'pink', name: 'Unicorn', emoji: '🦄', colour: '#F08CC0', ink: '#14213D' },
  { id: 'turquoise', name: 'Butterfly', emoji: '🦋', colour: '#0A7D87', ink: '#FFFFFF' },
  { id: 'silver', name: 'Elephant', emoji: '🐘', colour: '#A9B4C6', ink: '#14213D' },
  { id: 'brown', name: 'Bear', emoji: '🐻', colour: '#7A4A26', ink: '#FFFFFF' },
  { id: 'black', name: 'Penguin', emoji: '🐧', colour: '#23262E', ink: '#FFFFFF' },
];

export const groupById = (id: unknown): Group | undefined => GROUPS.find((g) => g.id === id);

// ── Stars ────────────────────────────────────────────────────────

/** Stars that come at once. Of most games the best result counts, up to three stars, so playing the same quick game again brings nothing. */
export const MOST_STARS = 3;
/** In the big games every new level (or lock) is a new star. */
const LEVELS: Partial<Record<GameId, number>> = { reindeer: 15, escape: 5, cannon: 6 };
export const mostStars = (game: GameId) => LEVELS[game] ?? MOST_STARS;

export type Best = Partial<Record<GameId, number>>;

/** All the stars of a group: the best of every game, and what the coach gave. */
export function starsOf(best: Best, extra: number): number {
  return Math.max(0, Object.values(best).reduce((a, b) => a + b, 0) + extra);
}

/** What the coach gave, after another tap. A group never owes stars, or nobody would see the next one that it gets. */
export const byHand = (best: Best, extra: number, add: number) => Math.max(0 - starsOf(best, 0), Math.min(999, extra + add));

/** The levels that a group has done, in the games where every new one is a star. */
export type Levels = Partial<Record<GameId, string[]>>;

/** A result goes into `best`: a number of stars, or the name of a level. Returns how many new stars it brings. */
export function addResult(best: Best, levels: Levels, game: GameId, result: number | string): number {
  const had = best[game] ?? 0;
  let stars = result;
  if (typeof stars === 'string') {
    // Stars from another tablet of this group count as levels that nobody knows any more.
    const done = (levels[game] ??= Array.from({ length: had }, (_, i) => `${i}?`));
    if (!done.includes(stars)) done.push(stars);
    stars = done.length;
  }
  stars = Math.min(mostStars(game), stars);
  if (stars <= had) return 0;
  best[game] = stars;
  return stars - had;
}

type Steps = readonly [number, number, number];

/** How many of these steps were reached: `steps(12, [5, 10, 20])` is 2. */
export const steps = (value: number, at: Steps) => at.filter((n) => value >= n).length;

/** What it takes for one, two and three stars, in the games that count something. */
export const GOALS = {
  /** Decorations on the tree. */
  tree: [5, 10, 15],
  /** Lights that are on. */
  patterns: [4, 7, 10],
  /** Points in one round. */
  catcher: [15, 25, 40],
  /** Per cent of the quiz questions that the best team had right. */
  quiz: [40, 70, 90],
  /** Lines drawn by hand. */
  flake: [3, 8, 15],
  /** Races run. */
  race: [1, 3, 5],
  /** Per cent of the points that all teams together could have. */
  act: [25, 50, 75],
  /** Presents on the tower. */
  towerCalm: [5, 10, 20],
  towerQuick: [3, 6, 12],
} as const satisfies Record<string, Steps>;

const from = (s: Steps, what: string) => `${s[0]}, ${s[1]} or ${s[2]} ${what}`;
/** The same for the coach, in the order one, two and three stars. */
export const STAR_RULES: Partial<Record<GameId, string>> = {
  tree: from(GOALS.tree, 'decorations'),
  patterns: from(GOALS.patterns, 'lights'),
  reindeer: `every new level is a star, up to ${LEVELS.reindeer}`,
  memory: '6, 8 or 10 pairs',
  catcher: from(GOALS.catcher, 'points'),
  piano: 'Ode to Joy brings two, Jingle Bells three',
  quiz: `on a tablet: the best team has ${GOALS.quiz[0]}, ${GOALS.quiz[1]} or ${GOALS.quiz[2]} per cent right. On the TV you give the stars`,
  escape: `every lock is a star, up to ${LEVELS.escape}`,
  flake: from(GOALS.flake, 'lines drawn by hand'),
  maze: 'the small, the medium or the big maze',
  snap: 'the first, the second or the third level',
  race: from(GOALS.race, 'races'),
  act: `${GOALS.act[0]}, ${GOALS.act[1]} or ${GOALS.act[2]} per cent of all points, all teams together`,
  tower: `${from(GOALS.towerCalm, 'presents on Calm')}; ${from(GOALS.towerQuick, 'on Quick')}`,
  cannon: `every new level is a star, up to ${LEVELS.cannon}`,
};

// ── What a group tells ───────────────────────────────────────────

/** What a tablet tells about the game that is open. */
export interface Show {
  game: GameId | null;
  /** The line under the picture: '3 of 5 presents'. */
  line: string;
  /** For the bar; `of` is 0 when there is nothing to measure. */
  done: number;
  of: number;
  /** In a challenge (lib/christmas/challenge.ts): its number, 0 without one. */
  round: number;
  /** The points of the group in it, and whether it is through before the time is up. */
  score: number;
  finished: boolean;
}

export interface News {
  /** The time of the message: it goes up, so the same one is not told twice. */
  n: number;
  /** After the name of the group: 'finished the big maze in 0:42'. */
  text: string;
  /** New stars. */
  stars: number;
}

/** What everybody may read about a group. */
export interface Seat extends Show {
  /** The device that plays for the group now; '' for a group without one. */
  seat: string;
  best: Best;
  extra: number;
  news: News | null;
  /** The last picture, only when a TV cannot get it directly. */
  pic: string;
  /** When the device last said something (the clock of the server). */
  seen: number;
  /** When anything here changed, also stars by hand. */
  at: number;
  left: boolean;
}

export const EMPTY_SEAT: Seat = { seat: '', best: {}, extra: 0, game: null, line: '', done: 0, of: 0, round: 0, score: 0, finished: false, news: null, pic: '', seen: 0, at: 0, left: false };

/** A picture that goes through the database may not be bigger (as text). Most have 3,000 letters. */
export const MOST_PIC = 60_000;
const HOUR = 3_600_000;
/** How long a board lives: one camp day. */
export const BOARD_HOURS = 14;
/**
 * The day in Lebanon. Many tablets and laptops believe that they are in
 * California, and there midnight comes at ten in the morning. (In summer this
 * day begins at one o'clock at night, and nobody is there to see it.)
 */
const dayOf = (time: number) => Math.floor((time + 2 * HOUR) / (24 * HOUR));
/**
 * Whether a board still counts. Every day starts with a new one: one that
 * somebody tried the evening before must not come back and end in the middle
 * of the morning. `skew`: the clock of the server minus our own, which can be wrong.
 */
export function isOpen({ closes, skew }: { closes: number; skew: number }): boolean {
  const now = Date.now() + skew;
  return closes > now && dayOf(closes - BOARD_HOURS * HOUR) === dayOf(now);
}

const whole = (v: unknown, most: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(most, Math.round(v))) : 0);
/** One short line, without anything that is not a letter, a sign or a picture. */
const short = (v: unknown, most: number) =>
  typeof v === 'string'
    ? Array.from(v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' '))
        .slice(0, most)
        .join('')
        .trim()
    : '';
const isGame = (v: unknown): v is GameId => GAMES.some((g) => g.id === v);

/** The words of everything that the games say (`useStatus`, `useAward`). A test reads the games and finds new ones. */
const WORDS = new Set(
  (
    'a act all and are back bear bell bells best big bow bravo cake can candle cards carrot cleared coal cookie corner decoration decorations deliveries draw drew everybody far finished first forward found freely ' +
    'gallop get guess had heart hit home house hung in is it jingle joy level light lights line lines lit lock locks lollipop long loops marks maze medium milk moon moves music new ode of on open opened or over ' +
    'pairs penguin pick played playing point points present presents question questions quiz race races ran reindeer right road robot round santa scored shining small snap snowball snowballs snowflake snowman snowy so solved song spin ' +
    'spot square stacked stairs star steps stop streets sweet the times to together train tree turn twelve two up village wants way whole who with workshop your zigzag'
  ).split(' '),
);
/** Only words of our own games come on the TV. A tablet is in the hands of a child, and what it sends can be anything. */
function ours(line: string): string {
  const words = line.toLowerCase().split(/[\d\s:,.!?…“”]+/).filter(Boolean);
  // Seven digits are enough for every result, and too few for a phone number.
  return words.every((w) => WORDS.has(w)) && line.replace(/\D/g, '').length <= 7 ? line : '';
}

export function cleanBest(v: unknown): Best {
  const best: Best = {};
  if (typeof v !== 'object' || v === null) return best;
  for (const g of GAMES) {
    const n = whole((v as Record<string, unknown>)[g.id], mostStars(g.id));
    if (n > 0) best[g.id] = n;
  }
  return best;
}

/** What came from a tablet, with everything thrown out that does not belong there. */
export function cleanShow(v: Record<string, unknown>): Show {
  const of = whole(v.of, 999);
  return { game: isGame(v.game) ? v.game : null, line: ours(short(v.line, 70)), done: Math.min(of, whole(v.done, 999)), of, round: whole(v.round, Number.MAX_SAFE_INTEGER), score: whole(v.score, 99_999), finished: v.finished === true };
}

export function cleanNews(v: unknown): News | null {
  if (typeof v !== 'object' || v === null) return null;
  const { n, text, stars } = v as Record<string, unknown>;
  const line = ours(short(text, 90));
  return line ? { n: whole(n, Number.MAX_SAFE_INTEGER), text: line, stars: whole(stars, MOST_STARS) } : null;
}

/** A document from the database, whatever is in it. */
export function readSeat(v: Record<string, unknown>): Seat {
  return {
    ...cleanShow(v),
    seat: short(v.seat, 24),
    best: cleanBest(v.best),
    extra: typeof v.extra === 'number' && Number.isFinite(v.extra) ? Math.round(v.extra) : 0,
    news: cleanNews(v.news),
    pic: typeof v.pic === 'string' && v.pic.length <= MOST_PIC ? v.pic : '',
    seen: typeof v.seen === 'number' ? v.seen : 0,
    at: typeof v.at === 'number' ? v.at : 0,
    left: v.left === true,
  };
}

/**
 * What the TV may use in a day. The free plan allows 20,000 writes and 50,000
 * reads, and the whole academy lives on it.
 */
export const BUDGET = { writes: 12_000, reads: 30_000 } as const;
/** One board never gets all of it: whoever plays tricks with one number does not stop the others. */
export const ONE_BOARD = 0.75;
/**
 * Pictures through the database are spread over the day so that they need this
 * part of it. At `STOP_PICTURES` they end: tablets still have to come in, and
 * stars have to arrive.
 */
export const FOR_PICTURES = 0.6;
export const STOP_PICTURES = 0.8;
/** From here on no TV calls a tablet any more: what is left belongs to the stars and to groups that come in. */
export const STOP_CALLS = 0.88;
const CAMP_DAY = 5 * 3_600_000;
/** A TV that reaches no tablet directly calls again after a few seconds, then minutes, and then so often. */
export const CALL_AGAIN = 20 * 60_000;

/** How often one group may write to the database in a day. With a direct line to the TV it needs only a few. */
export const MOST_SAID = 600;

/** Who sends pictures through the database now: groups in the whole camp, groups on this board, and TVs that look at this board. */
export interface Crowd {
  all: number;
  here: number;
  tvs: number;
}

/**
 * Milliseconds until a group may send its next picture through the database:
 * longer, the more it sent. And when the Wi-Fi of the whole camp keeps devices
 * apart, all of them share what there is, so that it lasts until the evening.
 * The server reads once before every write, and then every TV reads.
 */
export function restBetween(said: number, crowd: Crowd): number {
  if (said >= MOST_SAID) return 600_000;
  const own = said < 150 ? 8_000 : said < 300 ? 15_000 : said < 450 ? 30_000 : 60_000;
  const pictures = FOR_PICTURES * Math.min(BUDGET.writes, BUDGET.reads / (1 + Math.max(1, crowd.tvs)));
  const share = Math.round((Math.max(crowd.all, crowd.here / ONE_BOARD) * CAMP_DAY) / pictures);
  return Math.max(own, Math.min(150_000, share));
}

/** The code on the TV: so many digits, never with a zero in front. Four would be easy to guess in a day. */
export const CODE_LENGTH = 5;
export const isCode = (v: unknown): v is string => typeof v === 'string' && v.length === CODE_LENGTH && /^[1-9]\d+$/.test(v);
/** The digits of what somebody typed, also on an Arabic keyboard. */
export const digits = (typed: string) => typed.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) & 15)).replace(/\D/g, '');

/** For the coach, when a tablet and a TV cannot reach each other directly. */
export const SLOW_TIPS: readonly string[] = [
  'Are both in the same Wi-Fi? A guest Wi-Fi often keeps devices apart: then use the hotspot of one phone for the TV and the tablets.',
  'The browser asks about devices on your local network: the answer must be Allow. After Block: tap the sign left of the address.',
  'Android with Chrome: Settings, Apps, Chrome, Permissions, allow “Nearby devices”.',
  'iPad: use Safari, or allow Chrome in Settings, Privacy & Security, Local Network.',
];

/** Columns and rows for so many groups on a wide screen. */
export function gridFor(count: number): { cols: number; rows: number } {
  if (count <= 1) return { cols: 1, rows: 1 };
  if (count === 2) return { cols: 2, rows: 1 };
  if (count <= 4) return { cols: 2, rows: 2 };
  if (count <= 6) return { cols: 3, rows: 2 };
  if (count <= 8) return { cols: 4, rows: 2 };
  if (count === 9) return { cols: 3, rows: 3 };
  return { cols: 4, rows: Math.ceil(count / 4) };
}
