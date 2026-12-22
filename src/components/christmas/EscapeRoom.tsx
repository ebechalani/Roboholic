'use client';

/**
 * The Locked Workshop (ages 10–15): five locks, in any order, so a team can
 * split up. The game is kept in this browser tab: an accidental reload does
 * not cost a team its half hour.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Lightbulb, Lock as LockIcon, LockOpen } from 'lucide-react';
import { HINT_MINUTES, ROOMS, STORY, opens, tidyAnswer, type EscapeSet } from '@/lib/christmas/escape';
import { Button, Choice, Confetti, Paper, clock } from './kit';
import PuzzleView from './PuzzleView';
import { sfx } from './sound';
import { award, useOnAir, useStatus } from './tv/onair';

const SAVE_KEY = 'rh-christmas:escape';

interface Game {
  set: EscapeSet;
  /** The puzzles are on printed cards hidden in the room; the screen only takes the codes. */
  cards: boolean;
  startedAt: number;
  /** When the time is up (hints move it closer). */
  endsAt: number;
  opened: string[];
  /** Which group on the TV opened a lock. The next group on this tablet gets no stars for it. */
  by: Record<string, string>;
  /** How many hints were used for each lock. */
  hints: Record<string, number>;
  /** When the last lock opened. */
  finishedAt: number | null;
}

/** The saved game, or null when there is none or it is not one of ours. */
function readGame(): Game | null {
  try {
    const g = JSON.parse(window.sessionStorage.getItem(SAVE_KEY) ?? 'null') as Partial<Game> | null;
    if (!g || !g.set || !(g.set in ROOMS) || typeof g.startedAt !== 'number' || typeof g.endsAt !== 'number' || !Array.isArray(g.opened)) return null;
    return { set: g.set, cards: g.cards === true, startedAt: g.startedAt, endsAt: g.endsAt, opened: g.opened, by: g.by ?? {}, hints: g.hints ?? {}, finishedAt: g.finishedAt ?? null };
  } catch {
    return null;
  }
}

function saveGame(game: Game | null): void {
  try {
    if (game) window.sessionStorage.setItem(SAVE_KEY, JSON.stringify(game));
    else window.sessionStorage.removeItem(SAVE_KEY);
  } catch {
    // Storage switched off: the game then only lives as long as the page.
  }
}

export default function EscapeRoom() {
  const [set, setSet] = useState<EscapeSet>('elves');
  const [cards, setCards] = useState(false);
  const [game, setGame] = useState<Game | null>(readGame);
  const [now, setNow] = useState(() => Date.now());
  const [at, setAt] = useState(0);
  const [typed, setTyped] = useState('');
  /** Grows with every wrong code, so the box wobbles each time. */
  const [wrong, setWrong] = useState(0);
  const [parties, setParties] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const { group } = useOnAir();

  const change = (next: Game | null) => {
    setGame(next);
    saveGame(next);
  };

  const playing = game !== null && game.finishedAt === null;
  const total = game ? ROOMS[game.set].locks.length : 0;
  const openLocks = game?.opened.length ?? 0;
  useStatus(!game ? '' : playing ? `${openLocks} of ${total} locks are open` : 'The workshop is open!', openLocks, total);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [playing]);

  if (!game) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-7 text-center">
        <Paper className="max-w-2xl">
          <p className="font-festive text-xl font-medium leading-relaxed sm:text-2xl">{STORY}</p>
        </Paper>
        <Choice
          label="Level"
          value={set}
          options={(Object.keys(ROOMS) as EscapeSet[]).map((s) => ({ value: s, label: ROOMS[s].label, note: `${ROOMS[s].ages}, ${ROOMS[s].minutes} minutes` }))}
          onChange={setSet}
        />
        <Choice
          label="Where are the puzzles?"
          value={cards ? 'cards' : 'screen'}
          options={[
            { value: 'screen', label: 'Puzzles on the screen', note: 'Nothing to prepare' },
            { value: 'cards', label: 'Cards hidden in the room', note: 'Printed by the coach' },
          ]}
          onChange={(v) => setCards(v === 'cards')}
        />
        <Button
          calm
          size="big"
          onClick={() => {
            const start = Date.now();
            setNow(start);
            setAt(0);
            setTyped('');
            setWrong(0);
            change({ set, cards, startedAt: start, endsAt: start + ROOMS[set].minutes * 60_000, opened: [], by: {}, hints: {}, finishedAt: null });
            sfx.bell();
          }}
        >
          Start the clock
        </Button>
      </div>
    );
  }

  const room = ROOMS[game.set];
  const hintsUsed = Object.values(game.hints).reduce((a, b) => a + b, 0);

  if (game.finishedAt !== null) {
    const seconds = Math.round((game.finishedAt - game.startedAt) / 1000);
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
        <Confetti burst={parties} />
        <span className="text-8xl" aria-hidden="true">
          🎄
        </span>
        <p className="font-festive text-4xl font-bold sm:text-6xl">The workshop is open!</p>
        <p className="text-xl text-white/90">
          Your team needed {clock(seconds)} minutes and {hintsUsed === 0 ? 'no hints' : hintsUsed === 1 ? '1 hint' : `${hintsUsed} hints`}.
        </p>
        <p className="max-w-lg text-lg text-white/85">All the presents are safe. Now let somebody from your team explain the hardest lock.</p>
        <Button calm onClick={() => change(null)}>
          Play again
        </Button>
      </div>
    );
  }

  const lock = room.locks[at];
  const isOpen = game.opened.includes(lock.id);
  const used = game.hints[lock.id] ?? 0;
  const left = Math.ceil((game.endsAt - now) / 1000);

  const go = (i: number) => {
    setAt(i);
    setTyped('');
    setWrong(0);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (isOpen || tidyAnswer(typed) === '') return;
    if (!opens(lock, typed)) {
      setWrong((w) => w + 1);
      sfx.oops();
      return;
    }
    const opened = [...game.opened, lock.id];
    const all = opened.length === room.locks.length;
    const by = { ...game.by, [lock.id]: group?.id ?? '' };
    award('escape', opened.filter((id) => !by[id] || by[id] === group?.id).length, all ? `opened the workshop in ${clock(Math.round((Date.now() - game.startedAt) / 1000))}` : `opened ${opened.length} of ${total} locks`);
    change({ ...game, opened, by, finishedAt: all ? Date.now() : null });
    setTyped('');
    setWrong(0);
    if (all) {
      setParties((p) => p + 1);
      sfx.win();
    } else {
      sfx.star();
      const rest = room.locks.findIndex((l) => !opened.includes(l.id));
      window.setTimeout(() => setAt((now) => (now === at ? rest : now)), 1200);
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-4">
      {/* All teams have the same puzzles, so the TV gets a card of its own and not the codes. */}
      <div data-tv-card="" className="hidden">
        <div className="fixed left-0 top-0 z-40 flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-xmas-night to-xmas-dusk text-center font-festive font-bold">
          <p className="text-[14vmin] leading-tight">{room.locks.map((l) => (game.opened.includes(l.id) ? '🔓' : '🔒')).join('')}</p>
          <p className={`text-[24vmin] leading-tight tabular-nums ${left <= 300 ? 'text-xmas-gold' : ''}`}>{left > 0 ? clock(left) : `+${clock(-left)}`}</p>
          <p className="text-[7vmin]">{hintsUsed === 0 ? 'No hints so far' : hintsUsed === 1 ? '1 hint' : `${hintsUsed} hints`}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="The five locks" className="flex gap-2">
          {room.locks.map((l, i) => {
            const open = game.opened.includes(l.id);
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => go(i)}
                aria-current={i === at}
                aria-label={`Lock ${i + 1}, ${open ? 'open' : 'closed'}`}
                className={`flex h-14 w-14 flex-col items-center justify-center rounded-2xl font-festive font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-white ${
                  i === at ? 'ring-4 ring-xmas-gold' : ''
                } ${open ? 'bg-[#1E7A4B]' : 'bg-white/10'}`}
              >
                {open ? <LockOpen size={20} aria-hidden="true" /> : <LockIcon size={20} aria-hidden="true" />}
                {i + 1}
              </button>
            );
          })}
        </div>
        <p className={`font-festive text-4xl font-bold tabular-nums ${left <= 300 ? 'text-xmas-gold' : ''}`} aria-label="Time left">
          {left > 0 ? clock(left) : `+${clock(-left)}`}
        </p>
      </div>
      {left <= 0 && <p className="rounded-2xl bg-white/10 px-4 py-2 text-center font-festive text-lg font-semibold">The time is up, but the presents still need you. Finish it!</p>}

      <Paper data-tv-skip="" className="flex flex-col gap-6">
        <div className="text-center">
          <h2 className="font-festive text-2xl font-bold sm:text-3xl">
            Lock {at + 1}: {lock.title}
          </h2>
          <p className="mx-auto mt-2 max-w-2xl text-lg leading-relaxed">{game.cards ? `Find card ${at + 1} in the room. Solve it together and type the code here.` : lock.task}</p>
        </div>
        {!game.cards && <PuzzleView puzzle={lock.puzzle} />}

        {isOpen ? (
          <p className="flex items-center justify-center gap-3 rounded-2xl bg-[#1E7A4B] px-4 py-4 text-center font-festive text-2xl font-semibold text-white">
            <LockOpen size={28} aria-hidden="true" /> Open! The code was {lock.answer}.
          </p>
        ) : (
          <form onSubmit={submit} className="flex flex-col items-center gap-3">
            <div key={wrong} className={`flex w-full max-w-md gap-2 ${wrong > 0 ? 'xmas-wobble' : ''}`}>
              <label className="sr-only" htmlFor="escape-code">
                The code
              </label>
              <input
                id="escape-code"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={20}
                autoFocus={wrong > 0}
                placeholder={/^\d+$/.test(lock.answer) ? `${lock.answer.length} digits` : `${lock.answer.length} letters`}
                className="min-h-[56px] min-w-0 flex-1 rounded-2xl border-2 border-xmas-ink bg-white px-4 text-center font-mono text-2xl font-bold uppercase tracking-[0.2em] placeholder:text-base placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-[#6B7280] focus:outline-none focus:ring-4 focus:ring-xmas-gold"
              />
              <Button type="submit" look="pine" className="min-w-[96px] text-lg">
                Open
              </Button>
            </div>
            <p aria-live="polite" className="min-h-[1.75rem] font-festive text-lg font-semibold text-xmas-berry">
              {wrong > 0 ? 'Not yet. Check it once more.' : ''}
            </p>
          </form>
        )}

        {!isOpen && (
          <div className="flex flex-col items-center gap-3 border-t border-[#E3D6BB] pt-4">
            {lock.hints.slice(0, used).map((h) => (
              <p key={h} className="flex max-w-2xl items-start gap-2 text-lg">
                <Lightbulb size={22} className="mt-1 shrink-0 text-[#B7791F]" aria-hidden="true" /> {h}
              </p>
            ))}
            {used < lock.hints.length && (
              <Button
                calm
                look="paper"
                onClick={() => {
                  sfx.tap();
                  change({ ...game, hints: { ...game.hints, [lock.id]: used + 1 }, endsAt: game.endsAt - HINT_MINUTES * 60_000 });
                }}
              >
                <Lightbulb size={20} aria-hidden="true" /> {used === 0 ? 'Hint' : 'Another hint'} (costs {HINT_MINUTES} minute)
              </Button>
            )}
          </div>
        )}
      </Paper>

      <div className="flex justify-center">
        {leaving ? (
          <div className="flex items-center gap-2 rounded-2xl bg-white/10 p-3">
            <span className="font-festive font-semibold">Stop this game?</span>
            <Button
              calm
              look="berry"
              onClick={() => {
                setLeaving(false);
                change(null);
              }}
            >
              Yes
            </Button>
            <Button calm look="plain" onClick={() => setLeaving(false)}>
              No
            </Button>
          </div>
        ) : (
          <Button calm look="plain" onClick={() => setLeaving(true)}>
            Stop the game
          </Button>
        )}
      </div>
    </div>
  );
}
