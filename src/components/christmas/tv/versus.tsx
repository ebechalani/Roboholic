'use client';

/**
 * A challenge on the tablet: all groups of the TV play the same game at the
 * same moment. Here are the countdown, the clock and the place at the end, and
 * what a game needs to take part: `useVersus` and `useScore`.
 */
import { useEffect, useLayoutEffect, useMemo, useReducer, useState, useSyncExternalStore } from 'react';
import { LAST_WORD, medal, phaseEnds, phaseOf, placeName, versusOf, type Challenge, type Level, type Phase } from '@/lib/christmas/challenge';
import { gameById, type GameId, type GameInfo } from '@/lib/christmas/games';
import { Button, clock } from '../kit';
import { sfx } from '../sound';
import { lastScore, openRound, scoreNow, setScore, useOnAir, useRound } from './onair';

/** Before every `useEffect` of the page, also those of the parts inside. (The server draws nothing of it.) */
const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect;

// ── The time ─────────────────────────────────────────────────────

/** The phase of a challenge, on a screen whose clock is `skew` behind the server. Draws again when it changes, and not before. */
export function usePhase(c: Challenge | null, skew: number): Phase {
  const [, again] = useReducer((n: number) => n + 1, 0);
  const phase = c ? phaseOf(c, Date.now() + skew) : 'gone';
  useEffect(() => {
    if (!c) return;
    let timer = 0;
    const look = () => {
      const now = Date.now() + skew;
      const next = phaseOf(c, now);
      if (next !== phase) return again();
      // Not later than in a second: a clock that somebody sets meanwhile must not make it hang.
      if (next !== 'gone') timer = window.setTimeout(look, Math.max(30, Math.min(1000, phaseEnds(c, next) - now)));
    };
    look();
    return () => window.clearTimeout(timer);
  }, [c, skew, phase]);
  return phase;
}

/** The seconds until this moment on the clock of the server, counted down. */
export function useSeconds(until: number, skew: number): number {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = window.setInterval(again, 200);
    return () => window.clearInterval(timer);
  }, []);
  return Math.max(0, Math.ceil((until - Date.now() - skew) / 1000));
}

// ── What this tablet is in ───────────────────────────────────────

/** The challenge that the group has seen to its end and closed. */
let closed = 0;
const listeners = new Set<() => void>();
function close(n: number): void {
  closed = n;
  listeners.forEach((l) => l());
}
const useClosed = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => closed,
    () => 0,
  );

export interface Running {
  challenge: Challenge;
  phase: Exclude<Phase, 'gone'>;
  skew: number;
}

/** The challenge of our TV, as long as it matters to this tablet. */
export function useChallenge(): Running | null {
  const { challenge, skew } = useRound();
  const shut = useClosed();
  const phase = usePhase(challenge, skew);
  return useMemo(() => (challenge && phase !== 'gone' && shut !== challenge.n ? { challenge, phase, skew } : null), [challenge, phase, skew, shut]);
}

/** What a game knows about the challenge that it is played in. */
export interface Versus {
  /** The number of the challenge: `setScore` wants it. */
  n: number;
  /** The same on every tablet. A game takes all its luck from it. */
  seed: number;
  level: Level;
  /** `soon`: wait for GO. `go`: play. `over`: the time is up, nothing moves any more. */
  phase: 'soon' | 'go' | 'over';
  /** How long the round is, and when it ends on the clock of this tablet (Date.now()). */
  seconds: number;
  ends: number;
}

/**
 * For a game: whether all groups play it against each other now. null: play
 * as always. The page starts the game anew when a challenge begins and when
 * it is over, so nothing of it has to be cleared away.
 */
export function useVersus(game: GameId): Versus | null {
  const now = useChallenge();
  const n = now && now.challenge.game === game && !now.challenge.off ? now.challenge.n : 0;
  // Before the game says its first points: a game that is opened again in the same challenge counts from nothing, and the group keeps what it had.
  useBeforePaint(() => {
    if (n) openRound(n);
  }, [n]);
  return useMemo(() => {
    if (!now || now.challenge.game !== game || now.challenge.off) return null;
    const { n, seed, level, starts, ends } = now.challenge;
    return { n, seed, level, phase: now.phase, seconds: Math.round((ends - starts) / 1000), ends: ends - now.skew };
  }, [now, game]);
}

/**
 * Tell the TV the points of this group: more is better. Before GO there are
 * none. `finished`: through before the time is up (home in a race); when all
 * groups are, nobody has to wait for the clock.
 */
export function useScore(versus: Versus | null, score: number, finished = false): void {
  const n = versus?.n ?? 0;
  const counts = versus !== null && versus.phase !== 'soon';
  useEffect(() => {
    if (counts) setScore(n, score, finished);
  }, [n, counts, score, finished]);
}

/** The number of the challenge that the open game is played in, or 0: a new number means a new game. */
export const useVersusKey = (): number => {
  const now = useChallenge();
  return now && !now.challenge.off ? now.challenge.n : 0;
};

// ── What the group sees of it ────────────────────────────────────

const COVER = 'fixed left-0 top-0 z-[60] flex h-full w-full flex-col items-center justify-center gap-3 overflow-y-auto bg-xmas-night/95 p-5 text-center text-white print:hidden';

function Countdown({ now }: { now: Running }) {
  const seconds = useSeconds(now.challenge.starts, now.skew);
  const game = gameById(now.challenge.game)!;
  useEffect(() => {
    if (seconds > 0 && seconds <= 3) sfx.tick();
  }, [seconds]);
  return (
    <div data-tv-skip="" role="status" className={COVER}>
      <p className="font-festive text-3xl font-bold text-xmas-gold sm:text-4xl">🏁 Challenge!</p>
      <p className="font-festive text-4xl font-bold sm:text-6xl">
        <span aria-hidden="true">{game.emoji} </span>
        {game.title}
      </p>
      <p className="max-w-xl text-xl sm:text-2xl">{versusOf(game.id)?.how}</p>
      <p className="font-festive text-[7rem] font-bold leading-none text-xmas-gold tabular-nums sm:text-[10rem] [@media(max-height:30rem)]:text-[4.5rem]">{seconds}</p>
      <p className="max-w-xl text-lg text-white/85">All teams play at the same time. The best three win stars.</p>
    </div>
  );
}

function Finish({ now }: { now: Running }) {
  const { group } = useOnAir();
  const { challenge } = now;
  const place = challenge.result ? challenge.result.findIndex((p) => p.group === group?.id) + 1 : 0;
  const mine = place > 0 ? challenge.result![place - 1] : null;
  const known = challenge.result !== null;
  // The way out comes with the place of the group, or when no TV has said who won.
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), LAST_WORD + 8000);
    return () => window.clearTimeout(timer);
  }, []);
  const offered = known || late;
  // A finger that still plays must not close this.
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    if (!offered) return;
    const timer = window.setTimeout(() => setCalm(true), 1500);
    return () => window.clearTimeout(timer);
  }, [offered]);
  useEffect(() => {
    if (!known) return;
    if (place > 0 && place <= 3) sfx.win();
    else sfx.good();
  }, [known, place]);
  const points = mine?.score ?? scoreNow(challenge.n);
  return (
    <div data-tv-skip="" role="status" className={COVER}>
      {challenge.off ? (
        <p className="font-festive text-3xl font-bold sm:text-5xl">The coach stopped the challenge.</p>
      ) : (
        <>
          <p className="font-festive text-3xl font-bold text-xmas-gold sm:text-4xl">⏱ Time is up!</p>
          {!known ? (
            <>
              <p className="font-festive text-4xl font-bold sm:text-6xl">
                {points} {points === 1 ? 'point' : 'points'}
              </p>
              <p className="text-xl sm:text-2xl">Look at the TV: who has won?</p>
            </>
          ) : mine ? (
            <>
              <p className="font-festive text-6xl font-bold leading-tight sm:text-8xl">
                {medal(place)} {placeName(place)} place
              </p>
              <p className="font-festive text-3xl font-bold sm:text-4xl">
                {mine.score} {mine.score === 1 ? 'point' : 'points'}
                {mine.stars > 0 && <span className="text-xmas-gold"> · +{mine.stars} ⭐</span>}
              </p>
              <p className="text-xl">{place === 1 ? 'You have won!' : place <= 3 ? 'Well done!' : 'Well played!'}</p>
            </>
          ) : (
            <p className="font-festive text-3xl font-bold sm:text-5xl">No points this time. The next one is yours!</p>
          )}
          {offered && (
            <Button look="plain" className={`mt-4 ${calm ? '' : 'pointer-events-none'}`} onClick={() => close(challenge.n)}>
              Go on playing
            </Button>
          )}
        </>
      )}
    </div>
  );
}

/** Over everything else on the page: the countdown before a challenge, and the place after it. */
export function ChallengeCover() {
  const now = useChallenge();
  const phase = now?.phase;
  const n = now?.challenge.n;
  useEffect(() => {
    if (phase !== 'over') return;
    // The game says its last points first.
    const timer = window.setTimeout(lastScore, 150);
    return () => window.clearTimeout(timer);
  }, [phase, n]);
  if (!now || now.phase === 'go') return null;
  return now.phase === 'soon' ? <Countdown now={now} /> : <Finish key={now.challenge.n} now={now} />;
}

/** In the frame of the game: how long the challenge still runs. */
export function ChallengeClock() {
  const now = useChallenge();
  return now?.phase === 'go' ? <Clock now={now} /> : null;
}

function Clock({ now }: { now: Running }) {
  const seconds = useSeconds(now.challenge.ends, now.skew);
  return (
    <span role="timer" aria-label={`Challenge: ${seconds} seconds left`} className={`flex h-12 items-center gap-1.5 rounded-2xl bg-xmas-gold px-3 font-festive text-lg font-bold tabular-nums text-xmas-ink ${seconds <= 5 ? 'motion-safe:animate-pulse' : ''}`}>
      <span aria-hidden="true">🏁</span> {clock(seconds)}
    </span>
  );
}

/** On the page with all games: the way back into the challenge for a group that left it. */
export function ChallengeCall({ onPlay }: { onPlay(game: GameInfo): void }) {
  const now = useChallenge();
  const game = now?.phase === 'go' ? gameById(now.challenge.game) : undefined;
  if (!now || !game) return null;
  return (
    <button
      type="button"
      onClick={() => onPlay(game)}
      className="mx-auto mb-6 flex min-h-[64px] items-center gap-3 rounded-3xl bg-xmas-gold px-6 py-3 text-left font-festive text-2xl font-bold text-xmas-ink shadow-xl focus:outline-none focus-visible:ring-4 focus-visible:ring-white"
    >
      <span aria-hidden="true">🏁</span>
      <span>
        The challenge is on: {game.title}. <span className="underline underline-offset-4">Play!</span>
      </span>
    </button>
  );
}
