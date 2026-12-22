'use client';

/** Reindeer Race (2–4 players, one screen): tap to gallop on GO, stand still on STOP. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { RACE_LENGTH, newRace, passTime, tap, type RaceState } from '@/lib/christmas/race';
import { Button, Choice, Confetti } from './kit';
import { sfx } from './sound';
import { TEAMS } from './teams';

const KEYS = ['a', 'f', 'j', 'l'] as const;

type Phase = 'ready' | 'count' | 'racing' | 'over';

export default function ReindeerRace() {
  const [players, setPlayers] = useState(2);
  const [phase, setPhase] = useState<Phase>('ready');
  const [race, setRace] = useState<RaceState>(() => newRace(2, Math.random));
  const [count, setCount] = useState(3);
  const [slips, setSlips] = useState<readonly number[]>([]);
  const [wins, setWins] = useState([0, 0, 0, 0]);
  const [parties, setParties] = useState(0);
  // Four hands tap at once, so the race itself lives here and the screen follows.
  const latest = useRef(race);

  const show = useCallback((s: RaceState) => {
    latest.current = s;
    setRace(s);
  }, []);

  const ready = () => {
    show(newRace(players, Math.random));
    setSlips([]);
    setCount(3);
    setPhase('count');
    sfx.tick();
  };

  // Three, two, one, go.
  useEffect(() => {
    if (phase !== 'count') return;
    const timer = window.setTimeout(() => {
      if (count > 1) {
        setCount(count - 1);
        sfx.tick();
      } else {
        setPhase('racing');
        sfx.bell();
      }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [phase, count]);

  // The light.
  useEffect(() => {
    if (phase !== 'racing') return;
    let before = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const was = latest.current.go;
      const next = passTime(latest.current, Math.min(0.2, (now - before) / 1000), Math.random);
      before = now;
      latest.current = next;
      if (next.go === was) return;
      setRace(next);
      setSlips([]);
      if (next.go) sfx.good();
      else sfx.oops();
    }, 50);
    return () => window.clearInterval(timer);
  }, [phase]);

  const gallop = useCallback(
    (player: number) => {
      if (phase !== 'racing' || player >= latest.current.places.length) return;
      const { state, result } = tap(latest.current, player);
      if (result === 'nothing') return;
      show(state);
      if (result === 'slip') setSlips((s) => (s.includes(player) ? s : [...s, player]));
      if (state.winner !== null) {
        const { winner } = state;
        setWins((w) => w.map((n, i) => (i === winner ? n + 1 : n)));
        setParties((p) => p + 1);
        setPhase('over');
        sfx.win();
      }
    },
    [phase, show],
  );

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const player = KEYS.indexOf(e.key.toLowerCase() as (typeof KEYS)[number]);
      if (player >= 0 && !e.repeat) gallop(player);
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [gallop]);

  const go = phase === 'racing' && race.go;
  const sign =
    phase === 'count' ? { text: String(count), look: 'bg-white/15 text-white' }
    : phase === 'racing' ? (race.go ? { text: 'GO!', look: 'bg-[#1E9E57] text-white' } : { text: 'STOP', look: 'bg-[#D7263D] text-white' })
    : phase === 'over' && race.winner !== null ? { text: `${TEAMS[race.winner].name} wins!`, look: 'bg-xmas-gold text-xmas-ink' }
    : { text: 'Ready?', look: 'bg-white/15 text-white' };

  return (
    <div className="flex flex-1 flex-col items-center gap-4">
      <Confetti burst={parties} />
      <p aria-live="assertive" className={`w-full max-w-md rounded-3xl py-3 text-center font-festive text-4xl font-bold sm:text-5xl ${sign.look}`}>
        {sign.text}
      </p>
      <ul className="w-full space-y-2" aria-label="The race track">
        {race.places.map((place, i) => (
          <li key={TEAMS[i].name} className="relative h-[clamp(3.25rem,9vh,5.5rem)] overflow-hidden rounded-2xl bg-[#EAF3FF]" style={{ borderLeft: `10px solid ${TEAMS[i].colour}` }}>
            <span className="sr-only">
              {TEAMS[i].name}: {Math.round((place / RACE_LENGTH) * 100)} of 100
            </span>
            {/* The finish. */}
            <span aria-hidden="true" className="absolute inset-y-0 right-12 w-3" style={{ background: 'repeating-linear-gradient(0deg,#14213D 0 7px,#FFFFFF 7px 14px)' }} />
            <span
              aria-hidden="true"
              className="absolute top-1/2 text-[clamp(2.25rem,6.5vh,3.75rem)] leading-none transition-[left] duration-100 motion-reduce:transition-none"
              style={{ left: `calc((100% - 4.25rem) * ${place / RACE_LENGTH})`, transform: 'translateY(-50%) scaleX(-1)' }}
            >
              🦌
            </span>
            {slips.includes(i) && !go && <span className="absolute inset-y-0 left-1/2 flex -translate-x-1/2 items-center font-festive text-lg font-bold text-[#A61E37]">Slipped!</span>}
          </li>
        ))}
      </ul>
      {phase === 'ready' || phase === 'over' ? (
        <div className="flex flex-col items-center gap-4 text-center">
          <p className="max-w-lg text-lg text-white/90">Tap your button as fast as you can on GO. Tap on STOP, and you slide back on the ice!</p>
          <Choice
            label="How many players"
            value={players}
            options={[2, 3, 4].map((n) => ({ value: n, label: `${n} players` }))}
            onChange={(n) => {
              setPlayers(n);
              setWins([0, 0, 0, 0]);
              show(newRace(n, Math.random));
              setPhase('ready');
            }}
          />
          <Button size="big" onClick={ready}>
            {phase === 'over' ? 'Race again' : 'Start'}
          </Button>
          {phase === 'over' && (
            <p className="text-white/90">
              Races won: {wins.slice(0, players).map((w, i) => `${TEAMS[i].name} ${w}`).join(' · ')}
            </p>
          )}
        </div>
      ) : (
        <div className="mt-auto grid w-full gap-3" style={{ gridTemplateColumns: `repeat(${players}, minmax(0, 1fr))` }}>
          {race.places.map((_, i) => (
            <button
              key={TEAMS[i].name}
              type="button"
              onPointerDown={() => gallop(i)}
              onClick={(e) => {
                if (e.detail === 0) gallop(i);
              }}
              className="flex h-[clamp(7rem,26vh,13rem)] touch-none flex-col items-center justify-center rounded-3xl font-festive text-xl font-bold shadow-xl active:brightness-75 focus:outline-none focus-visible:ring-4 focus-visible:ring-white sm:text-4xl"
              style={{ background: TEAMS[i].colour, color: TEAMS[i].ink }}
            >
              {TEAMS[i].name}
              <span className="text-base font-medium">key {KEYS[i].toUpperCase()}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
