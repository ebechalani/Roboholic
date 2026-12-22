'use client';

/** The tablet's way onto the TV: the button, and the window behind it. No child types a name: a group is an animal. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { MonitorUp, Tv, X } from 'lucide-react';
import { CODE_LENGTH, GROUPS, SLOW_TIPS, digits, isCode, type GroupId } from '@/lib/christmas/tv';
import { Button, HoldButton } from '../kit';
import { sfx } from '../sound';
import { TvError, ask } from './api';
import { canShare, clearNotice, goOnAir, leaveTv, shareScreen, unshareScreen, useOnAir } from './onair';
import { useAwake } from './useAwake';

const RING = 'focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70';

/** In the frame of a game: the animal and the stars of the group, or the way onto the TV. */
export function TvChip({ onOpen }: { onOpen(): void }) {
  const { state, group, stars } = useOnAir();
  if (state === 'off' || !group) {
    return (
      <button type="button" onClick={onOpen} aria-label="Show us on the TV" title="Show us on the TV" className={`flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-white hover:bg-white/20 ${RING}`}>
        <Tv size={22} aria-hidden="true" />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`On the TV: ${group.name}, ${stars} stars`}
      className={`flex h-12 items-center gap-1.5 rounded-2xl px-3 font-festive text-lg font-semibold ${state === 'waiting' ? 'opacity-60' : ''} ${RING}`}
      style={{ background: group.colour, color: group.ink }}
    >
      <Tv size={20} aria-hidden="true" />
      <span aria-hidden="true">{group.emoji}</span>
      <span className="tabular-nums">{stars}</span>
      <span aria-hidden="true">⭐</span>
    </button>
  );
}

/** A tablet that is on the TV keeps its screen on: a sleeping one shows nothing. */
export function StayOn() {
  useAwake(useOnAir().state !== 'off');
  return null;
}

/** When the place on the TV ended by itself, the group hears why, also in the middle of a game. */
export function TvNotice() {
  const { notice } = useOnAir();
  if (!notice) return null;
  return (
    <p role="status" data-tv-skip="" className="fixed bottom-4 left-0 z-40 flex w-full justify-center px-4 print:hidden">
      <button type="button" onClick={clearNotice} className={`flex min-h-[48px] items-center gap-3 rounded-2xl bg-white px-5 py-2 text-left font-semibold text-xmas-ink shadow-xl ${RING}`}>
        <Tv size={20} aria-hidden="true" className="shrink-0" /> {notice} <X size={20} aria-label="Close" className="shrink-0" />
      </button>
    </p>
  );
}

/** On the page with all games. */
export function TvButton({ onOpen }: { onOpen(): void }) {
  const { state, group, stars } = useOnAir();
  return (
    <div className="mt-6">
      {state === 'off' || !group ? (
        <Button look="plain" onClick={onOpen} className="text-lg">
          <Tv size={22} aria-hidden="true" /> Show us on the TV
        </Button>
      ) : (
        <button type="button" onClick={onOpen} className={`inline-flex min-h-[52px] items-center gap-2 rounded-2xl px-6 font-festive text-xl font-semibold ${RING}`} style={{ background: group.colour, color: group.ink }}>
          <Tv size={22} aria-hidden="true" /> {group.emoji} {group.name} is on the TV · {stars} ⭐
        </button>
      )}
    </div>
  );
}

/** Wrong numbers one after the other. After three of them a grown-up should look. */
let wrong = 0;
const PAUSE = 8000;

export function TvDialog({ code: fromLink, onClose }: { code: string; onClose(): void }) {
  const air = useOnAir();
  const [code, setCode] = useState(fromLink);
  /** The groups that are on the TV already; null until the code is known to be right. */
  const [taken, setTaken] = useState<readonly GroupId[] | null>(null);
  const [swap, setSwap] = useState<GroupId | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const [before] = useState(() => document.activeElement as HTMLElement | null);

  const say = (e: unknown) => setProblem(e instanceof TvError ? e.message : 'That did not work. Try again.');

  const look = useCallback(async (c: string) => {
    if (!isCode(c)) return;
    setBusy(true);
    setProblem('');
    try {
      setTaken((await ask<{ taken: GroupId[] }>('look', { code: c })).taken);
      wrong = 0;
    } catch (e) {
      const isWrong = e instanceof TvError && e.status === 404;
      // Nobody has to find out that the old digits must go first.
      if (isWrong) setCode('');
      if (isWrong && ++wrong >= 3) {
        setProblem('This number is wrong too. Ask your coach to type it.');
        await new Promise((go) => window.setTimeout(go, PAUSE));
      } else say(e);
    }
    setBusy(false);
  }, []);

  // The code came with the link from the TV.
  useEffect(() => void look(fromLink), [fromLink, look]);

  useEffect(() => {
    // The field for the code may have the focus already.
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    return () => before?.focus?.();
  }, [before]);

  const join = async (group: GroupId, force: boolean) => {
    setBusy(true);
    setProblem('');
    try {
      await goOnAir(code, group, force);
      sfx.win();
      onClose();
    } catch (e) {
      if (e instanceof TvError && e.data.taken) setSwap(group);
      else say(e);
      setBusy(false);
    }
  };

  const other = GROUPS.find((g) => g.id === swap);
  return (
    <div data-tv-skip="" className="fixed left-0 top-0 z-50 flex h-full w-full items-center justify-center overflow-y-auto bg-xmas-night/90 p-4 print:hidden" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label="On the TV"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          // The game under this window must not play along.
          e.stopPropagation();
        }}
        className="relative m-auto w-full max-w-2xl rounded-3xl bg-xmas-cream p-6 text-center text-xmas-ink shadow-2xl focus:outline-none sm:p-8"
      >
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 flex h-12 w-12 items-center justify-center rounded-2xl text-xmas-ink/70 hover:bg-black/5 focus:outline-none focus-visible:ring-4 focus-visible:ring-xmas-gold">
          <X size={24} aria-hidden="true" />
        </button>

        {air.state !== 'off' && air.group ? (
          <>
            <p className="font-festive text-3xl font-bold">
              {air.group.emoji} {air.group.name} is on the TV
            </p>
            <p className="mt-2 text-xl">
              {air.stars} ⭐ · number {air.code}
            </p>
            {air.state === 'waiting' && <p className="mt-2">No internet right now. It goes on by itself.</p>}
            <p className="mx-auto mt-4 max-w-md">A better result or a harder level brings more stars.</p>
            {air.slow && (
              <div className="mx-auto mt-4 max-w-md rounded-2xl bg-[#F6E7C6] px-4 py-3 text-left text-sm">
                <p className="font-semibold">🐢 For the coach: this tablet reaches the TV only now and then.</p>
                <ul className="mt-1 list-disc pl-5">
                  {SLOW_TIPS.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Button onClick={onClose}>Play</Button>
              {canShare() && (
                <Button
                  look="paper"
                  onClick={() => {
                    if (air.sharing) unshareScreen();
                    // Somebody who closes the browser's question simply does not share.
                    else shareScreen()?.catch(() => undefined);
                  }}
                >
                  <MonitorUp size={20} aria-hidden="true" /> {air.sharing ? 'Stop showing the window' : 'Show another window'}
                </Button>
              )}
              <HoldButton
                look="paper"
                onHold={() => {
                  void leaveTv();
                  onClose();
                }}
              >
                Hold: leave the TV
              </HoldButton>
            </div>
            {air.sharing && (
              <p role="status" className="mx-auto mt-4 max-w-md font-semibold">
                Now the coach taps your picture on the TV and presses “Show its window”.
              </p>
            )}
          </>
        ) : other ? (
          <>
            <p className="font-festive text-3xl font-bold">
              {other.emoji} {other.name} is a group already
            </p>
            <p className="mt-3 text-lg">Take another animal. Is it really your own group, and its tablet stopped? Then hold the white button, and this tablet goes on with its stars.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Button onClick={() => setSwap(null)}>Another animal</Button>
              <HoldButton look="paper" disabled={busy} onHold={() => void join(other.id, true)}>
                Hold: we are {other.name}
              </HoldButton>
            </div>
          </>
        ) : taken ? (
          <>
            <p className="font-festive text-3xl font-bold">Who are you?</p>
            <p className="mt-1 text-lg">Tap an animal. Then everybody in the room can see your game on the TV.</p>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {GROUPS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  disabled={busy}
                  onClick={() => (taken.includes(g.id) ? setSwap(g.id) : void join(g.id, false))}
                  className={`flex min-h-[64px] items-center justify-center gap-2 rounded-2xl px-3 font-festive text-xl font-bold ring-1 ring-inset ring-black/15 focus:outline-none focus-visible:ring-4 focus-visible:ring-xmas-ink disabled:opacity-60 ${taken.includes(g.id) ? 'opacity-40' : ''}`}
                  style={{ background: g.colour, color: g.ink }}
                >
                  <span aria-hidden="true">{g.emoji}</span> {g.name}
                </button>
              ))}
            </div>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void look(code);
            }}
          >
            <p className="font-festive text-3xl font-bold">Show us on the TV</p>
            <label htmlFor="join-code" className="mt-2 block text-lg">
              Which number is on the TV?
            </label>
            <input
              id="join-code"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              // Not disabled: then the keyboard of the tablet would go away.
              readOnly={busy}
              value={code}
              onChange={(e) => {
                const next = digits(e.target.value).slice(0, CODE_LENGTH);
                setCode(next);
                setProblem('');
                // The last digit is enough: no button to look for.
                if (next.length === CODE_LENGTH) void look(next);
              }}
              className="mt-4 w-64 rounded-2xl border-2 border-xmas-ink/20 bg-white px-4 py-3 text-center font-festive text-4xl font-bold tracking-[0.25em] read-only:opacity-60 focus:border-xmas-gold focus:outline-none focus:ring-4 focus:ring-xmas-gold/50"
            />
            <div className="mt-5">
              <Button type="submit" disabled={busy || !isCode(code)}>
                Go on
              </Button>
            </div>
            <p className="mt-5 text-sm text-xmas-ink/75">For the coach: open {typeof window === 'undefined' ? '' : window.location.host}/christmas/tv on the TV and press Start.</p>
          </form>
        )}
        <p role="alert" className="mt-3 min-h-[1.5rem] font-semibold text-xmas-berry">
          {problem}
        </p>
      </div>
    </div>
  );
}
