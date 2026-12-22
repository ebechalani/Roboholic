'use client';

/** Reindeer Race (2–4 players, one screen): tap to gallop on GO, stand still on STOP. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FASTEST, RACE_LENGTH, VERSUS_LENGTHS, lightAt, lightPlan, newRace, passTime, stride, tap, versusPoints, type RaceState } from '@/lib/christmas/race';
import { seededRng } from '@/lib/christmas/rng';
import { Button, Choice, Confetti, isKey, quick, useRest } from './kit';
import { sfx } from './sound';
import { TEAMS, type Team } from './teams';
import { GOALS, steps } from '@/lib/christmas/tv';
import { useAward, useOnAir, useStatus } from './tv/onair';
import { useScore, useVersus } from './tv/versus';

const KEYS = ['A', 'F', 'J', 'L'] as const;

type Phase = 'ready' | 'count' | 'racing' | 'over';

export default function ReindeerRace() {
  /** All groups of the TV race against each other: this tablet is one reindeer, and the whole room has the same light. */
  const versus = useVersus('race');
  const solo = versus !== null;
  const stage = versus?.phase;
  const seed = versus?.seed ?? 0;
  const seconds = versus?.seconds ?? 0;
  /** The end of the challenge and its GO, on the clock of this tablet. */
  const ends = versus?.ends ?? 0;
  const began = ends - seconds * 1000;
  const length = versus ? VERSUS_LENGTHS[versus.level] : RACE_LENGTH;
  /** When the light of the challenge changes. */
  const plan = useMemo(() => (solo ? lightPlan(seededRng(seed), seconds) : null), [solo, seed, seconds]);
  /** The milliseconds that were left when the reindeer came home in a challenge. */
  const [spare, setSpare] = useState<number | null>(null);
  const { group } = useOnAir();
  const [players, setPlayers] = useState(solo ? 1 : 2);
  const [phase, setPhase] = useState<Phase>('ready');
  const [race, setRace] = useState<RaceState>(() => newRace(solo ? 1 : 2, solo ? seededRng(seed) : Math.random));
  const [count, setCount] = useState(3);
  const [slips, setSlips] = useState<readonly number[]>([]);
  const [wins, setWins] = useState([0, 0, 0, 0]);
  const [parties, setParties] = useState(0);
  // Four hands tap at once, so the race itself lives here and the screen follows.
  const latest = useRef(race);
  const lastTap = useRef([0, 0, 0, 0]);
  /** When the reindeer of a challenge can gallop again. */
  const due = useRef(0);
  const [races, setRaces] = useState(0);
  useStatus(phase === 'racing' ? (race.go ? 'Gallop!' : 'Stop!') : phase === 'over' ? (solo ? 'Home!' : `${races} ${races === 1 ? 'race' : 'races'} so far`) : 'On your marks', Math.round(Math.max(...race.places)), length);
  useAward('race', phase === 'over', steps(races, GOALS.race), `ran ${races} reindeer ${races === 1 ? 'race' : 'races'}`);
  useScore(versus, versusPoints(race.places[0], length, spare), spare !== null);

  const show = useCallback((s: RaceState) => {
    latest.current = s;
    setRace(s);
  }, []);

  // In a challenge no button starts the race: GO does, for everybody at the same moment.
  // When the time is up the light says STOP for good.
  useEffect(() => {
    if (stage === 'go') setPhase((p) => (p === 'ready' ? 'racing' : p));
    else if (stage === 'over' && latest.current.winner === null) {
      show({ ...latest.current, go: false, since: 0 });
      setSlips([]);
    }
  }, [stage, show]);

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
    if (phase !== 'racing' || stage === 'over') return;
    let before = performance.now();
    const look = () => {
      const now = performance.now();
      const was = latest.current.go;
      // In a challenge the light follows the clock and not the luck of this tablet.
      const next = plan ? { ...latest.current, ...lightAt(plan, (Date.now() - began) / 1000) } : passTime(latest.current, Math.min(0.2, (now - before) / 1000), Math.random);
      before = now;
      latest.current = next;
      if (next.go === was) return;
      setRace(next);
      setSlips([]);
      if (next.go) sfx.good();
      else sfx.oops();
    };
    // A tablet that comes late into a challenge may come at STOP.
    if (plan) look();
    const timer = window.setInterval(look, 50);
    return () => window.clearInterval(timer);
  }, [phase, stage, plan, began]);

  const gallop = useCallback(
    (player: number, at: number) => {
      if (phase !== 'racing' || stage === 'over' || player >= latest.current.places.length || at - lastTap.current[player] < FASTEST) return;
      lastTap.current[player] = at;
      if (solo) {
        // A whole team hammers on one tablet: its reindeer is not faster than that of a small team.
        const next = stride(due.current, at);
        if (next === null) return;
        due.current = next;
      }
      const { state, result } = tap(latest.current, player, length);
      if (result === 'nothing') return;
      show(state);
      if (result === 'slip') setSlips((s) => (s.includes(player) ? s : [...s, player]));
      if (state.winner !== null) {
        const { winner } = state;
        setRaces((n) => n + 1);
        setWins((w) => w.map((n, i) => (i === winner ? n + 1 : n)));
        setParties((p) => p + 1);
        setPhase('over');
        sfx.win();
        // Who is home earlier in a challenge has more points: the time that is left counts.
        if (solo) setSpare(ends - Date.now());
      }
    },
    [phase, stage, length, solo, ends, show],
  );

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      // In a challenge the space bar is the big button. (On a button it presses that button, as always.)
      const space = solo && (e.key === ' ' || e.code === 'Space') && !(e.target instanceof HTMLButtonElement);
      if (space) e.preventDefault();
      const player = space ? 0 : KEYS.findIndex((k) => isKey(e, k));
      if (player >= 0 && !e.repeat) gallop(player, e.timeStamp);
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [gallop, solo]);

  // The others are still tapping when the winner comes home.
  const { resting } = useRest(phase, 1500);
  const go = phase === 'racing' && race.go;
  /** In a challenge the one reindeer is the team's own, in the colour that the group has on the TV. */
  const runners: readonly Team[] = solo ? [group ?? { ...TEAMS[0], name: 'Your team' }] : TEAMS;
  // With a picture: some children cannot read yet, and some cannot tell red from green.
  const winner = phase === 'over' && race.winner !== null ? runners[race.winner] : null;
  const sign = winner
    ? { picture: solo ? '🏠' : '🏆', text: solo ? 'Home!' : `${winner.name} wins!`, colour: winner.colour, ink: winner.ink }
    : phase === 'racing'
      ? { picture: race.go ? '🦌💨' : '✋', text: race.go ? 'GO!' : 'STOP', colour: race.go ? '#1E7A4B' : '#D7263D', ink: '#FFFFFF' }
      : { picture: '', text: phase === 'count' ? String(count) : 'Ready?', colour: '#2B3F6B', ink: '#FFFFFF' };

  return (
    <div className="flex flex-1 touch-pan-y flex-col items-center gap-4">
      <Confetti burst={parties} />
      {/* It stays in sight on a phone that is held sideways. */}
      <p aria-live="assertive" className="sticky top-0 z-10 w-full max-w-md rounded-3xl py-3 text-center font-festive text-4xl font-bold sm:text-5xl" style={{ background: sign.colour, color: sign.ink }}>
        {sign.picture && <span aria-hidden="true">{sign.picture} </span>}
        {sign.text}
      </p>
      <ul className="w-full space-y-2" aria-label="The race track">
        {race.places.map((place, i) => (
          <li key={runners[i].name} className="relative h-16 h-[clamp(3.25rem,9vh,5.5rem)] overflow-hidden rounded-2xl bg-[#EAF3FF]" style={{ borderLeft: `10px solid ${runners[i].colour}` }}>
            <span className="sr-only">
              {runners[i].name}: {Math.round((place / length) * 100)} of 100
            </span>
            <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center font-festive text-lg font-bold" style={{ color: slips.includes(i) && !go ? '#A61E37' : 'rgba(20,33,61,0.6)' }}>
              {slips.includes(i) && !go ? 'Slipped!' : runners[i].name}
            </span>
            {/* The finish. */}
            <span aria-hidden="true" className="absolute inset-y-0 right-12 w-3" style={{ background: 'repeating-linear-gradient(0deg,#14213D 0 7px,#FFFFFF 7px 14px)' }} />
            <span
              aria-hidden="true"
              className="absolute top-1/2 text-[2.75rem] text-[clamp(2.25rem,6.5vh,3.75rem)] leading-none transition-[left] duration-100 motion-reduce:transition-none"
              style={{ left: `calc((100% - 4.25rem) * ${place / length})`, transform: 'translateY(-50%) scaleX(-1)' }}
            >
              🦌
            </span>
          </li>
        ))}
      </ul>
      {solo ? (
        phase === 'over' ? (
          <p className="mt-2 max-w-lg text-center font-festive text-2xl font-semibold">Well done!{stage === 'go' && ' Now wait for the other teams.'}</p>
        ) : (
          // One button for all hands of the team, as big as the screen allows. It shows the light too: this is where the children look.
          <button
            type="button"
            data-tv-aside=""
            aria-label="Tap to gallop"
            {...quick((at) => gallop(0, at))}
            className="mt-2 flex min-h-[9rem] w-full flex-1 touch-none flex-col items-center justify-center rounded-3xl font-festive text-4xl font-bold shadow-xl active:scale-[0.98] focus:outline-none focus-visible:ring-4 focus-visible:ring-white sm:text-6xl"
            style={{ background: sign.colour, color: sign.ink }}
          >
            <span aria-hidden="true">{sign.picture || '🦌'}</span>
            {phase !== 'racing' ? 'Ready?' : race.go ? 'Tap, tap, tap!' : 'Do not tap!'}
            <span className="mt-2 text-base font-medium">The space bar works too.</span>
          </button>
        )
      ) : phase === 'ready' || phase === 'over' ? (
        <div className={`flex flex-col items-center gap-4 text-center ${phase === 'over' ? resting : ''}`}>
          <p className="max-w-lg text-lg text-white/90">Tap your button as fast as you can on GO. Do not tap on STOP: you slide back on the ice!</p>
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
        <div data-tv-aside="" className="mt-auto grid w-full gap-3" style={{ gridTemplateColumns: `repeat(${players}, minmax(0, 1fr))` }}>
          {race.places.map((_, i) => (
            <button
              key={TEAMS[i].name}
              type="button"
              {...quick((at) => gallop(i, at))}
              className="flex h-40 h-[clamp(7rem,26vh,13rem)] touch-none flex-col items-center justify-center rounded-3xl font-festive text-xl font-bold shadow-xl active:scale-[0.97] focus:outline-none focus-visible:ring-4 focus-visible:ring-white sm:text-4xl"
              style={{ background: TEAMS[i].colour, color: TEAMS[i].ink }}
            >
              {TEAMS[i].name}
              <span className="text-base font-medium">key {KEYS[i]}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
