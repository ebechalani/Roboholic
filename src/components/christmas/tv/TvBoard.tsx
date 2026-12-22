'use client';

/**
 * The live TV of the Christmas camp (/christmas/tv): every group has a tile
 * with its screen, its result and its stars. One TV starts a board, other TVs
 * can show the same one, and on a phone the board is a list for giving stars.
 * The tablets join with the number of the board.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, Flag, Gamepad2, Maximize, Minimize, Minus, MonitorPlay, Plus, Power, UserPlus, Volume2, VolumeX } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useAuth } from '@/lib/auth/AuthProvider';
import { LAST_WORD, medal, placeName, rank, readChallenge, type Challenge, type Level } from '@/lib/christmas/challenge';
import { GAMES, gameById, type GameInfo } from '@/lib/christmas/games';
import { BOARD_HOURS, CODE_LENGTH, GROUPS, SLOW_TIPS, digits, groupById, gridFor, isCode, isOpen, type Group, type GroupId, type News } from '@/lib/christmas/tv';
import { Button, Confetti, GameFrame, Garland, HoldButton, Snowfall } from '../kit';
import { SCREENS } from '../screens';
import { keepSoundAwake, sfx, speak, useMuted, useSoundAllowed } from '../sound';
import { TvError, ask, askSkew } from './api';
import { Fit, TV_SIZE } from './fit';
import { Mirror, fit, type Picture } from './mirror';
import { ChallengePanel, ChallengeStage, ChallengeStrip, ChallengeTitle } from './TvChallenge';
import { useAwake } from './useAwake';
import { usePhase } from './versus';
import { Wall, type At, type View } from './wall';

/** What a TV remembers, so it comes back to its board after a reload. */
interface Saved extends At {
  closes: number;
  /** The key of the TV that started the board: it may give stars and close it. */
  lead?: string;
  /** The clock of the server minus our own. */
  skew: number;
}

const STORE = 'xmas-tv-board';
function stored(): Saved | null {
  try {
    const s = JSON.parse(window.localStorage.getItem(STORE) ?? 'null') as Saved | null;
    return s && isOpen(s) ? s : null; // A laptop that sleeps all night must not wake up with the old board.
  } catch {
    return null;
  }
}
function store(s: Saved | null): void {
  try {
    if (s) window.localStorage.setItem(STORE, JSON.stringify(s));
    else window.localStorage.removeItem(STORE);
  } catch {
    // Then somebody has to type the number again after a reload.
  }
}

const RING = 'focus:outline-none focus-visible:ring-4 focus-visible:ring-white';
/** Narrower than this it is a phone. */
const PHONE = 640;
/** Back to the board after it. */
const SIGN_IN = '/login?next=/christmas/tv';
/** Nobody has to be reminded to come after this time. */
const JOIN_TIME = 10 * 60_000;

const starText = (n: number) => `${n} ${n === 1 ? 'star' : 'stars'}`;

// ── Before there is a board ──────────────────────────────────────

function Door({ onOpen }: { onOpen(s: Saved): void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  /** Nobody watches the groups on a phone: there this page is for giving stars. */
  const phone = window.innerWidth < PHONE;

  const go = async (work: () => Promise<Saved>) => {
    // A big screen is a TV. The browser allows this only right after the click.
    if (window.innerWidth >= 900 && document.fullscreenEnabled && !document.fullscreenElement) void document.documentElement.requestFullscreen().catch(() => undefined);
    setBusy(true);
    setProblem('');
    try {
      onOpen(await work());
    } catch (e) {
      setProblem(e instanceof TvError ? e.message : 'That did not work. Try again.');
      setBusy(false);
    }
  };
  const start = () =>
    go(async () => {
      const a = await ask<At & { key: string; closes: number; now: number }>('open', {});
      return { code: a.code, board: a.board, lineKey: a.lineKey, closes: a.closes, lead: a.key, skew: a.now - Date.now() };
    });
  const join = () =>
    go(async () => {
      const a = await ask<Omit<At, 'code'> & { closes: number; now: number }>('look', { code });
      return { code, board: a.board, lineKey: a.lineKey, closes: a.closes, skew: a.now - Date.now() };
    });

  return (
    <main className="relative mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-7 px-5 pb-12 pt-6 text-center">
      <div>
        <p className="font-festive text-lg font-medium text-white/85">RoboHolic Christmas Camp</p>
        <h1 className="font-festive text-5xl font-bold sm:text-7xl">Live TV</h1>
        <p className="mx-auto mt-4 max-w-xl text-lg text-white/90">
          {phone ? 'Give stars from your phone, from anywhere in the room.' : 'Open this page on the TV of your section. The screen, the results and the stars of every group appear on it, live.'}
        </p>
      </div>
      <div className={phone ? 'order-last' : ''}>
        {phone && <p className="mb-3 text-white/85">No TV has a number yet?</p>}
        <Button look={phone ? 'plain' : 'gold'} size={phone ? 'normal' : 'big'} onClick={() => void start()} disabled={busy}>
          {phone ? 'Start a new board' : 'Start on this TV'}
        </Button>
        <p className="mt-3 text-white/85">{phone ? 'Then type its number on every TV.' : 'For the groups of this room.'}</p>
      </div>
      <form
        className="flex w-full max-w-xl flex-col items-center gap-3 rounded-3xl bg-white/10 p-6 ring-1 ring-inset ring-white/20"
        onSubmit={(e) => {
          e.preventDefault();
          if (isCode(code) && !busy) void join();
        }}
      >
        <label htmlFor="tv-code" className="text-lg text-white">
          {phone ? (
            <strong>Which number is on the TV?</strong>
          ) : (
            <>
              <strong>All groups on every TV?</strong> Start on one TV and type its number here on the others.
            </>
          )}
        </label>
        <div className="flex flex-wrap justify-center gap-3">
          <input
            id="tv-code"
            inputMode="numeric"
            autoComplete="off"
            value={code}
            onChange={(e) => setCode(digits(e.target.value).slice(0, CODE_LENGTH))}
            className="w-52 rounded-2xl border-0 bg-white px-4 py-2 text-center font-festive text-3xl font-bold tracking-[0.2em] text-xmas-ink focus:outline-none focus:ring-4 focus:ring-xmas-gold"
          />
          <Button type="submit" look="plain" disabled={busy || !isCode(code)}>
            {phone ? 'Go on' : 'Show the same'}
          </Button>
        </div>
        <p className="text-white/85">
          {phone ? (
            'Coaches '
          ) : (
            <>
              <strong>On your phone</strong> the same number lets you give stars from anywhere. Coaches{' '}
            </>
          )}
          <Link href={SIGN_IN} className={`rounded underline underline-offset-4 ${RING}`}>
            sign in
          </Link>{' '}
          {phone ? 'first.' : 'there first.'}
        </p>
      </form>
      <p role="alert" className="min-h-[1.5rem] text-lg font-semibold text-[#FFD9DF]">
        {problem}
      </p>
    </main>
  );
}

// ── How to join ──────────────────────────────────────────────────

const joinAddress = (code: string) => `${window.location.origin}/christmas?tv=${code}`;

/** The square to scan. Its white border belongs to it: without it many cameras do not see it. */
const Square = ({ code, className }: { code: string; className: string }) => <QRCodeSVG value={joinAddress(code)} level="L" marginSize={4} className={`shrink-0 rounded-[0.5em] ${className}`} />;

/** Nobody is here yet: as large as the TV allows, because the square must be seen from across the room. */
function JoinPage({ code, tall }: { code: string; tall: boolean }) {
  return (
    <Fit wide={tall ? 24 : 45} high={tall ? 40 : 22} className="flex-1">
      <div className={`flex items-center justify-center ${tall ? 'flex-col gap-[1.2em]' : 'gap-[2em]'}`}>
        <Square code={code} className="h-[21em] w-[21em]" />
        <div className={tall ? '' : 'text-left'}>
          <p className="font-festive text-[2.3em] font-bold leading-tight">Come on the TV!</p>
          <ol className={`mt-[0.6em] list-decimal space-y-[0.35em] text-[1.1em] leading-snug ${tall ? 'list-inside' : 'pl-[1.3em]'}`}>
            <li>
              Scan the square or open <strong className="whitespace-nowrap">{window.location.host}/christmas</strong>
            </li>
            <li>
              Press <strong>“Show us on the TV”</strong>
            </li>
            <li>Type this number:</li>
          </ol>
          <p className="mt-[0.1em] font-festive text-[5.6em] font-bold leading-none tracking-[0.08em] text-xmas-gold">{code}</p>
        </div>
      </div>
    </Fit>
  );
}

/** The same as one tile among the groups, until everybody is here. */
function JoinTile({ code, onDone }: { code: string; onDone(): void }) {
  return (
    <Fit wide={25} high={15.5} className="rounded-[0.9em] bg-white/10 ring-1 ring-inset ring-white/25">
      <div className="flex items-center gap-[1em]">
        <Square code={code} className="h-[10.5em] w-[10.5em]" />
        <div className="text-left">
          <p className="font-festive text-[1.5em] font-bold leading-tight">Come on the TV!</p>
          <p className="mt-[0.3em] text-[0.85em]">Scan the square, or type</p>
          <p className="font-festive text-[3.5em] font-bold leading-none tracking-[0.06em] text-xmas-gold">{code}</p>
          <p className="mt-[0.2em] text-[0.72em]">at {window.location.host}/christmas</p>
        </div>
      </div>
      <button type="button" onClick={onDone} className={`mt-[0.6em] rounded-[0.7em] bg-white/15 px-[1em] py-[0.4em] font-festive text-[0.95em] font-semibold hover:bg-white/25 ${RING}`}>
        Everybody is here
      </button>
    </Fit>
  );
}

// ── A tile ───────────────────────────────────────────────────────

/** The live screen of one group. With `cover` it is behind the children. */
function Screen({ wall, group, cover, children }: { wall: Wall; group: Group; cover: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const film = useRef<HTMLVideoElement>(null);
  const [has, setHas] = useState(false);
  const [screen, setScreen] = useState<MediaStream | null>(null);

  useEffect(() => {
    const mirror = new Mirror(frame.current!);
    let last: Picture | null = null;
    const place = () => {
      if (last && box.current && frame.current) Object.assign(frame.current.style, fit(last, box.current.clientWidth, box.current.clientHeight));
    };
    const eye = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    eye?.observe(box.current!);
    const stop = wall.paint(group.id, {
      picture(p) {
        last = p;
        if (p) {
          mirror.show(p);
          place();
        }
        setHas(p !== null);
      },
      screen: setScreen,
    });
    return () => {
      stop();
      eye?.disconnect();
      mirror.close();
    };
  }, [wall, group.id]);

  useEffect(() => {
    if (!film.current) return;
    film.current.srcObject = screen;
    if (screen) void film.current.play().catch(() => undefined);
  }, [screen]);

  const covered = cover || (!has && !screen);
  return (
    <div ref={box} aria-hidden="true" className="pointer-events-none relative min-h-0 flex-1 overflow-hidden bg-gradient-to-b from-xmas-night to-xmas-dusk">
      <iframe ref={frame} title="" tabIndex={-1} className="absolute left-0 top-0 max-w-none border-0" style={{ transformOrigin: '0 0', visibility: covered || screen ? 'hidden' : 'visible' }} />
      <video ref={film} muted autoPlay playsInline className={`absolute left-0 top-0 h-full w-full object-contain ${screen && !cover ? '' : 'hidden'}`} />
      {covered && (
        <Fit wide={9} high={6.4} className="absolute left-0 top-0 h-full w-full">
          {children}
        </Fit>
      )}
    </div>
  );
}

/** The size of the letters over and under the picture, for so many tiles. */
const lettersFor = (tiles: number) => (tiles <= 2 ? [2.7, 2.1] : tiles <= 4 ? [2.3, 1.9] : tiles <= 6 ? [2, 1.6] : [1.8, 1.4]);

function Tile({ wall, view, winner, cheer, tiles, now, place = 0, onPick }: { wall: Wall; view: View; winner: boolean; cheer: boolean; tiles: number; now: number; /** In a challenge: 1 for the group in front; 0 without points. */ place?: number; onPick(): void }) {
  const group = groupById(view.id)!;
  const game = view.game ? gameById(view.game) : undefined;
  const away = view.seat === '';
  /** The tablet sleeps, or is somewhere else. */
  const quiet = !away && !view.left && view.live !== 'direct' && now - view.heard > 180_000;
  const rests = away || quiet || view.left;
  /** Nothing to look at: then the animal and its stars. The page with all games is one of these. */
  const idle = rests || !game;
  const line = view.left ? 'Back soon' : away ? 'Plays without a tablet' : quiet ? 'Takes a break' : game ? view.line || game.title : 'Picks a game…';
  const [head, foot] = lettersFor(tiles);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${group.name}, ${starText(view.stars)}. ${place ? `${placeName(place)} in the challenge. ` : ''}${!rests && game && view.line ? `${game.title}: ${line}` : line}. ${tiles === 1 ? 'All groups' : 'Make it big'}`}
      onClick={onPick}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onPick();
      }}
      className={`relative flex min-h-0 min-w-0 cursor-pointer flex-col overflow-hidden rounded-[0.9em] border-[0.28em] bg-xmas-night ${cheer ? 'xmas-cheer z-10' : ''} ${RING}`}
      style={{ borderColor: group.colour }}
    >
      <div className="flex items-center gap-[0.4em] px-[0.5em] pb-[0.2em] font-festive font-bold leading-tight" style={{ fontSize: `${head}em`, background: group.colour, color: group.ink }}>
        <span aria-hidden="true">{group.emoji}</span>
        <span className="min-w-0 flex-1 truncate text-[0.85em]">{group.name}</span>
        {/* Not a crown: that would say who is first. */}
        {winner && !place && <span aria-hidden="true">🎉</span>}
        {/* In a challenge everybody wants to know just that. */}
        {place > 0 && (
          <span aria-hidden="true" className="whitespace-nowrap rounded-[0.3em] bg-black/25 px-[0.3em] text-[0.85em] tabular-nums">
            {medal(place) || placeName(place)} {view.score}
          </span>
        )}
        <span className="whitespace-nowrap tabular-nums">
          <span aria-hidden="true">⭐</span> {view.stars}
        </span>
      </div>
      {/* A new tablet starts with a new picture. */}
      <Screen key={view.seat} wall={wall} group={group} cover={idle}>
        <span className="text-[3.4em] leading-none">{group.emoji}</span>
        {idle ? (
          <span className="mt-[0.15em] font-festive text-[1.5em] font-bold leading-none">⭐ {view.stars}</span>
        ) : (
          <span className="mt-[0.5em] text-[0.7em] text-white/85">One moment…</span>
        )}
      </Screen>
      <div className={`relative px-[0.6em] py-[0.2em] font-semibold leading-snug ${rests ? 'text-white/80' : 'text-white'}`} style={{ fontSize: `${foot}em` }}>
        <span className="flex gap-[0.4em]">
          {!rests && game && <span aria-hidden="true">{game.emoji}</span>}
          <span className="min-w-0 flex-1 truncate">
            {!rests && game && view.line && tiles <= 4 ? `${game.title}: ` : ''}
            {line}
          </span>
          {view.asks && <span aria-label="wants to show a window">🖥️</span>}
          {view.live === 'slow' && !rests && <span aria-label="slow picture">🐢</span>}
        </span>
        <span className="mb-[0.15em] mt-[0.1em] block h-[0.25em] overflow-hidden rounded-full bg-white/15" style={{ visibility: view.of > 0 && !rests ? 'visible' : 'hidden' }}>
          <span className="block h-full rounded-full bg-xmas-gold transition-[width] duration-500" style={{ width: `${view.of > 0 ? (100 * view.done) / view.of : 0}%` }} />
        </span>
      </div>
    </div>
  );
}

// ── On the phone of a coach ──────────────────────────────────────

function PhoneList({ views, mayLead, onStar }: { views: readonly View[]; mayLead: boolean; onStar(id: GroupId, add: number): void }) {
  return (
    <div className="flex-1 overflow-y-auto px-3 pb-4 text-base">
      {!mayLead && (
        <p className="mb-3 rounded-2xl bg-white/10 p-3">
          <Link href={SIGN_IN} className={`rounded font-semibold underline underline-offset-4 ${RING}`}>
            Sign in as a coach
          </Link>{' '}
          to give stars from here.
        </p>
      )}
      {views.length === 0 && (
        <p className="p-3 text-lg">
          No group is here yet. On every TV open <strong className="whitespace-nowrap">{window.location.host}/christmas/tv</strong> and type the number above. On the tablets press “Show us on the TV”.
        </p>
      )}
      <ul className="space-y-2">
        {views.map((v) => {
          const g = groupById(v.id)!;
          return (
            <li key={v.id} className="flex items-center gap-2 rounded-2xl p-2 pl-3" style={{ background: g.colour, color: g.ink }}>
              <span aria-hidden="true" className="text-3xl">
                {g.emoji}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-festive text-xl font-bold leading-tight">{g.name}</span>
                {/* Not its game: a phone hears of it only when there is a new star. */}
                {v.left && <span className="block truncate text-sm">Back soon</span>}
              </span>
              {mayLead && (
                <button type="button" aria-label={`Take a star from ${g.name}`} onClick={() => onStar(v.id, -1)} className={`flex h-12 w-12 items-center justify-center rounded-2xl bg-black/15 ${RING}`}>
                  <Minus size={22} aria-hidden="true" />
                </button>
              )}
              <span className="min-w-[2.2rem] text-center font-festive text-2xl font-bold tabular-nums">{v.stars}</span>
              {mayLead && (
                <button type="button" aria-label={`Give ${g.name} a star`} onClick={() => onStar(v.id, 1)} className={`flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-2xl shadow ${RING}`}>
                  <span aria-hidden="true">⭐</span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ── The end of the day ───────────────────────────────────────────

/** Counts up to `goal` with a tick for every step, so that the whole room can count along. It takes two or three seconds. */
function useCount(goal: number): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (count >= goal) return;
    const timer = window.setTimeout(
      () => {
        setCount(Math.min(goal, count + Math.ceil(goal / 20)));
        sfx.tick();
      },
      Math.max(90, Math.min(300, 2400 / goal)),
    );
    return () => window.clearTimeout(timer);
  }, [count, goal]);
  return count;
}

/** One group after the other, without places, and then all of them together. */
function FinalShow({ views, onClose }: { views: readonly View[]; onClose(): void }) {
  const [first] = useState(views);
  const [n, setN] = useState(0);
  const next = useCallback(() => setN((k) => k + 1), []);
  // The coach can still give stars while the show is on, and nobody has two turns.
  const list = [...first.map((f) => views.find((v) => v.id === f.id) ?? f), ...views.filter((v) => first.every((f) => f.id !== v.id))];
  return <FinalPage key={n} n={n} views={list} onNext={next} onClose={onClose} />;
}

function FinalPage({ n, views, onNext, onClose }: { n: number; views: readonly View[]; onNext(): void; onClose(): void }) {
  /** What counts is the moment when the page comes: a number that jumps is hard to count along. */
  const [list] = useState(views);
  /** None: the last page, with all of them. */
  const view = n < list.length ? list[n] : null;
  const group = view && groupById(view.id)!;
  const goal = view ? view.stars : list.reduce((sum, v) => sum + v.stars, 0);
  const count = useCount(goal);
  const there = count === goal;
  useEffect(() => {
    if (!there) return;
    sfx.win();
    // Nobody hears a zero in front of all the others.
    const voice = window.setTimeout(() => speak(view ? `Team ${groupById(view.id)!.name}! ${view.stars > 0 ? starText(view.stars) : 'Bravo'}!` : 'Merry Christmas, everybody!'), 900);
    const timer = view ? window.setTimeout(onNext, 4500) : 0;
    return () => {
      window.clearTimeout(voice);
      window.clearTimeout(timer);
    };
  }, [there, view, onNext]);
  return (
    <div className="fixed left-0 top-0 z-50 flex h-full w-full flex-col bg-gradient-to-b from-xmas-night to-xmas-dusk p-[1.5em]" style={{ ...TV_SIZE, ...(group && { background: group.colour, color: group.ink }) }}>
      <Snowfall />
      {group ? (
        <Fit wide={20} high={12} className="xmas-pop relative flex-1">
          <span aria-hidden="true" className="text-[6em] leading-none">
            {group.emoji}
          </span>
          <span className="mt-[0.2em] font-festive text-[2em] font-bold leading-none">Team {group.name}</span>
          <span className="mt-[0.25em] font-festive text-[2em] font-bold leading-none">{goal > 0 ? `⭐ ${count}` : 'Bravo! 👏'}</span>
        </Fit>
      ) : (
        <Fit wide={32} high={18} className="relative flex-1">
          <span className="font-festive text-[1.6em] font-semibold leading-none">Together you have</span>
          <span className="mt-[0.1em] font-festive text-[4.6em] font-bold leading-none text-xmas-gold">⭐ {count}</span>
          <span className="mt-[1em] flex max-w-[31em] flex-wrap justify-center gap-[0.5em]">
            {list.map((v) => {
              const g = groupById(v.id)!;
              return (
                <span key={v.id} className="rounded-[0.5em] px-[0.6em] py-[0.25em] font-festive text-[1.1em] font-bold" style={{ background: g.colour, color: g.ink }}>
                  {g.emoji} {v.stars || ''}
                </span>
              );
            })}
          </span>
          <span className="mt-[0.7em] font-festive text-[1.6em] font-semibold">Merry Christmas! 🎄</span>
        </Fit>
      )}
      <Confetti burst={there ? n + 1 : 0} />
      <button type="button" onClick={onClose} className={`relative self-center rounded-xl bg-black/25 px-5 py-2 text-base font-semibold hover:bg-black/40 ${RING}`} style={{ color: '#FFFFFF' }}>
        Back to the groups
      </button>
    </div>
  );
}

// ── The board ────────────────────────────────────────────────────

interface Item extends News {
  key: string;
  group: Group;
}

/** Big news for the middle of the TV. Without a group it is about everybody. */
type Banner = Item | { key: string; text: string; group: null };

/** At so many stars together the whole room has a party: that way nobody has to lose for it. */
const PARTIES = [10, 25, 50, 75, 100, 150, 200, 300, 400, 500, 750, 1000];
/** So long a TV listens to its groups before it says who has won a challenge: their lines take a few seconds. */
const LISTEN_FIRST = 8000;
/** So many wait for their turn, each of them for four seconds. */
const MOST_BANNERS = 12;

const fromCoach = (i: Item) => i.text.includes('coach');
/** Several stars from the coach, one after the other, are one piece of news. */
function together(before: Banner | undefined, item: Item): Item | null {
  if (!before?.group || before.group.id !== item.group.id || !fromCoach(before) || !fromCoach(item)) return null;
  const stars = before.stars + item.stars;
  return { ...before, stars, text: `got ${stars} stars from the coach` };
}

function Board({ at, onEnd }: { at: Saved; onEnd(): void }) {
  const { role, status, firebaseUser } = useAuth();
  const [views, setViews] = useState<View[] | null>(null);
  const [wall, setWall] = useState<Wall | null>(null);
  const [big, setBig] = useState<GroupId | null>(null);
  const [panel, setPanel] = useState<'add' | 'games' | 'versus' | 'close' | 'show' | null>(null);
  /** The game that all groups play against each other, as the server says it. */
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [skew, setSkew] = useState(at.skew);
  const [level, setLevel] = useState<Level>(1);
  /** The challenge whose end this TV has seen and closed. */
  const [closed, setClosed] = useState(0);
  const [items, setItems] = useState<Item[]>([]);
  /** Big news wait here for their moment in the middle of the TV. */
  const [banners, setBanners] = useState<Banner[]>([]);
  const [parties, setParties] = useState(0);
  /** The group that won the last star. */
  const [winner, setWinner] = useState<GroupId | null>(null);
  /** The group that has just come. */
  const [guest, setGuest] = useState<GroupId | null>(null);
  /** The way to join has a tile of its own, until everybody is here. */
  const [joining, setJoining] = useState(() => Date.now() + at.skew - (at.closes - BOARD_HOURS * 3_600_000) < 3 * JOIN_TIME);
  const lastJoin = useRef(Date.now());
  /** A game for everybody, on this TV. The board goes on behind it, without a sound. */
  const [playing, setPlaying] = useState<GameInfo | null>(null);
  const [muted, setMuted] = useMuted();
  const allowed = useSoundAllowed();
  const [full, setFull] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [shape, setShape] = useState<'wide' | 'tall' | 'phone' | null>(null);
  const [problem, setProblem] = useState('');
  const mayLead = Boolean(at.lead) || role === 'admin' || (role === 'coach' && status === 'approved');
  const ready = shape !== null;
  const phone = shape === 'phone';
  const tall = shape === 'tall';
  useAwake(!phone);

  useEffect(() => {
    if (!ready) return;
    const w = new Wall(at, !phone, {
      change: setViews,
      challenge: setChallenge,
      news: (id, news) => {
        const item: Item = { ...news, key: `${id}-${news.n}`, group: groupById(id)! };
        setItems((all) => {
          const one = together(all[0], item);
          return one ? [one, ...all.slice(1)] : [item, ...all].slice(0, 6);
        });
        if (news.stars === 0) return;
        setWinner(id);
        setBanners((all) => {
          // The first one is on the screen already.
          const one = all.length > 1 ? together(all[all.length - 1], item) : null;
          return one ? [...all.slice(0, -1), one] : [...all, item].slice(0, MOST_BANNERS);
        });
      },
    });
    setWall(w);
    return () => w.stop();
  }, [at, phone, ready]);

  useEffect(() => {
    if (!problem) return;
    const timer = window.setTimeout(() => setProblem(''), 8000);
    return () => window.clearTimeout(timer);
  }, [problem]);

  // One banner after the other, each with its confetti and its fanfare.
  const phase = usePhase(challenge, skew);
  /** The countdown or the winners fill the screen. */
  const staged = challenge !== null && !challenge.off && (phase === 'soon' || (phase === 'over' && closed !== challenge.n));
  const quietly = playing !== null || panel === 'show' || phone || staged;
  const banner = banners[0];
  useEffect(() => {
    if (!banner) return;
    if (quietly) return setBanners([]);
    setParties((p) => p + 1);
    sfx.win();
    const voice = window.setTimeout(() => speak(banner.group ? `Team ${banner.group.name}! ${banner.stars === 1 ? 'A new star!' : `${banner.stars} new stars!`}` : banner.text), 900);
    const timer = window.setTimeout(() => setBanners((all) => all.slice(1)), 4200);
    return () => {
      window.clearTimeout(voice);
      window.clearTimeout(timer);
    };
  }, [banner, quietly]);

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 15_000);
    const look = () => setFull(document.fullscreenElement !== null);
    const turn = () => setShape(window.innerWidth < PHONE ? 'phone' : window.innerHeight > window.innerWidth ? 'tall' : 'wide');
    turn();
    window.addEventListener('resize', turn);
    document.addEventListener('fullscreenchange', look);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener('resize', turn);
      document.removeEventListener('fullscreenchange', look);
    };
  }, []);
  useEffect(() => {
    if (!isOpen(at)) onEnd();
  }, [now, at, onEnd]);
  useEffect(() => {
    if (!panel) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPanel(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [panel]);

  // Another TV may have finished the board: then there is nothing to wait for. Without groups nothing else would tell it.
  const empty = views !== null && views.length === 0;
  const minute = empty ? Math.floor(now / 60_000) : 0;
  useEffect(() => {
    let over = false;
    ask('look', { code: at.code }).catch((e: unknown) => {
      if (!over && e instanceof TvError && e.status === 404) onEnd();
    });
    return () => {
      over = true;
    };
  }, [at.code, empty, minute, onEnd]);

  const shown = useMemo(() => (views ?? []).filter((v) => !v.left || v.stars > 0), [views]);
  const stars = shown.reduce((sum, v) => sum + v.stars, 0);
  const reached = PARTIES.filter((n) => stars >= n).length;
  const one = shown.find((v) => v.id === big);
  useEffect(() => {
    // The big one is gone: then the others need their quick pictures again.
    if (big !== null && views !== null && !one) setBig(null);
  }, [big, views, one]);
  const withJoin = joining && shown.length < GROUPS.length;
  const tiles = shown.length + (withJoin ? 1 : 0);
  const grid = gridFor(tiles);
  const [cols, rows] = tall ? [grid.rows, grid.cols] : [grid.cols, grid.rows];

  useEffect(() => {
    lastJoin.current = Date.now();
  }, [shown.length]);
  // A group that comes on the TV gets a bell and its name. Those that are here when the TV starts do not.
  const here = useRef<readonly GroupId[] | null>(null);
  useEffect(() => {
    if (views === null) return;
    const before = here.current;
    here.current = shown.map((v) => v.id);
    const id = before && here.current.find((g) => !before.includes(g));
    if (!id || quietly) return;
    sfx.bell();
    setGuest(id);
    window.setTimeout(() => speak(`Hello, team ${groupById(id)!.name}!`), 900);
    window.setTimeout(() => setGuest((g) => (g === id ? null : g)), 4200);
  }, [views, shown, quietly]);
  useEffect(() => {
    if (now - lastJoin.current > JOIN_TIME) setJoining(false);
  }, [now]);

  // A party for the whole room, once for every step. What was there when this TV started is no news.
  const partied = useRef<number | null>(null);
  useEffect(() => {
    if (views === null) return;
    const before = partied.current;
    // The stars of a challenge come while its winners fill the screen: the party waits for them.
    if (before !== null && quietly) return;
    partied.current = Math.max(before ?? 0, reached);
    if (before === null || reached <= before) return;
    const text = `Together you have ${PARTIES[reached - 1]} stars!`;
    setBanners((all) => [...all, { key: text, text, group: null }].slice(0, MOST_BANNERS) as Banner[]);
  }, [views, reached, quietly]);

  // Pictures that nobody sees well can come more slowly.
  useEffect(() => {
    const everybody = shown.length > 6 ? 260 : 170;
    wall?.want((id) => (big === null ? everybody : id === big ? 120 : 2000));
  }, [wall, big, shown]);

  const lead = useCallback(
    async (op: 'stars' | 'free' | 'drop' | 'close', body: object = {}) => {
      setProblem('');
      try {
        await ask(op, { code: at.code, lead: at.lead, ...body }, at.lead ? undefined : await firebaseUser?.getIdToken());
        return true;
      } catch (e) {
        setProblem(e instanceof TvError ? e.message : 'That did not work. Try again.');
        return false;
      }
    },
    [at, firebaseUser],
  );
  // ── The challenge ──

  /** `quietly`: nobody pressed anything, so nobody has to read why it did not work. */
  const versus = useCallback(
    async (body: object, quietly = false) => {
      if (!quietly) setProblem('');
      try {
        const answer = await ask<{ challenge: unknown }>('challenge', { code: at.code, lead: at.lead, ...body }, at.lead ? undefined : await firebaseUser?.getIdToken());
        // This TV knows it before the database tells everybody, and so do its tablets.
        const now = readChallenge(answer.challenge);
        if (now) wall?.note(now);
        return true;
      } catch (e) {
        if (!quietly) setProblem(e instanceof TvError ? e.message : 'That did not work. Try again.');
        return false;
      }
    },
    [at, firebaseUser, wall],
  );
  // A new challenge: what time is it really? This TV may have been on since the morning.
  const round = challenge?.n ?? 0;
  useEffect(() => {
    if (!round) return;
    let over = false;
    askSkew().then(
      (s) => over || setSkew(s),
      () => undefined,
    );
    return () => {
      over = true;
    };
  }, [round]);

  /** Who is in front. Points from an older challenge do not count. */
  const ranks = useMemo(() => (challenge && phase !== 'gone' ? rank(shown.filter((v) => v.round === challenge.n).map((v) => ({ group: v.id, score: v.score, at: v.scoredAt }))) : []), [challenge, phase, shown]);
  const places = useMemo(() => new Map(ranks.map((r, i) => [r.group, i + 1])), [ranks]);
  const latest = useRef(ranks);
  latest.current = ranks;
  const tablets = shown.filter((v) => v.seat !== '' && !v.left);
  /** Every group with a tablet is through: nobody has to wait for the clock. */
  const allThrough = challenge !== null && phase === 'go' && tablets.length > 0 && tablets.every((v) => v.round === challenge.n && v.finished);
  // The TV of the coach says who has won: after the time and a moment for the last points, or when
  // everybody is through. With two such TVs the first word counts. (A phone sees too little for it.)
  const judge = mayLead && !phone && views !== null && challenge !== null && !challenge.result && !challenge.off && (phase === 'over' || allThrough);
  // A TV that has only just come, or whose laptop slept, knows old points or none: it listens before it says who has won.
  const awake = useRef(Date.now());
  useEffect(() => {
    let beat = Date.now();
    const timer = window.setInterval(() => {
      const t = Date.now();
      // (A window that nobody sees ticks slowly too, and still hears every point.)
      if (t - beat > 5000 && document.visibilityState === 'visible') awake.current = t;
      beat = t;
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!judge || !challenge) return;
    let timer = 0;
    let over = false;
    const now = Date.now() + skew;
    const due = Date.now() + (allThrough ? Math.max(1500, challenge.starts + 5000 - now) : Math.max(0, challenge.ends + LAST_WORD - now));
    let first = true;
    const say = async () => {
      // Much later than planned: this TV slept.
      if (first && Date.now() - due > 5000) awake.current = Date.now();
      first = false;
      const wait = awake.current + LISTEN_FIRST - Date.now();
      if (wait > 0) {
        timer = window.setTimeout(() => void say(), wait);
        return;
      }
      const ok = await versus({ act: 'end', n: challenge.n, ranks: latest.current.map(({ group, score }) => ({ group, score })) }, true);
      // Again until it is said: the Wi-Fi of the TV may be away for longer than a moment.
      if (!ok && !over) timer = window.setTimeout(() => void say(), 3000);
    };
    timer = window.setTimeout(() => void say(), due - Date.now());
    return () => {
      over = true;
      window.clearTimeout(timer);
    };
  }, [judge, allThrough, challenge, skew, versus]);
  const live = challenge !== null && !challenge.off && (phase === 'soon' || phase === 'go');
  const startChallenge = (game: string, hard: Level = level) => {
    setPanel(null);
    setBig(null);
    setLevel(hard);
    void versus({ act: 'start', game, level: hard });
  };

  const finish = async () => {
    if (!(await lead('close'))) return;
    wall?.stop(true);
    onEnd();
  };

  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  };
  const tool = `flex h-[2.9em] min-h-[44px] w-[2.9em] min-w-[44px] items-center justify-center rounded-[0.8em] bg-white/10 hover:bg-white/20 ${RING}`;
  const icon = { width: '1.5em', height: '1.5em', minWidth: 22, minHeight: 22 };
  const Playing = playing ? SCREENS[playing.id] : null;

  return (
    <>
      {/* TVs often cut off the edge of the picture: nothing stands there. */}
      <div className="relative flex flex-none flex-col overflow-hidden px-[max(12px,1.8vw)] pb-[1.6vh] pt-[1.4vh]" style={{ ...TV_SIZE, height: 'var(--screen)' }} aria-hidden={playing !== null}>
        <header className={`flex items-center pb-[0.6em] ${phone ? 'gap-2' : 'gap-[1em]'}`}>
          <button
            type="button"
            onClick={() => {
              lastJoin.current = Date.now();
              setBig(null);
              setJoining(true);
            }}
            className={`rounded-[0.8em] text-left leading-tight ${RING}`}
            aria-label={`Number ${at.code}. Show how to join`}
          >
            {!phone && <span className="block text-[1em] text-white/85">{window.location.host}/christmas</span>}
            <span className={`block font-festive font-bold leading-none tracking-[0.08em] text-xmas-gold ${phone ? 'text-2xl' : 'text-[2.7em]'}`}>{at.code}</span>
          </button>
          <h1 className="min-w-0 flex-1 truncate text-center font-festive text-[2.3em] font-bold">
            {challenge && live && phase === 'go' && !phone ? (
              <ChallengeTitle challenge={challenge} skew={skew} quiet={playing !== null || panel === 'show'} />
            ) : (
              <span className={shape === 'wide' ? '' : 'sr-only'}>
                <span aria-hidden="true">🎄 </span>Christmas Camp Live
              </span>
            )}
          </h1>
          {shown.length > 1 && !phone && (
            <p className="whitespace-nowrap font-festive text-[1.9em] font-bold">
              <span className="text-[0.7em] font-semibold text-white/85">Together</span> <span aria-hidden="true">⭐</span> {stars}
              {reached < PARTIES.length && <span className="text-[0.7em] font-semibold text-white/85"> of {PARTIES[reached]}</span>}
            </p>
          )}
          {mayLead && !phone && (
            <button type="button" onClick={() => setPanel('versus')} aria-label="A challenge for all teams" title="A challenge for all teams" className={`${tool} ${live ? 'bg-xmas-gold text-xmas-ink hover:bg-xmas-gold' : ''}`}>
              <Flag style={icon} aria-hidden="true" />
            </button>
          )}
          {!phone && (
            <button type="button" onClick={() => setPanel('games')} aria-label="Games for this TV" title="Games for this TV" className={tool}>
              <Gamepad2 style={icon} aria-hidden="true" />
            </button>
          )}
          {mayLead && (
            <button type="button" onClick={() => setPanel('add')} aria-label="Add a group without a tablet" title="Add a group without a tablet" className={tool}>
              <UserPlus style={icon} aria-hidden="true" />
            </button>
          )}
          {!phone && (
            <button type="button" onClick={() => setMuted(!muted)} aria-pressed={muted} aria-label={muted ? 'Switch the sound on' : 'Switch the sound off'} className={tool}>
              {muted ? <VolumeX style={icon} aria-hidden="true" /> : <Volume2 style={icon} aria-hidden="true" />}
            </button>
          )}
          {!phone && document.fullscreenEnabled && (
            <button type="button" onClick={toggleFull} aria-label={full ? 'Leave full screen' : 'Full screen'} className={tool}>
              {full ? <Minimize style={icon} aria-hidden="true" /> : <Maximize style={icon} aria-hidden="true" />}
            </button>
          )}
          <button type="button" onClick={() => setPanel('close')} aria-label="Finish" title="Finish" className={tool}>
            <Power style={icon} aria-hidden="true" />
          </button>
        </header>

        {views === null ? (
          <p role="status" className="flex flex-1 items-center justify-center font-festive text-[2em]">
            One moment…
          </p>
        ) : phone ? (
          <PhoneList views={shown} mayLead={mayLead} onStar={(id, add) => void lead('stars', { group: id, add })} />
        ) : shown.length === 0 ? (
          <JoinPage code={at.code} tall={tall} />
        ) : one && wall ? (
          <div className={`flex min-h-0 flex-1 gap-[0.8em] ${tall ? 'flex-col' : ''}`}>
            <div className="grid min-h-0 min-w-0 flex-1">
              <Tile wall={wall} view={one} winner={winner === one.id} cheer={false} tiles={1} now={now} place={places.get(one.id)} onPick={() => setBig(null)} />
            </div>
            <div className={`flex flex-col gap-[0.5em] overflow-y-auto ${tall ? 'max-h-[45%]' : 'w-[17em]'}`}>
              <Button look="plain" onClick={() => setBig(null)}>
                <ArrowLeft size={20} aria-hidden="true" /> All groups
              </Button>
              {one.asks && (
                <Button onClick={() => wall.allow(one.id)}>
                  <MonitorPlay size={20} aria-hidden="true" /> Show its window
                </Button>
              )}
              {!mayLead && (
                <p className="rounded-[0.9em] bg-white/10 p-[0.7em] text-[1.05em] leading-snug">
                  To give stars here,{' '}
                  <Link href={SIGN_IN} className={`rounded underline underline-offset-4 ${RING}`}>
                    sign in as a coach
                  </Link>
                  . The TV that started needs no account.
                </p>
              )}
              {mayLead && (
                <div className="space-y-[0.6em] rounded-[0.9em] bg-white/10 p-[0.7em] text-center">
                  <p className="text-[1.15em]">Stars from the coach</p>
                  <div className="flex justify-center gap-[0.5em]">
                    <Button look="plain" size="icon" aria-label={`Take a star from ${groupById(one.id)!.name}`} onClick={() => void lead('stars', { group: one.id, add: -1 })}>
                      <Minus size={22} aria-hidden="true" />
                    </Button>
                    <Button aria-label={`Give ${groupById(one.id)!.name} a star`} onClick={() => void lead('stars', { group: one.id, add: 1 })}>
                      <Plus size={22} aria-hidden="true" /> <span aria-hidden="true">⭐</span>
                    </Button>
                  </div>
                  {one.seat && !one.left && (
                    <HoldButton look="plain" size="icon" onHold={() => void lead('free', { group: one.id }).then(() => setBig(null))}>
                      Hold: this tablet off, keep the stars
                    </HoldButton>
                  )}
                  <HoldButton look="plain" size="icon" onHold={() => void lead('drop', { group: one.id }).then(() => setBig(null))}>
                    Hold: remove the group and its stars
                  </HoldButton>
                </div>
              )}
              {one.live === 'slow' && one.seat && !one.left && (
                <div className="rounded-[0.9em] bg-white/10 p-[0.7em] text-[1em] leading-snug">
                  <p className="font-semibold">🐢 This tablet sends a picture only now and then.</p>
                  <ul className="mt-[0.4em] list-disc space-y-[0.3em] pl-[1.2em]">
                    {SLOW_TIPS.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}
              {shown
                .filter((v) => v.id !== one.id)
                .map((v) => {
                  const g = groupById(v.id)!;
                  return (
                    <button key={v.id} type="button" onClick={() => setBig(v.id)} className={`flex items-center gap-[0.5em] rounded-[0.6em] px-[0.6em] py-[0.25em] font-festive font-semibold ${shown.length > 9 ? 'text-[1.3em]' : 'text-[1.5em]'} ${RING}`} style={{ background: g.colour, color: g.ink }}>
                      <span aria-hidden="true">{g.emoji}</span>
                      <span className="min-w-0 flex-1 truncate text-left">{g.name}</span>
                      <span className="tabular-nums">⭐ {v.stars}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 gap-[0.7em]" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
            {wall &&
              shown.map((v) => (
                <Tile key={v.id} wall={wall} view={v} winner={winner === v.id} cheer={v.id === (banner?.group?.id ?? guest)} tiles={Math.max(2, tiles)} now={now} place={places.get(v.id)} onPick={() => setBig(v.id)} />
              ))}
            {withJoin && <JoinTile code={at.code} onDone={() => setJoining(false)} />}
          </div>
        )}

        {!phone && (
          <footer className="mt-[0.35em] flex h-[1.7em] items-center gap-[1.2em] overflow-hidden whitespace-nowrap text-[1.9em]">
            {!allowed && !muted && <span className="rounded-[0.4em] bg-xmas-gold px-[0.5em] font-semibold text-xmas-ink">🔔 Click once for the sound</span>}
            {challenge && phase !== 'gone' && !challenge.off ? (
              <ChallengeStrip ranks={ranks} />
            ) : items.length === 0 ? (
              <span className="text-white/85">Finish a game and win stars! A harder level brings more.</span>
            ) : (
              items.map((i) => (
                <span key={i.key}>
                  <span aria-hidden="true">{i.group.emoji} </span>
                  <strong>{i.group.name}</strong> {i.text} {i.stars > 0 && <span aria-label={`plus ${starText(i.stars)}`}>{'⭐'.repeat(Math.min(5, i.stars))}</span>}
                </span>
              ))
            )}
          </footer>
        )}

        {banner && !quietly && (
          // Next to the buttons of the coach, not on them.
          <div key={banner.key} role="status" className="xmas-banner pointer-events-none fixed left-0 top-[24%] z-40 flex justify-center px-[2em]" style={{ right: one && !tall ? '18em' : 0 }}>
            <p
              className="max-w-[86%] rounded-[0.5em] border-[0.12em] border-white px-[0.8em] py-[0.3em] text-center font-festive text-[3.8em] font-bold leading-tight shadow-2xl"
              style={banner.group ? { background: banner.group.colour, color: banner.group.ink } : { background: '#F4B41A', color: '#14213D' }}
            >
              {banner.group ? (
                <>
                  <span aria-hidden="true">{banner.group.emoji} </span>
                  Team {banner.group.name} {banner.text}! <span aria-hidden="true">{'⭐'.repeat(Math.min(9, banner.stars))}</span>
                </>
              ) : (
                <>
                  {banner.text} <span aria-hidden="true">🎉</span>
                </>
              )}
            </p>
          </div>
        )}
        {!quietly && <Confetti burst={parties} />}
      </div>

      {panel && panel !== 'show' && (
        <div className="fixed left-0 top-0 z-50 flex h-full w-full overflow-y-auto bg-xmas-night/95 p-5" onClick={() => setPanel(null)}>
          <div className="m-auto max-w-4xl text-center" onClick={(e) => e.stopPropagation()}>
            {panel === 'add' && (
              <>
                <p className="font-festive text-3xl font-bold">Which group plays without a tablet?</p>
                <p className="mt-2 text-lg text-white/85">It gets its place on the TV, and you give it stars: for robots, paper games and good teamwork.</p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  {GROUPS.filter((g) => !shown.some((v) => v.id === g.id)).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setPanel(null);
                        void lead('stars', { group: g.id, add: 0 });
                      }}
                      className={`min-h-[56px] rounded-2xl px-5 font-festive text-xl font-semibold ${RING}`}
                      style={{ background: g.colour, color: g.ink }}
                    >
                      <span aria-hidden="true">{g.emoji} </span>
                      {g.name}
                    </button>
                  ))}
                </div>
                <Button autoFocus look="plain" className="mt-8" onClick={() => setPanel(null)}>
                  Back
                </Button>
              </>
            )}
            {panel === 'versus' && (
              <ChallengePanel
                running={live ? challenge : null}
                tablets={tablets.length}
                level={level}
                onLevel={setLevel}
                onStart={startChallenge}
                onStop={() => {
                  setPanel(null);
                  if (challenge) void versus({ act: 'stop', n: challenge.n });
                }}
                onClose={() => setPanel(null)}
              />
            )}
            {panel === 'games' && (
              <>
                <p className="font-festive text-3xl font-bold">A game for everybody, on this TV</p>
                <p className="mt-2 text-lg text-white/85">The groups stay on the board. After the game you are back with them.</p>
                <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {/* Not the game with the secret card: here everybody would see it. */}
                  {GAMES.filter((g) => g.id !== 'act').map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setPanel(null);
                        setPlaying(g);
                      }}
                      className={`flex min-h-[56px] items-center gap-3 rounded-2xl bg-white/10 px-4 text-left font-festive text-lg font-semibold ring-1 ring-inset ring-white/25 hover:bg-white/20 ${RING}`}
                    >
                      <span aria-hidden="true" className="text-2xl">
                        {g.emoji}
                      </span>
                      {g.title}
                    </button>
                  ))}
                </div>
                <Button autoFocus look="plain" className="mt-8" onClick={() => setPanel(null)}>
                  Back
                </Button>
              </>
            )}
            {panel === 'close' && (
              <>
                <p className="font-festive text-3xl font-bold">Finished for today?</p>
                <p className="mx-auto mt-2 max-w-xl text-lg text-white/85">
                  {mayLead ? 'First show everybody what they have won. Then finish: that takes the board off every TV and deletes it.' : 'This screen stops. The others go on.'}
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  {!phone && shown.length > 0 && <Button onClick={() => setPanel('show')}>The final show</Button>}
                  <Button autoFocus look="plain" onClick={() => setPanel(null)}>
                    Go on playing
                  </Button>
                  {!at.lead && (
                    <Button look="plain" onClick={onEnd}>
                      Stop on this screen only
                    </Button>
                  )}
                  {mayLead && (
                    <HoldButton look="berry" onHold={() => void finish()}>
                      Hold: finish for everybody
                    </HoldButton>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {panel === 'show' && <FinalShow views={shown} onClose={() => setPanel(null)} />}

      {playing && Playing && (
        <div className="fixed left-0 top-0 z-50 h-full w-full overflow-y-auto">
          <GameFrame game={playing} back="Back to the groups" onExit={() => setPlaying(null)}>
            <Playing />
          </GameFrame>
        </div>
      )}

      {challenge && !phone && panel !== 'show' && playing === null && closed !== challenge.n && (
        <ChallengeStage challenge={challenge} phase={phase} skew={skew} mayLead={mayLead} onClose={() => setClosed(challenge.n)} onAgain={() => startChallenge(challenge.game, challenge.level)} />
      )}

      {problem && (
        <button type="button" role="alert" className={`fixed bottom-16 left-1/2 z-50 -translate-x-1/2 rounded-2xl bg-white px-6 py-3 text-lg font-semibold text-xmas-berry shadow-xl ${RING}`} onClick={() => setProblem('')}>
          {problem}
        </button>
      )}
    </>
  );
}

/**
 * The library of the database can break in a window that is open for hours,
 * and then only a reload helps. The board comes back by itself.
 */
function useFreshStart(): void {
  useEffect(() => {
    let last = Date.now();
    const look = (e: ErrorEvent | PromiseRejectionEvent) => {
      const what = 'reason' in e ? String((e.reason as Error | undefined)?.message ?? e.reason) : e.message;
      if (!what.includes('INTERNAL ASSERTION FAILED') || Date.now() - last < 120_000) return;
      last = Date.now();
      // Without internet a reload would leave nothing at all.
      fetch(window.location.pathname, { cache: 'no-store' }).then(
        (answer) => answer.ok && window.location.reload(),
        () => undefined,
      );
    };
    window.addEventListener('error', look);
    window.addEventListener('unhandledrejection', look);
    return () => {
      window.removeEventListener('error', look);
      window.removeEventListener('unhandledrejection', look);
    };
  }, []);
}

export default function TvBoard() {
  // undefined: not looked yet (the server does not know what this TV remembers).
  const [at, setAt] = useState<Saved | null | undefined>(undefined);
  useEffect(() => setAt(stored()), []);
  useEffect(() => keepSoundAwake(), []);
  useFreshStart();
  const open = (s: Saved) => {
    store(s);
    setAt(s);
  };
  const end = useCallback(() => {
    store(null);
    setAt(null);
  }, []);

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-gradient-to-b from-xmas-night via-xmas-dusk to-[#3A66A8] text-white">
      {/* What is not measured in the size of the TV grows with it too: the quiz must be read from the last row. */}
      <style data-tv-only="">{'html { font-size: max(100%, min(1.17vmax, 2.08vmin)); }'}</style>
      <Snowfall flakes={at ? 18 : 34} />
      {!at && <Garland />}
      {at === undefined ? null : at ? <Board key={at.board} at={at} onEnd={end} /> : <Door onOpen={open} />}
    </div>
  );
}
