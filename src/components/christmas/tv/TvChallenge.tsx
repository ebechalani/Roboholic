'use client';

/**
 * A challenge on the TV: the coach starts one game for all groups, the TV
 * counts down, shows who is in front and, at the end, who has won.
 */
import { useEffect, useState } from 'react';
import { LAST_WORD, LEVELS, VERSUS, medal, placeName, versusOf, type Challenge, type Entry, type Level, type Phase } from '@/lib/christmas/challenge';
import { gameById } from '@/lib/christmas/games';
import { groupById } from '@/lib/christmas/tv';
import { Button, Choice, Confetti, Snowfall, clock } from '../kit';
import { sfx, speak } from '../sound';
import { Fit, TV_SIZE } from './fit';
import { useSeconds } from './versus';

const RING = 'focus:outline-none focus-visible:ring-4 focus-visible:ring-white';
const COVER = 'fixed left-0 top-0 z-50 flex h-full w-full flex-col p-[1.5em]';

// ── For the coach ────────────────────────────────────────────────

/** The window in which the coach starts a challenge, or stops the one that runs. */
export function ChallengePanel({ running, tablets, level, onLevel, onStart, onStop, onClose }: { running: Challenge | null; tablets: number; level: Level; onLevel(l: Level): void; onStart(game: string): void; onStop(): void; onClose(): void }) {
  if (running) {
    return (
      <>
        <p className="font-festive text-3xl font-bold">🏁 {gameById(running.game)!.title} is running</p>
        <p className="mt-2 text-lg text-white/85">When the time is up the TV shows who has won.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button autoFocus look="plain" onClick={onClose}>
            Back
          </Button>
          <Button look="berry" onClick={onStop}>
            Stop the challenge
          </Button>
        </div>
      </>
    );
  }
  return (
    <>
      <p className="font-festive text-3xl font-bold">🏁 A challenge for all teams</p>
      <p className="mx-auto mt-2 max-w-2xl text-lg text-white/85">
        Every tablet opens the same game at the same moment. The TV shows who is in front, and the best three teams win 3, 2 and 1 stars.
      </p>
      {tablets < 2 && <p className="mx-auto mt-3 max-w-2xl rounded-2xl bg-white/10 px-4 py-2 text-lg">{tablets === 0 ? 'No tablet is on the TV yet. The teams join first.' : 'Only one tablet is on the TV. It takes two for a challenge.'}</p>}
      <div className="mt-5">
        <Choice label="How hard" value={level} options={LEVELS.map((l) => ({ value: l.level, label: l.label, note: l.forWhom }))} onChange={onLevel} />
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {VERSUS.map((v) => {
          const game = gameById(v.game)!;
          return (
            <button key={v.game} type="button" onClick={() => onStart(v.game)} className={`flex min-h-[64px] items-center gap-3 rounded-2xl bg-white/10 px-4 py-2 text-left font-festive text-lg font-semibold ring-1 ring-inset ring-white/25 hover:bg-white/20 ${RING}`}>
              <span aria-hidden="true" className="text-3xl">
                {game.emoji}
              </span>
              <span>
                <span className="block leading-tight">{game.title}</span>
                <span className="block text-sm font-medium text-white/75">{clock(v.seconds)} min</span>
              </span>
            </button>
          );
        })}
      </div>
      <Button autoFocus look="plain" className="mt-8" onClick={onClose}>
        Back
      </Button>
    </>
  );
}

// ── While it runs ────────────────────────────────────────────────

/** In the head of the board: the game and the clock. The last seconds tick. */
export function ChallengeTitle({ challenge, skew, quiet }: { challenge: Challenge; skew: number; quiet: boolean }) {
  const seconds = useSeconds(challenge.ends, skew);
  useEffect(() => {
    if (!quiet && seconds > 0 && seconds <= 5) sfx.tick();
  }, [seconds, quiet]);
  const game = gameById(challenge.game)!;
  return (
    <span role="timer" aria-label={`Challenge, ${game.title}: ${seconds} seconds left`} className="flex items-center justify-center">
      {/* On a narrow board the name gives way, the clock does not. */}
      <span className="min-w-0 truncate">
        <span aria-hidden="true">🏁 </span>
        {game.title}
      </span>
      <span className={`ml-[0.3em] flex-none rounded-[0.3em] bg-xmas-gold px-[0.4em] tabular-nums text-xmas-ink ${seconds <= 5 ? 'motion-safe:animate-pulse' : ''}`}>{clock(seconds)}</span>
    </span>
  );
}

/** The foot of the board: who is in front. */
export function ChallengeStrip({ ranks }: { ranks: readonly Entry[] }) {
  if (ranks.length === 0) return <span className="text-white/85">🏁 Who gets the first point?</span>;
  return (
    <>
      {ranks.map((r, i) => {
        const g = groupById(r.group)!;
        return (
          <span key={r.group} className="rounded-[0.3em] px-[0.45em]" style={{ background: g.colour, color: g.ink }}>
            {medal(i + 1) || `${placeName(i + 1)} `}
            <span aria-hidden="true">{g.emoji} </span>
            <strong>{g.name}</strong> <span className="tabular-nums">{r.score}</span>
          </span>
        );
      })}
    </>
  );
}

function Countdown({ challenge, skew }: { challenge: Challenge; skew: number }) {
  const seconds = useSeconds(challenge.starts, skew);
  const game = gameById(challenge.game)!;
  useEffect(() => {
    if (seconds > 0 && seconds <= 5) sfx.tick();
  }, [seconds]);
  useEffect(() => {
    sfx.bell();
    const voice = window.setTimeout(() => speak(`Challenge! ${game.title}. Get ready!`), 600);
    return () => window.clearTimeout(voice);
  }, [game.title]);
  return (
    <div role="status" className={`${COVER} bg-xmas-night/95`} style={TV_SIZE}>
      <Fit wide={30} high={17} className="flex-1">
        <span className="font-festive text-[1.7em] font-bold leading-tight text-xmas-gold">🏁 Challenge!</span>
        <span className="font-festive text-[2.6em] font-bold leading-tight">
          <span aria-hidden="true">{game.emoji} </span>
          {game.title}
        </span>
        <span className="mt-[0.2em] max-w-[24em] text-[1.15em] leading-snug">{versusOf(game.id)?.how}</span>
        <span className="font-festive text-[6.5em] font-bold leading-none tabular-nums text-xmas-gold">{seconds}</span>
        <span className="text-[1em] text-white/85">Look at your tablet. The best three teams win stars.</span>
      </Fit>
    </div>
  );
}

/** GO, for a moment. A TV that is switched on in the middle of the game does not say it. */
function Go({ challenge, skew }: { challenge: Challenge; skew: number }) {
  const [on, setOn] = useState(() => Date.now() + skew - challenge.starts < 1500);
  useEffect(() => {
    if (!on) return;
    sfx.bell();
    speak('Go!');
    const timer = window.setTimeout(() => setOn(false), 1300);
    return () => window.clearTimeout(timer);
  }, [on]);
  if (!on) return null;
  return (
    <div aria-hidden="true" className={`${COVER} pointer-events-none items-center justify-center`} style={TV_SIZE}>
      <p className="xmas-pop rounded-[0.3em] bg-xmas-gold px-[0.6em] font-festive text-[14em] font-bold leading-tight text-xmas-ink shadow-2xl">GO!</p>
    </div>
  );
}

/** The time is up, and the last points are on their way. Without a TV that may say who has won, this goes away again. */
function Drums({ challenge, skew }: { challenge: Challenge; skew: number }) {
  const waiting = useSeconds(challenge.ends + LAST_WORD + 8000, skew) > 0;
  useEffect(() => {
    sfx.bell();
    speak('Time is up!');
  }, []);
  if (!waiting) return null;
  return (
    <div role="status" className={`${COVER} bg-xmas-night/90`} style={TV_SIZE}>
      <Fit wide={22} high={9} className="flex-1">
        <span className="font-festive text-[3em] font-bold leading-tight text-xmas-gold">⏱ Time is up!</span>
        <span className="font-festive text-[1.7em] font-semibold">And the winner is…</span>
      </Fit>
    </div>
  );
}

/** Who has won: the third first, the winner last, so that the room can hold its breath. */
function Podium({ challenge, mayLead, onClose, onAgain }: { challenge: Challenge; mayLead: boolean; onClose(): void; onAgain(): void }) {
  const result = challenge.result ?? [];
  const top = result.slice(0, 3);
  const [told, setTold] = useState(0);
  const all = told >= top.length;
  useEffect(() => {
    if (all) return;
    const timer = window.setTimeout(
      () => {
        setTold(told + 1);
        sfx.star();
      },
      told === 0 ? 700 : 1500,
    );
    return () => window.clearTimeout(timer);
  }, [told, all]);
  const first = top[0] ? groupById(top[0].group)!.name : '';
  useEffect(() => {
    if (!all) return;
    sfx.win();
    const voice = window.setTimeout(() => speak(first ? `Team ${first} wins!` : 'Nobody has points this time.'), 700);
    return () => window.clearTimeout(voice);
  }, [all, first]);
  const game = gameById(challenge.game)!;
  const size = ['2.5em', '1.9em', '1.6em'];
  return (
    <div className={`${COVER} bg-gradient-to-b from-xmas-night to-xmas-dusk`} style={TV_SIZE}>
      <Snowfall />
      {/* Wide enough for the longest name with four figures of points. */}
      <Fit wide={46} high={24} className="relative flex-1">
        <span className="font-festive text-[1.5em] font-semibold leading-tight">
          {/* The race has the flag already. */}
          {game.emoji === '🏁' ? '' : '🏁 '}
          {game.emoji} {game.title}
        </span>
        {top.length === 0 ? (
          <span className="mt-[0.5em] font-festive text-[2.2em] font-bold leading-tight">Nobody has points this time. Once more?</span>
        ) : (
          <span className="mt-[0.5em] flex max-w-full flex-col gap-[0.35em]">
            {top.map((p, i) => {
              const g = groupById(p.group)!;
              return (
                <span
                  key={p.group}
                  role={top.length - i <= told ? 'status' : undefined}
                  className={`flex items-center gap-[0.5em] rounded-[0.4em] px-[0.7em] py-[0.1em] font-festive font-bold leading-snug ${top.length - i <= told ? 'xmas-pop' : 'invisible'}`}
                  style={{ background: g.colour, color: g.ink, fontSize: size[i] }}
                >
                  <span aria-hidden="true">{medal(i + 1)}</span>
                  <span aria-hidden="true">{g.emoji}</span>
                  <span className="min-w-0 flex-1 truncate text-left">Team {g.name}</span>
                  <span className="whitespace-nowrap tabular-nums">
                    {p.score} · +{p.stars} ⭐
                  </span>
                </span>
              );
            })}
          </span>
        )}
        {result.length > 3 && (
          <span className={`mt-[0.8em] flex max-w-[31em] flex-wrap justify-center gap-[0.4em] ${all ? '' : 'invisible'}`}>
            {result.slice(3).map((p, i) => {
              const g = groupById(p.group)!;
              return (
                <span key={p.group} className="rounded-[0.4em] px-[0.5em] py-[0.15em] font-festive text-[1em] font-bold" style={{ background: g.colour, color: g.ink }}>
                  {placeName(i + 4)} {g.emoji} {p.score}
                </span>
              );
            })}
          </span>
        )}
      </Fit>
      <Confetti burst={all && top.length > 0 ? challenge.n % 1000 + 1 : 0} />
      <div className="relative flex flex-wrap justify-center gap-3 text-base">
        <button type="button" onClick={onClose} className={`rounded-xl bg-black/25 px-5 py-2 font-semibold text-white hover:bg-black/40 ${RING}`}>
          Back to the groups
        </button>
        {mayLead && (
          <button type="button" onClick={onAgain} className={`rounded-xl bg-xmas-gold px-5 py-2 font-semibold text-xmas-ink ${RING}`}>
            Once more
          </button>
        )}
      </div>
    </div>
  );
}

/** Everything that lies over the board during a challenge. */
export function ChallengeStage({ challenge, phase, skew, mayLead, onClose, onAgain }: { challenge: Challenge; phase: Phase; skew: number; mayLead: boolean; onClose(): void; onAgain(): void }) {
  if (phase === 'soon') return <Countdown key={challenge.n} challenge={challenge} skew={skew} />;
  if (phase === 'go') return <Go key={challenge.n} challenge={challenge} skew={skew} />;
  if (phase !== 'over') return null;
  if (challenge.off) {
    return (
      <div role="status" className="pointer-events-none fixed left-0 top-[24%] z-40 flex w-full justify-center px-[2em]" style={TV_SIZE}>
        <p className="rounded-[0.5em] border-[0.12em] border-white bg-xmas-night px-[0.8em] py-[0.3em] text-center font-festive text-[3em] font-bold shadow-2xl">The challenge was stopped.</p>
      </div>
    );
  }
  return challenge.result ? <Podium key={challenge.n} challenge={challenge} mayLead={mayLead} onClose={onClose} onAgain={onAgain} /> : <Drums key={challenge.n} challenge={challenge} skew={skew} />;
}
