/**
 * The TV's side of the live TV: it listens to the board, calls every tablet,
 * and hands the pictures to the tiles. Several TVs can show the same board.
 */
import { CHALLENGE_DOC, readChallenge, saysMore, stampOf, type Challenge } from '@/lib/christmas/challenge';
import { CALL_AGAIN, GROUPS, readSeat, cleanBest, cleanNews, cleanShow, groupById, starsOf, type Best, type GroupId, type News, type Seat, type Show } from '@/lib/christmas/tv';
import { TvError, ask, watch, type Doc } from './api';
import { isPicture } from './guard';
import { Line, canCall, lock, unlock, unlockBytes, unpack } from './line';
import type { Picture } from './mirror';

export interface At {
  code: string;
  board: string;
  lineKey: string;
}

/** A group as the TV shows it. */
export interface View extends Seat {
  id: GroupId;
  stars: number;
  /** `direct`: live. `slow`: a picture now and then. `calling`: not yet. */
  live: 'direct' | 'slow' | 'calling';
  /** When this TV last heard of the group (its own clock). */
  heard: number;
  /** The group wants to show a whole window of its computer. Somebody at the TV has to allow it. */
  asks: boolean;
  /** When this TV heard of the points that the group has in the challenge (its own clock). */
  scoredAt: number;
}

export interface Painter {
  /** null: the last picture is over, and there is no other one yet. */
  picture(p: Picture | null): void;
  screen(s: MediaStream | null): void;
}

/** A new one every time: another window of the same browser is another TV. */
const viewerId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Seconds until the next call when a tablet cannot be reached. Every call costs the free plan something. */
const AGAIN = [3, 10, 30, 90, 300];
const againAfter = (tries: number) => (tries > AGAIN.length ? CALL_AGAIN : AGAIN[tries - 1] * 1000);
/**
 * Three groups, ten minutes, and never a line: in this Wi-Fi no device reaches
 * another. Then one call is enough for a tablet that comes back. (A group that is
 * new gets them all: maybe somebody still has to press "Allow" on its tablet.)
 */
const HOPELESS = { groups: 3, after: 600_000 };

/** Milliseconds between two pictures of a group, and between two news: whatever a tablet sends, the TV never flashes and never rings all the time. */
const PICTURE_REST = 170;
const NEWS_REST = 3000;
/** News with stars are worth more. */
const STARS_REST = 600;

/** A picture that one of our games can have made. */
function readPicture(text: string): Picture {
  const picture: unknown = JSON.parse(text);
  if (!isPicture(picture)) throw new Error('This is not a picture of a game.');
  return picture;
}

/** What the callers tell the wall. */
interface Office {
  /** The line opened, broke or is tried again. `here`: the tablet was there until now. */
  turned(c: Caller, here: boolean): void;
  said(c: Caller, show: Show, news: News | null): void;
  bytes(c: Caller, bytes: Uint8Array): void;
  screen(c: Caller, s: MediaStream | null): void;
  extra(id: GroupId): number;
  /** What the tablet has to know about the challenge. */
  stamp(): string;
  /** Whether no call of this TV ever got through, and none to this group will. */
  hopeless(c: Caller): boolean;
}

/** The line to the tablet of one group. */
class Caller {
  line: Line | null = null;
  /** The stars that came over the line. The database may get them later. */
  best: Best = {};
  /** The tablet can have got the last call. Without internet it cannot. */
  sent = false;
  /** A picture that came while the TV still unpacks the one before. */
  packed: Uint8Array | null = null;
  unpacking = false;
  every = 200;
  private n = 0;
  private tries = 0;
  private timer = 0;
  /** When the line opened; 0 when it never did. */
  private openedAt = 0;
  /** The tablet said that nobody looks at it now. When it is back it takes a new seat, unless the line is still there. */
  private away = false;
  private over = false;

  constructor(
    private readonly at: At,
    private readonly viewer: string,
    readonly group: GroupId,
    readonly seat: string,
    private readonly wall: Office,
  ) {
    if (canCall()) void this.call();
    else void this.askForSlow();
  }

  get open(): boolean {
    return this.line?.open === true;
  }
  get slow(): boolean {
    return this.tries > 0;
  }
  /** It has called, and the answer is not here yet. */
  get waits(): boolean {
    return this.line !== null && !this.line.open;
  }

  /** `off`: the place of the tablet is gone. It asks the server why, and tells the group. */
  stop(off = false): void {
    this.over = true;
    window.clearTimeout(this.timer);
    const line = this.line;
    this.line = null;
    if (off) line?.send({ t: 'off' });
    // What was said last still has to leave the house.
    if (line) window.setTimeout(() => line.close(), off ? 300 : 0);
  }

  /** Tell the tablet how often a picture is welcome. */
  want(every = this.every): void {
    this.every = every;
    this.line?.send({ t: 'want', every, plain: typeof DecompressionStream === 'undefined', extra: this.wall.extra(this.group) });
  }

  /** There is something new about the challenge. The tablet asks the server what it is. */
  hint(): void {
    this.line?.send({ t: 'challenge', is: this.wall.stamp() });
  }

  /** The internet is back, or this window is in front again: do not wait until it is time. */
  hurry(): void {
    if (this.over || this.open || this.away || !canCall()) return;
    window.clearTimeout(this.timer);
    const line = this.line;
    this.line = null;
    line?.close();
    this.tries = 0;
    void this.call();
  }

  /** The tablet said something through the database: somebody plays on it again. */
  awake(): void {
    if (!this.away || this.open) return;
    this.away = false;
    this.hurry();
  }

  /** The tablet answered through the database. */
  async answered(data: Record<string, unknown>): Promise<void> {
    const line = this.line;
    if (!line || !data.answer || data.answered !== this.n || line.open) return;
    try {
      await line.accept(await unlock(this.at.lineKey, String(data.answer)));
    } catch {
      return; // Then the time runs out, and we call again.
    }
    // In the same house this takes a second or two, or it never works.
    if (line === this.line && !line.open) this.giveUpIn(12_000);
  }

  private async call(): Promise<void> {
    if (this.over) return;
    this.openedAt = 0;
    this.sent = false;
    const line = new Line({
      onOpen: (open) => {
        if (this.line !== line) return;
        window.clearTimeout(this.timer);
        if (open) {
          this.openedAt = Date.now();
          this.want();
          this.hint();
          this.wall.turned(this, true);
          return;
        }
        this.line = null;
        // A line that breaks all the time counts as one that does not work.
        if (this.openedAt && Date.now() - this.openedAt > 60_000) this.tries = 0;
        this.again(this.openedAt > 0);
      },
      onMessage: (m) => {
        this.away = m.t === 'away';
        if (m.t !== 'now') return;
        this.best = cleanBest(m.best);
        this.wall.said(this, cleanShow(m), cleanNews(m.news));
      },
      onBytes: (bytes) => this.wall.bytes(this, bytes),
      onScreen: (s) => this.wall.screen(this, s),
    });
    this.line = line;
    // Whatever a browser does with it: after this time there is another call.
    this.giveUpIn(30_000);
    try {
      const call = await lock(this.at.lineKey, await line.call());
      if (this.over || this.line !== line) return line.close();
      this.n = Date.now();
      this.giveUpIn(25_000);
      await ask('link', { code: this.at.code, group: this.group, viewer: this.viewer, seat: this.seat, n: this.n, call });
      this.sent = true;
    } catch (e) {
      // Without internet nothing arrives, so trying costs nothing: go on every 15 seconds.
      if (e instanceof TvError && e.status === 0) this.tries = Math.min(this.tries, 2);
      this.giveUpIn(0);
    }
  }

  private giveUpIn(ms: number): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      const line = this.line;
      if (!line || line.open) return;
      this.line = null;
      line.close();
      this.again();
    }, ms);
  }

  private again(here = false): void {
    if (this.over) return;
    this.tries++;
    this.wall.turned(this, here);
    if (this.away) this.tries = Math.max(this.tries, AGAIN.length);
    else if (this.sent && this.wall.hopeless(this)) this.tries = AGAIN.length + 1;
    this.timer = window.setTimeout(() => void this.call(), againAfter(this.tries));
  }

  /** A TV that cannot connect at all: pictures through the database only. */
  private async askForSlow(): Promise<void> {
    if (this.over) return;
    this.tries = 1;
    await ask('link', { code: this.at.code, group: this.group, viewer: this.viewer, seat: this.seat, n: Date.now(), slow: true }).catch(() => undefined);
    this.timer = window.setTimeout(() => void this.askForSlow(), CALL_AGAIN);
  }
}

export class Wall {
  private readonly viewer = viewerId();
  private readonly seats = new Map<GroupId, Seat>();
  /** What each group does now, whether it came over the line or through the database. */
  private readonly shows = new Map<GroupId, Show>();
  private readonly callers = new Map<GroupId, Caller>();
  private readonly painters = new Map<GroupId, Painter>();
  private readonly latest = new Map<GroupId, Picture>();
  private readonly screens = new Map<GroupId, MediaStream>();
  /** The groups whose window may be seen. */
  private readonly allowed = new Set<GroupId>();
  /** Pictures that wait for their turn. One is drawn at a time, so a slow TV slows the tablets down and not itself. */
  private readonly queue = new Map<GroupId, { picture: Picture; line: Line | null }>();
  private readonly told = new Map<string, number>();
  private readonly lastHeard = new Map<GroupId, number>();
  /** The points of each group in a challenge, and since when it has them. */
  private readonly scores = new Map<GroupId, { round: number; score: number; at: number }>();
  private challenge: Challenge | null = null;
  /** The challenge whose stars were told. */
  private prized = 0;
  private readonly drawnAt = new Map<GroupId, number>();
  private readonly toldAt = new Map<GroupId, number>();
  private readonly stops: (() => void)[];
  /** The seats that no call reached, as long as no line ever opened, and their groups. */
  private readonly lost = new Map<string, GroupId>();
  private lostSince = 0;
  private reached = false;
  private frame = 0;
  private telling = 0;
  private started = false;

  /** `screens`: false for a phone that only gives stars. It then calls no tablet. */
  constructor(
    readonly at: At,
    private readonly withScreens: boolean,
    private readonly on: { change(views: View[]): void; news(id: GroupId, news: News): void; challenge(c: Challenge | null): void },
  ) {
    this.stops = [watch(at, 'groups', null, (docs, complete) => this.groups(docs, complete))];
    if (!withScreens) return;
    this.stops.push(
      watch(
        at,
        'links',
        { field: 'viewer', is: this.viewer },
        (docs) => docs.forEach((d) => void this.callers.get(d.data.group as GroupId)?.answered(d.data)),
        () => Array.from(this.callers.values()).some((c) => c.waits),
      ),
    );
    window.addEventListener('online', this.hurry);
    document.addEventListener('visibilitychange', this.hurry);
    this.stops.push(() => {
      window.removeEventListener('online', this.hurry);
      document.removeEventListener('visibilitychange', this.hurry);
    });
  }

  private readonly hurry = (e: Event) => {
    // This can be another Wi-Fi now, and a better one.
    if (e.type === 'online') this.lost.clear();
    if (document.visibilityState === 'visible') this.callers.forEach((c) => c.hurry());
  };

  private readonly hopeless = (c: Caller) =>
    !this.reached &&
    new Set(this.lost.values()).size >= HOPELESS.groups &&
    Date.now() - this.lostSince > HOPELESS.after &&
    Array.from(this.lost).some(([seat, group]) => group === c.group && seat !== c.seat);

  /** `off`: the board is gone, and the tablets should know it at once. */
  stop(off = false): void {
    this.stops.forEach((s) => s());
    this.callers.forEach((c) => c.stop(off));
    this.callers.clear();
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.telling);
  }

  /** This tile draws the group from now on. Returns the way to stop. */
  paint(id: GroupId, painter: Painter): () => void {
    this.painters.set(id, painter);
    const last = this.latest.get(id);
    if (last) painter.picture(last);
    painter.screen(this.screenOf(id));
    return () => {
      if (this.painters.get(id) === painter) this.painters.delete(id);
    };
  }

  private screenOf(id: GroupId): MediaStream | null {
    return this.allowed.has(id) ? (this.screens.get(id) ?? null) : null;
  }

  /** Let the TV show the window that this group shares, until the group stops it. */
  allow(id: GroupId): void {
    this.allowed.add(id);
    this.painters.get(id)?.screen(this.screenOf(id));
    this.changed();
  }

  /** How often each tablet should send a picture, in milliseconds. */
  want(every: (id: GroupId) => number): void {
    this.callers.forEach((c, id) => {
      const ms = every(id);
      if (ms !== c.every) c.want(ms);
    });
  }

  /** There is something new about the challenge: from the database, or from the server that this TV has just asked. */
  note(challenge: Challenge | null): void {
    if (stampOf(challenge) === stampOf(this.challenge)) return;
    this.challenge = challenge;
    this.on.challenge(challenge);
    // A tablet that may only ask the database now and then asks at once.
    this.callers.forEach((c) => c.hint());
  }

  // ── What the database says ──

  private groups(docs: readonly Doc[], complete: boolean): void {
    const here = new Set<GroupId>();
    // The note about the challenge lies among the groups. It comes first: stars that were won in it arrive together with it.
    const note = docs.find((d) => d.id === CHALLENGE_DOC);
    const challenge = note ? readChallenge(note.data) : null;
    // What this TV started itself it knows already, and an older picture of the database does not take it back.
    if (!saysMore(this.challenge, challenge)) this.note(challenge);
    /** The stars that this group has just won in the challenge: they come together with its end. */
    const result = challenge && challenge.n !== this.prized ? challenge.result : null;
    const won = (id: GroupId) => result?.find((p) => p.group === id)?.stars ?? 0;
    if (result) this.prized = challenge!.n;
    for (const doc of docs) {
      const id = groupById(doc.id)?.id;
      if (!id) continue;
      here.add(id);
      const seat = readSeat(doc.data);
      const old = this.seats.get(id);
      this.seats.set(id, seat);
      if (seat.seen !== old?.seen) this.lastHeard.set(id, Date.now());

      const caller = this.callers.get(id);
      if (caller && (caller.seat !== seat.seat || seat.left)) {
        // A tablet that left knows it. Another one plays now, or the coach took this one off: it has to hear that.
        caller.stop(caller.seat !== seat.seat);
        this.callers.delete(id);
        this.screen(caller, null);
      }
      // What the tablet before showed does not come back: maybe it was taken off for it.
      if (old && seat.seat !== old.seat) this.forget(id);
      if (seat.seen !== old?.seen && !this.callers.get(id)?.open) {
        // A tablet that comes in again has a new seat without points in the database, and says its own a moment later.
        // Until then the TV keeps what it knows of the challenge that runs: the winners may be named in just that moment.
        const had = this.shows.get(id);
        const kept = this.challenge !== null && had?.round === this.challenge.n && seat.round !== had.round && seat.seat !== '' && !seat.left;
        const points = kept ? had : seat;
        this.does(id, { game: seat.game, line: seat.line, done: seat.done, of: seat.of, round: points.round, score: points.score, finished: points.finished });
        this.callers.get(id)?.awake();
      }
      if (this.withScreens && seat.seat && !seat.left && !this.callers.has(id)) {
        this.callers.set(
          id,
          new Caller(this.at, this.viewer, id, seat.seat, { turned: this.turned, said: this.said, bytes: this.bytes, screen: this.screen, hopeless: this.hopeless, extra: (g) => this.seats.get(g)?.extra ?? 0, stamp: () => stampOf(this.challenge) }),
        );
      } else if (old && old.extra !== seat.extra) this.callers.get(id)?.want();

      // What happened before this TV was switched on is not news, also when the TV still knew an older board.
      if (!this.started && seat.news) this.told.set(id + seat.seat, seat.news.n);
      this.tell(id, seat.seat, seat.news);
      const more = old && this.started ? seat.extra - old.extra : 0;
      const prize = more > 0 && more === won(id);
      if (more > 0) this.on.news(id, { n: Date.now(), text: `${prize ? 'won' : 'got'} ${more === 1 ? 'a star' : `${more} stars`} ${prize ? 'in the challenge' : 'from the coach'}`, stars: more });
      if (seat.pic && seat.pic !== old?.pic && !this.callers.get(id)?.open) void this.slowPicture(id, seat);
    }
    this.seats.forEach((_, id) => {
      if (here.has(id)) return;
      this.callers.get(id)?.stop(true);
      this.callers.delete(id);
      this.seats.delete(id);
      this.shows.delete(id);
      this.scores.delete(id);
      this.forget(id);
      this.screens.delete(id);
      this.allowed.delete(id);
    });
    this.started ||= complete;
    this.changed();
  }

  private async slowPicture(id: GroupId, seat: Seat): Promise<void> {
    try {
      const picture = readPicture(await unpack(await unlockBytes(this.at.lineKey, seat.pic)));
      if (this.seats.get(id)?.pic === seat.pic && !this.callers.get(id)?.open) this.enqueue(id, picture, null);
    } catch {
      // This TV cannot unpack it, or it is not a picture: the result line has to do.
    }
  }

  /** The last picture of this group is over. */
  private forget(id: GroupId): void {
    this.latest.delete(id);
    // One that waited for its turn is thrown away. The tablet waits for a word before it sends the next.
    this.queue.get(id)?.line?.send({ t: 'drawn' });
    this.queue.delete(id);
    this.painters.get(id)?.picture(null);
  }

  private does(id: GroupId, show: Show): void {
    if (this.shows.get(id)?.game !== show.game) this.forget(id);
    this.shows.set(id, show);
    const had = this.scores.get(id);
    if (had?.round !== show.round || had.score !== show.score) this.scores.set(id, { round: show.round, score: show.score, at: Date.now() });
  }

  // ── What the tablets say ──

  private readonly turned = (c: Caller, here: boolean) => {
    if (this.callers.get(c.group) !== c) return;
    if (here) {
      this.lastHeard.set(c.group, Date.now());
      // The first line of all: maybe the way is free for the others now, and they wait for a long time.
      if (!this.reached) this.callers.forEach((o) => o !== c && !o.waits && o.hurry());
      this.reached = true;
    } else if (c.sent) {
      if (this.lost.size === 0) this.lostSince = Date.now();
      this.lost.set(c.seat, c.group);
    }
    this.changed();
  };

  private readonly said = (c: Caller, show: Show, news: News | null) => {
    if (this.callers.get(c.group) !== c) return;
    this.lastHeard.set(c.group, Date.now());
    this.does(c.group, show);
    this.tell(c.group, c.seat, news);
    this.changed();
  };

  /**
   * One picture after the other, and only the last of those that come in the
   * meantime. A tablet waits for a word before it sends the next one: a
   * thousand small packs at once are no game, and would stop the TV.
   */
  private readonly bytes = async (c: Caller, bytes: Uint8Array) => {
    c.packed = bytes;
    if (c.unpacking) return;
    c.unpacking = true;
    while (c.packed && this.callers.get(c.group) === c) {
      const line = c.line;
      const packed = c.packed;
      c.packed = null;
      try {
        const text = await unpack(packed);
        if (this.callers.get(c.group) !== c) break;
        this.lastHeard.set(c.group, Date.now());
        this.enqueue(c.group, readPicture(text), line);
      } catch {
        line?.send({ t: 'drawn' });
      }
      await new Promise((go) => window.setTimeout(go, PICTURE_REST / 2));
    }
    c.unpacking = false;
  };

  private readonly screen = (c: Caller, s: MediaStream | null) => {
    if ((this.callers.get(c.group) ?? c) !== c || (!s && !this.screens.has(c.group))) return;
    if (s) this.screens.set(c.group, s);
    else {
      this.screens.delete(c.group);
      this.allowed.delete(c.group);
    }
    this.painters.get(c.group)?.screen(this.screenOf(c.group));
    this.changed();
  };

  private tell(id: GroupId, seat: string, news: News | null): void {
    if (!news || news.n <= (this.told.get(id + seat) ?? 0)) return;
    this.told.set(id + seat, news.n);
    const now = Date.now();
    if (now - (this.toldAt.get(id) ?? 0) < (news.stars > 0 ? STARS_REST : NEWS_REST)) return;
    this.toldAt.set(id, now);
    this.on.news(id, news);
  }

  // ── Drawing ──

  private enqueue(id: GroupId, picture: Picture, line: Line | null): void {
    this.queue.set(id, { picture, line });
    if (!this.frame) this.frame = requestAnimationFrame(this.draw);
  }

  private readonly draw = () => {
    this.frame = 0;
    const now = performance.now();
    const next = Array.from(this.queue).find(([g]) => now - (this.drawnAt.get(g) ?? 0) >= PICTURE_REST);
    if (!next) {
      if (this.queue.size > 0) this.frame = requestAnimationFrame(this.draw);
      return;
    }
    const [id, { picture, line }] = next;
    this.drawnAt.set(id, now);
    this.queue.delete(id);
    this.latest.set(id, picture);
    try {
      this.painters.get(id)?.picture(picture);
    } catch {
      this.latest.delete(id); // Not a picture that we can draw.
    }
    line?.send({ t: 'drawn' });
    if (this.queue.size > 0) this.frame = requestAnimationFrame(this.draw);
  };

  private changed(): void {
    if (this.telling) return;
    this.telling = window.setTimeout(() => {
      this.telling = 0;
      const views: View[] = [];
      for (const { id } of GROUPS) {
        const seat = this.seats.get(id);
        if (!seat) continue;
        const c = this.callers.get(id);
        const best: Best = { ...seat.best };
        if (c) for (const [game, n] of Object.entries(c.best) as [keyof Best, number][]) best[game] = Math.max(n, best[game] ?? 0);
        views.push({ ...seat, ...this.shows.get(id), id, best, stars: starsOf(best, seat.extra), live: c?.open ? 'direct' : c?.slow ? 'slow' : 'calling', heard: this.lastHeard.get(id) ?? 0, asks: this.screens.has(id) && !this.allowed.has(id), scoredAt: this.scores.get(id)?.at ?? 0 });
      }
      this.on.change(views);
    }, 60);
  }
}
