/**
 * The tablet's side of the live TV. One group plays on this page. The games
 * tell their results here (`useStatus`, `award`), and the TV gets them
 * together with the live picture. As long as nobody asked for the TV, all of
 * this does nothing.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { GameId } from '@/lib/christmas/games';
import { readChallenge, stampOf, type Challenge } from '@/lib/christmas/challenge';
import { CALL_AGAIN, MOST_PIC, addResult, cleanBest, groupById, isOpen, starsOf, steps, type Best, type Group, type GroupId, type Levels, type News, type Show } from '@/lib/christmas/tv';
import { TvError, ask, askSkew, watch, type Doc } from './api';
import { Line, canCall, lock, lockBytes, pack, unlock } from './line';
import { takePicture } from './mirror';

// ── What the page shows about it ─────────────────────────────────

export interface OnAir {
  /** `waiting`: this tablet has its place, but there is no internet right now. */
  state: 'off' | 'waiting' | 'on';
  group: Group | null;
  code: string;
  stars: number;
  /** One sentence for the group, when something ended by itself. */
  notice: string;
  /** The whole screen of this computer is on the TV. */
  sharing: boolean;
  /** No direct line to a TV: it gets a picture only now and then. */
  slow: boolean;
}

const OFF: OnAir = { state: 'off', group: null, code: '', stars: 0, notice: '', sharing: false, slow: false };
let air = OFF;
const listeners = new Set<() => void>();
function change(part: Partial<OnAir>): void {
  air = { ...air, ...part };
  listeners.forEach((l) => l());
}

export const useOnAir = (): OnAir =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => air,
    () => OFF,
  );

export const clearNotice = () => change({ notice: '' });

// ── What the games tell ──────────────────────────────────────────

const NOTHING: Show = { game: null, line: '', done: 0, of: 0, round: 0, score: 0, finished: false };

/**
 * The points of this group in a challenge. They belong to the group and not
 * to the open game: a team that is through may look at another game, and a
 * page that is loaded again has not lost them.
 */
type Points = Pick<Show, 'round' | 'score' | 'finished'>;
const NO_POINTS: Points = { round: 0, score: 0, finished: false };
const POINTS = 'xmas-tv-points';
function storedPoints(): Points {
  try {
    const p = JSON.parse(window.sessionStorage.getItem(POINTS) ?? 'null') as Partial<Points> | null;
    return p && Number.isFinite(p.round) && Number.isFinite(p.score) ? { round: Number(p.round), score: Number(p.score), finished: p.finished === true } : NO_POINTS;
  } catch {
    return NO_POINTS;
  }
}
let points = typeof window === 'undefined' ? NO_POINTS : storedPoints();
/** What the group had when its game was opened: a game that starts anew in the same challenge does not take it away. */
let had = points;
function keepPoints(next: Points): void {
  points = next;
  try {
    window.sessionStorage.setItem(POINTS, JSON.stringify(next));
  } catch {
    // Where nothing can be stored, the points last as long as the page.
  }
}
/** Another group, or no TV any more: the points stay behind. */
function forgetPoints(): void {
  keepPoints(NO_POINTS);
  had = NO_POINTS;
  show = { ...show, ...NO_POINTS };
}

let show: Show = { ...NOTHING, ...points };
let news: News | null = null;

/** Which game is open. Said before the game is drawn, so that it does not wipe out the first line of the game. */
export function setGame(game: GameId | null): void {
  if (show.game === game) return;
  show = { ...NOTHING, ...points, game };
  // At once: the TV has to know it before the first picture of the new game comes.
  station?.told(true);
}

/** The line under the picture on the TV, like '3 of 5 presents'. With numbers there is a bar too. */
export function setStatus(line: string, done = 0, of = 0): void {
  if (show.line === line && show.done === done && show.of === of) return;
  show = { ...show, line, done, of };
  station?.told(false);
}

/** The same, for a game that knows it when it is drawn. */
export function useStatus(line: string, done = 0, of = 0): void {
  useEffect(() => setStatus(line, done, of), [line, done, of]);
}

/**
 * The points of this group in the challenge with this number (`useVersus` in
 * versus.tsx has it). `finished`: through before the time is up.
 */
export function setScore(round: number, score: number, finished = false): void {
  // The game was opened again in the same challenge: it counts from nothing, and the group keeps what it had.
  const before = had.round === round ? had : NO_POINTS;
  const next: Points = { round, score: Math.max(score, before.score), finished: finished || before.finished };
  if (show.round === next.round && show.score === next.score && show.finished === next.finished) return;
  // Who is through says it at once: the others may be waiting for it.
  const through = next.finished && !(show.round === round && show.finished);
  keepPoints(next);
  show = { ...show, ...next };
  station?.told(through);
}

/** A game begins in the challenge with this number, perhaps not for the first time: what the group has there already is the least it can have. */
export function openRound(round: number): void {
  had = points.round === round ? points : NO_POINTS;
}

/** The points that this group has in the challenge with this number. */
export const scoreNow = (round: number) => (show.round === round ? show.score : 0);

/** The time is up: the TV has to know the last points now, also the one that no direct line reaches. */
export const lastScore = () => station?.last();

/**
 * Something is finished: `text` comes after the name of the group. The words
 * must be in the list of lib/christmas/tv.ts. With a number of stars the best
 * result of the game counts; with the name of a level every new level is a star.
 */
export function award(game: GameId, result: number | string, text: string): void {
  if (station) return station.award(game, result, text);
  // No internet right now, but the group has a place: its stars wait there.
  const place = air.state === 'waiting' ? stored() : null;
  if (place) win(place, game, result);
}

/**
 * `award`, once every time `finished` turns true. A group that comes on the TV
 * with a finished game gets its stars at once, but not for the game of the
 * group before.
 */
export function useAward(game: GameId, finished: boolean, result: number | string, text: string): void {
  const playing = useOnAir().state !== 'off';
  const latest = useRef({ result, text });
  const given = useRef(false);
  useEffect(() => {
    latest.current = { result, text };
  });
  useEffect(() => {
    if (!finished) given.current = false;
    else if (playing && !given.current) {
      given.current = true;
      award(game, latest.current.result, latest.current.text);
    }
  }, [game, finished, playing]);
}

/**
 * The same for a game without an end: stars at these steps, each of them once.
 * After a new start (0) they count again. A group that goes on with the tree of
 * the group before gets only the steps that it makes itself.
 */
export function useSteps(game: GameId, value: number, at: readonly [number, number, number], text: string): void {
  const { state, group } = useOnAir();
  const player = state === 'off' ? undefined : group?.id;
  const most = useRef(0);
  const others = useRef(0);
  const last = useRef(player);
  const reached = steps(value, at);
  useEffect(() => {
    if (value === 0) most.current = others.current = 0;
    if (!player) return;
    if (last.current && last.current !== player) others.current = most.current;
    last.current = player;
    if (reached <= most.current) return;
    most.current = reached;
    award(game, reached - others.current, text);
  }, [game, value, reached, text, player]);
}

// ── The challenge ────────────────────────────────────────────────

export interface Round {
  /** The game that all groups of the TV play against each other, as the server says it. null without one. */
  challenge: Challenge | null;
  /** The clock of the server minus our own. */
  skew: number;
}

const NO_ROUND: Round = { challenge: null, skew: 0 };
let round = NO_ROUND;
/** The board whose challenge `round` holds. */
let roundOf = '';
const roundListeners = new Set<() => void>();
function setRound(next: Round): void {
  if (next.skew === round.skew && JSON.stringify(next.challenge) === JSON.stringify(round.challenge)) return;
  round = next;
  roundListeners.forEach((l) => l());
}

/** No TV any more: its challenge is not ours. */
function forgetRound(): void {
  roundOf = '';
  setRound(NO_ROUND);
}

export const useRound = (): Round =>
  useSyncExternalStore(
    (l) => {
      roundListeners.add(l);
      return () => roundListeners.delete(l);
    },
    () => round,
    () => NO_ROUND,
  );

// ── The place on the TV ──────────────────────────────────────────

interface Place {
  code: string;
  board: string;
  /** Opens the notes with the calls. */
  lineKey: string;
  closes: number;
  /** The clock of the server minus our own: a tablet from the drawer can be days wrong. */
  skew: number;
  group: GroupId;
  /** This page. It is a new one after every reload, so the TV knows that it has to call again. */
  seat: string;
  key: string;
  best: Best;
  extra: number;
  levels: Levels;
}

const STORE = 'xmas-tv-place';

function stored(): Place | null {
  try {
    const p = JSON.parse(window.localStorage.getItem(STORE) ?? 'null') as Place | null;
    return p && isOpen(p) && groupById(p.group) ? p : null;
  } catch {
    return null;
  }
}
function store(p: Place | null): void {
  try {
    if (p) window.localStorage.setItem(STORE, JSON.stringify(p));
    else window.localStorage.removeItem(STORE);
  } catch {
    // Private windows may refuse. The place then lasts until the page is closed.
  }
}

/** A result goes into the place. Returns how many new stars it brings. */
function win(place: Place, game: GameId, result: number | string): number {
  const stars = addResult(place.best, place.levels, game, result);
  store(place);
  change({ stars: starsOf(place.best, place.extra) });
  return stars;
}

interface Tv {
  line: Line;
  /** The number of its call. */
  n: number;
  /** When the last picture went out that it has not drawn yet; 0 when it is ready. */
  busy: number;
  /** Something changed since its last picture. */
  behind: boolean;
  /** How long it wants to wait between two pictures. */
  every: number;
  next: number;
  /** It cannot unpack. */
  plain: boolean;
}

/** A TV that no direct line reaches gets pictures through the database. It keeps calling; after this time it is gone. */
const FORGET_SLOW = CALL_AGAIN * 1.2;
/** In the same house a direct line opens two or three seconds after the call. After this time the TV gets a picture the other way. */
const SLOW_AFTER = 7000;
/** Milliseconds during which a result is news. A TV that comes later sees the stars and hears no fanfare. */
const FRESH = 5000;
/** More lines than any camp has TVs are not good for a tablet. */
const MOST_LINES = 12;

class Station {
  private readonly tvs = new Map<string, Tv>();
  /** TVs that no direct line reached: which call it was, and when. */
  private readonly slow = new Map<string, { call: number; at: number }>();
  private readonly stopWatching: () => void;
  private readonly stopListening: () => void;
  /** A TV said that there is a challenge which we do not know: worth a look, also where the database may only be asked. */
  private hinted = false;
  private lookedAt = 0;
  private readonly eyes: MutationObserver;
  private readonly beat: number;
  private readonly night: number;
  private sayTimer = 0;
  private saying = false;
  private telling = 0;
  private pending = false;
  private urgent = false;
  /** Coming in counts too: the server does not listen to a tablet twice in a second. (Not the time of day: a tablet from the drawer sets its clock when it finds the Wi-Fi.) */
  private lastSaid = performance.now();
  /** How long to wait before the database is asked again. The server says it. */
  private rest = 8000;
  private lastPic = '';
  private taking = false;
  /** Not before this moment: a slow tablet sends fewer pictures, because the game comes first. */
  private calm = 0;
  private over = false;
  private screen: MediaStream | null = null;
  /** Since when nobody sees this page; 0 when it is in front. */
  private awayAt = 0;
  /** The TVs that had a line when the page went dark. */
  private had: string[] = [];
  /** The TVs to look for after a pause; null when that is done. */
  private missed: string[] | null = null;

  constructor(readonly place: Place) {
    this.stopWatching = watch(place, 'links', { field: 'seat', is: place.seat }, (docs) => docs.forEach((d) => void this.called(d)));
    this.stopListening = watch(place, 'groups', { field: 'kind', is: 'challenge' }, (docs) => this.heard(docs), this.curious);
    // The same TV as before (the Wi-Fi was away for a moment): the challenge that runs goes on, and the game under the fingers with it.
    const running = roundOf === place.board ? round.challenge : null;
    roundOf = place.board;
    setRound({ challenge: running, skew: place.skew });
    if (running) void this.setClock();
    this.eyes = new MutationObserver(this.changed);
    this.eyes.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    window.addEventListener('scroll', this.changed, { passive: true });
    window.addEventListener('resize', this.changed);
    window.addEventListener('input', this.changed, true);
    window.addEventListener('storage', this.elsewhere);
    document.addEventListener('visibilitychange', this.seen);
    window.addEventListener('online', this.seen);
    this.beat = window.setInterval(this.tick, 50);
    // A tablet can stay on all night, and then its TV is gone. (As long as one shows us it is not over, whatever our clock says.)
    this.night = window.setInterval(() => isOpen(this.place) || this.live().length > 0 || end(''), 60_000);
  }

  stop(): void {
    if (this.over) return;
    this.over = true;
    this.stopWatching();
    this.stopListening();
    this.eyes.disconnect();
    window.removeEventListener('scroll', this.changed);
    window.removeEventListener('resize', this.changed);
    window.removeEventListener('input', this.changed, true);
    window.removeEventListener('storage', this.elsewhere);
    document.removeEventListener('visibilitychange', this.seen);
    window.removeEventListener('online', this.seen);
    window.clearInterval(this.beat);
    window.clearInterval(this.night);
    window.clearTimeout(this.sayTimer);
    window.clearTimeout(this.telling);
    this.screen?.getTracks().forEach((t) => t.stop());
    this.tvs.forEach((tv) => tv.line.close());
    this.tvs.clear();
  }

  // ── The challenge ──

  /** Asking costs the free plan something: only after a hint, and once a minute. */
  private readonly curious = () => {
    const now = performance.now();
    if (!this.hinted && this.lookedAt > 0 && now - this.lookedAt < 60_000) return false;
    this.hinted = false;
    this.lookedAt = now;
    return true;
  };

  private heard(docs: readonly Doc[]): void {
    if (this.over) return;
    const challenge = docs.map((d) => readChallenge(d.data)).find((c) => c !== null) ?? null;
    const isNew = challenge !== null && challenge.n !== round.challenge?.n;
    setRound({ challenge, skew: this.place.skew });
    if (isNew) void this.setClock();
  }

  /** A new challenge: what time is it really? */
  private async setClock(): Promise<void> {
    try {
      const skew = await askSkew();
      if (this.over) return;
      this.place.skew = skew;
      store(this.place);
      setRound({ ...round, skew });
    } catch {
      // Then with the clock from the moment this tablet came in.
    }
  }

  last(): void {
    this.tellAll();
    if (this.slowTvs() > 0) this.write(true);
  }

  // ── Results ──

  /** The line under the picture changed. `now`: do not wait, there is news or another game. */
  told(now: boolean): void {
    if (now) this.tellAll();
    // Some lines change with every tap: a few times a second is enough.
    else this.telling ||= window.setTimeout(this.tellAll, 200);
    if (this.slowTvs() > 0) this.write(false);
  }

  /** The place has stars that the database does not know yet. */
  save(): void {
    this.write(true);
  }

  private readonly tellAll = () => {
    window.clearTimeout(this.telling);
    this.telling = 0;
    this.tvs.forEach((tv) => this.tell(tv));
  };

  private tell(tv: Tv): void {
    tv.line.send({ t: 'now', ...show, best: this.place.best, news: news && Date.now() - news.n < FRESH ? news : null });
  }

  award(game: GameId, result: number | string, text: string): void {
    const stars = win(this.place, game, result);
    news = { n: Math.max(Date.now(), (news?.n ?? 0) + 1), text, stars };
    this.told(true);
    if (stars > 0) this.write(true);
  }

  private extra(extra: unknown): void {
    if (typeof extra !== 'number' || extra === this.place.extra) return;
    this.place.extra = extra;
    store(this.place);
    change({ stars: starsOf(this.place.best, extra) });
  }

  // ── Through the database ──

  private slowTvs(): number {
    const now = Date.now();
    let n = 0;
    this.slow.forEach((s) => {
      if (now - s.at < FORGET_SLOW) n++;
    });
    return n;
  }

  private lookSlow(): void {
    const slow = this.slowTvs() > 0;
    if (!this.over && air.slow !== slow) change({ slow });
  }

  private write(urgent: boolean): void {
    this.pending = true;
    if (urgent && !this.urgent) {
      this.urgent = true;
      window.clearTimeout(this.sayTimer);
      this.sayTimer = 0;
    }
    // One at a time: say() looks at its end whether there is more.
    if (this.over || this.sayTimer || this.saying) return;
    const rest = this.urgent ? 2500 : this.rest;
    this.sayTimer = window.setTimeout(() => void this.say(), Math.max(this.urgent ? 250 : 1200, this.lastSaid + rest - performance.now()));
  }

  private async say(): Promise<void> {
    if (this.saying) return this.write(true);
    window.clearTimeout(this.sayTimer);
    this.sayTimer = 0;
    this.saying = true;
    this.pending = false;
    this.urgent = false;
    this.lastSaid = performance.now();
    const { code, group, seat, key, best } = this.place;
    const slow = this.slowTvs() > 0;
    let pic = '';
    if (show.game && slow && document.visibilityState === 'visible') {
      try {
        const now = JSON.stringify(takePicture());
        if (now !== this.lastPic) pic = await lockBytes(this.place.lineKey, await pack(now));
        this.lastPic = now;
      } catch {
        // Then only the result goes out.
      }
      if (pic.length > MOST_PIC) pic = '';
      if (this.over) return;
    }
    try {
      const answer = await ask<{ extra: number; rest: number }>('say', { code, group, seat, key, slow, ...show, best, news, ...(pic ? { pic } : {}) });
      // Meanwhile this tablet left, and maybe it plays for another group.
      if (this.over) return;
      this.rest = answer.rest;
      this.extra(answer.extra);
      if (air.state === 'waiting') change({ state: 'on' });
    } catch (e) {
      if (this.refused(e)) return;
      // No internet, or too often: once more, later, with the picture.
      this.lastPic = '';
      this.rest = Math.max(8000, e instanceof TvError ? Number(e.data.rest) || 0 : 0);
      this.pending = true;
    }
    this.saying = false;
    if (this.pending && !this.over) this.write(false);
  }

  /** Whether the server says that this place is over. */
  private refused(e: unknown): boolean {
    if (this.over) return true;
    if (!(e instanceof TvError) || (e.status !== 410 && e.status !== 404)) return false;
    // This tablet has two seats, because it was loaded twice in a hurry: take a new one.
    if (e.data.gone === 'again') void comeBack();
    else end(e.status === 404 ? 'The TV has finished. See you next time!' : e.message);
    return true;
  }

  // ── Directly ──

  /** A TV calls. */
  private async called({ data }: Doc): Promise<void> {
    if (this.over) return;
    const viewer = String(data.viewer);
    const n = Number(data.n);
    // One of the two cannot connect at all: a very old browser.
    if (data.slow || !canCall()) this.reachSlowly(viewer, n);
    const old = this.tvs.get(viewer);
    if (!data.call || data.answered === n || old?.n === n || !canCall()) return;
    old?.line.close();
    if (!old && this.tvs.size >= MOST_LINES) {
      // The oldest one that never opened makes room.
      const dead = [...this.tvs.values()].find((tv) => !tv.line.open);
      if (!dead) return;
      dead.line.close();
    }

    const { code, group, seat, key, lineKey } = this.place;
    const line = new Line({
      onOpen: (open) => {
        if (open) {
          this.slow.delete(viewer);
          this.tell(tv);
          if (this.screen) void line.shareScreen(this.screen).catch(() => undefined);
          if (air.state !== 'on') change({ state: 'on' });
        } else if (this.tvs.get(viewer) === tv) this.tvs.delete(viewer);
        this.lookSlow();
      },
      onMessage: (m) => {
        if (m.t === 'drawn') tv.busy = 0;
        else if (m.t === 'want') {
          tv.every = Math.max(100, Math.min(5000, Number(m.every) || 200));
          tv.plain = m.plain === true;
          this.extra(m.extra);
        } else if (m.t === 'challenge') {
          // Everybody who knows the number could say this too: it is only a reason to look.
          if (m.is !== stampOf(round.challenge)) this.hinted = true;
        } else if (m.t === 'off') void this.say(); // Everybody who knows the number could say this. The server knows whether it is true.
      },
    });
    const tv: Tv = { line, n, busy: 0, behind: true, every: 200, next: 0, plain: false };
    this.tvs.set(viewer, tv);
    try {
      const call = await unlock(lineKey, String(data.call));
      window.setTimeout(() => {
        if (!line.open && (this.tvs.get(viewer) ?? tv) === tv) this.reachSlowly(viewer, n);
      }, SLOW_AFTER);
      await ask('link', { code, group, viewer, seat, key, n, answer: await lock(lineKey, await line.answer(call)) });
    } catch (e) {
      line.close();
      this.refused(e);
    }
  }

  private reachSlowly(viewer: string, call: number): void {
    const before = this.slow.get(viewer);
    if (this.over || before?.call === call) return;
    const now = Date.now();
    this.slow.set(viewer, { call, at: now });
    // A TV that only tries again has the last picture already.
    if (!before || now - before.at > FORGET_SLOW) {
      this.lastPic = '';
      this.write(true);
    }
    this.lookSlow();
  }

  private readonly changed = () => {
    this.tvs.forEach((tv) => (tv.behind = true));
    if (!this.pending && this.slowTvs() > 0) this.write(false);
  };

  private readonly tick = () => {
    // The page with all games is not worth a picture: nobody can read it in a tile. The TV shows the animal.
    if (this.taking || !show.game || this.tvs.size === 0) return;
    // Behind another window nothing happens. Only a TV that has just come still gets its first picture.
    const behind = document.visibilityState !== 'visible';
    const now = performance.now();
    if (now < this.calm) return;
    // A painted game changes without leaving a trace in the page.
    const painted = document.querySelector('canvas') !== null;
    const due: Tv[] = [];
    this.tvs.forEach((tv) => {
      if (behind && tv.next > 0) return;
      if (painted) tv.behind = true;
      if (tv.behind && tv.line.open && now >= tv.next && (tv.busy === 0 || now - tv.busy > 5000)) due.push(tv);
    });
    if (due.length === 0) return;
    this.taking = true;
    void this.send(due, now).finally(() => (this.taking = false));
  };

  private async send(due: readonly Tv[], start: number): Promise<void> {
    due.forEach((tv) => (tv.behind = false));
    let text: string;
    try {
      text = JSON.stringify(takePicture());
    } catch {
      return;
    }
    this.calm = start + (performance.now() - start) * 10;
    const packed = due.some((tv) => !tv.plain) ? await pack(text) : null;
    const plain = due.some((tv) => tv.plain) ? new TextEncoder().encode(text) : null;
    const now = performance.now();
    for (const tv of due) {
      tv.next = now + tv.every;
      if (tv.line.sendBytes((tv.plain ? plain : packed)!)) tv.busy = now;
      else tv.behind = true;
    }
  }

  // ── The whole screen of a laptop ──

  async share(): Promise<void> {
    // One window, not the whole desk with its messages.
    const wish: DisplayMediaStreamOptions & Record<string, unknown> = { video: { frameRate: { max: 12 }, height: { max: 1080 } }, audio: false, monitorTypeSurfaces: 'exclude', selfBrowserSurface: 'exclude' };
    const screen = await navigator.mediaDevices.getDisplayMedia(wish);
    if (this.over) return screen.getTracks().forEach((t) => t.stop());
    this.screen = screen;
    screen.getVideoTracks()[0]?.addEventListener('ended', () => this.unshare());
    this.tvs.forEach((tv) => void tv.line.shareScreen(screen).catch(() => undefined));
    change({ sharing: true });
  }

  unshare(): void {
    if (!this.screen) return;
    this.screen.getTracks().forEach((t) => t.stop());
    this.screen = null;
    this.tvs.forEach((tv) => {
      void tv.line.shareScreen(null).catch(() => undefined);
      tv.behind = true;
    });
    change({ sharing: false });
  }

  // ── Coming and going ──

  /** Another window of this browser took over (it has a new seat), or ended it. */
  private readonly elsewhere = (e: StorageEvent) => {
    if (e.key !== STORE || this.over) return;
    const now = stored();
    if (now?.seat === this.place.seat) return;
    this.stop();
    station = null;
    // The place went to another window, and with it the challenge and its points.
    forgetPoints();
    forgetRound();
    change({ ...OFF, notice: now ? 'Another window of this computer is on the TV now.' : '' });
  };

  /** The TVs with an open line. */
  private live(): string[] {
    return Array.from(this.tvs).flatMap(([viewer, tv]) => (tv.line.open ? [viewer] : []));
  }

  /** Back after a pause (the tablet slept, the Wi-Fi was away): when a TV does not answer any more, come in again. */
  private readonly seen = () => {
    const now = Date.now();
    if (document.visibilityState !== 'visible') {
      // The Wi-Fi can be back before somebody unlocks the screen: that is not when it went away.
      if (!this.awayAt) this.had = this.live();
      this.awayAt ||= now;
      // Nobody has to call a dark tablet: it comes in again by itself. (With a shared window the page is hidden all the time.)
      if (!this.screen) this.tvs.forEach((tv) => tv.line.send({ t: 'away' }));
      return;
    }
    // A short look at the tablet between two pauses does not end the search.
    if (!this.awayAt) this.missed ??= this.live();
    else if (now - this.awayAt > 5000) this.missed ??= this.had;
    this.awayAt = 0;
    this.tellAll();
    if (!this.missed) return;
    // A TV that is still there says something every four seconds.
    window.setTimeout(() => {
      if (this.over || !this.missed || document.visibilityState !== 'visible') return;
      const here = (viewer: string) => this.tvs.get(viewer)?.line.heardSince(now) === true;
      const all = this.missed.every(here) && Array.from(this.tvs.keys()).some(here);
      this.missed = null;
      if (!all) void comeBack();
    }, 5000);
  };
}

let station: Station | null = null;
let coming = 0;

function begin(place: Place): Station {
  station?.stop();
  store(place);
  // The seat is a new one: the TV would take the last result for a new one too.
  news = null;
  station = new Station(place);
  change({ ...OFF, state: 'on', group: groupById(place.group)!, code: place.code, stars: starsOf(place.best, place.extra) });
  return station;
}

/** Off the TV, with a reason when it was not the group's own wish. */
function end(notice: string): void {
  station?.stop();
  station = null;
  window.clearTimeout(coming);
  store(null);
  forgetPoints();
  forgetRound();
  change({ ...OFF, notice });
}

/** Tell the board that this tablet has left. When the server cannot be reached: again and again, for a few minutes. */
async function goodbye(place: Pick<Place, 'code' | 'group' | 'seat' | 'key' | 'best'>, tries = 0): Promise<void> {
  const { code, group, seat, key, best } = place;
  try {
    await ask('say', { code, group, seat, key, best, left: true });
  } catch (e) {
    const answered = e instanceof TvError && e.status > 0 && e.status < 500;
    if (!answered && tries < 7) window.setTimeout(() => void goodbye(place, tries + 1), 3000 * 2 ** tries);
  }
}

/** Take a place on the TV. Throws a TvError; `data.taken` says that another tablet plays for this group. */
export async function goOnAir(code: string, group: GroupId, force: boolean): Promise<void> {
  const before = station?.place ?? stored();
  const answer = await ask<Omit<Place, 'code' | 'group' | 'levels' | 'skew'> & { now: number }>('join', { code, group, force });
  // The TV of another room would show this tablet all day.
  if (before && (before.code !== code || before.group !== group)) {
    void goodbye(before);
    forgetPoints();
  }
  begin({ ...answer, best: cleanBest(answer.best), code, group, levels: {}, skew: answer.now - Date.now() });
}

/** Whether this tablet plays for a group on that TV already. */
export const hasPlace = (code: string) => stored()?.code === code;

/** After a reload: take the same place again. */
export async function comeBack(): Promise<void> {
  const place = stored();
  if (!place) {
    // This page was open all night: its TV is gone. (Where nothing can be stored, the place lasts as long as the page.)
    if (air.state !== 'off' && !(station && isOpen(station.place))) end('');
    return;
  }
  window.clearTimeout(coming);
  station?.stop();
  station = null;
  change({ ...OFF, state: 'waiting', group: groupById(place.group)!, code: place.code, stars: starsOf(place.best, place.extra) });
  const { code, group } = place;
  /** Somebody can press "leave" while we ask, and even take another animal. */
  const still = () => {
    const mine = stored();
    return mine?.code === code && mine.group === group ? mine : null;
  };
  try {
    const answer = await ask<Pick<Place, 'board' | 'lineKey' | 'closes' | 'seat' | 'key' | 'best' | 'extra'> & { now: number }>('join', { code, group, key: place.key });
    const mine = still();
    if (!mine) {
      void goodbye({ code, group, seat: answer.seat, key: answer.key, best: place.best });
      return;
    }
    const best = cleanBest(answer.best);
    const there = starsOf(best, 0);
    // Stars that were won just before the reload, or without internet, are not there yet.
    for (const [game, n] of Object.entries(mine.best) as [GameId, number][]) best[game] = Math.max(n, best[game] ?? 0);
    const now = begin({ ...mine, board: answer.board, lineKey: answer.lineKey, closes: answer.closes, seat: answer.seat, key: answer.key, extra: answer.extra, best, skew: answer.now - Date.now() });
    if (starsOf(best, 0) > there) now.save();
  } catch (e) {
    if (!still()) return;
    if (e instanceof TvError && (e.status === 404 || e.status === 410)) end(e.status === 404 ? '' : e.message);
    else coming = window.setTimeout(() => void comeBack(), 10_000);
  }
}

export async function leaveTv(): Promise<void> {
  const place = station?.place ?? stored();
  station?.stop();
  station = null;
  window.clearTimeout(coming);
  store(null);
  forgetPoints();
  forgetRound();
  change(OFF);
  if (place) await goodbye(place);
}

export const canShare = () => typeof navigator !== 'undefined' && canCall() && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
export const shareScreen = () => station?.share();
export const unshareScreen = () => station?.unshare();
