'use client';

/** Elf Memory (ages 4–9): turn two cards; a pair stays with the team that found it. */
import { useEffect, useRef, useState } from 'react';
import { makeMemoryDeck, makeVersusDeck, memoryPoints, type MemoryCard } from '@/lib/christmas/pictures';
import { seededRng } from '@/lib/christmas/rng';
import { Button, Choice, Confetti } from './kit';
import { sfx } from './sound';
import { ScoreBoard, TEAMS, winnerText } from './teams';
import { useAward, useStatus } from './tv/onair';
import { useScore, useVersus } from './tv/versus';

const SIZES = [
  { value: 6, label: '6 pairs', note: 'Easy' },
  { value: 8, label: '8 pairs', note: 'Medium' },
  { value: 10, label: '10 pairs', note: 'Hard' },
] as const;

export default function ElfMemory() {
  /** All groups of the TV play against each other: the same deck for everybody, and this tablet is one team. */
  const versus = useVersus('memory');
  const [pairs, setPairs] = useState<number>(6);
  const [teams, setTeams] = useState(versus ? 1 : 2);
  // In a challenge the cards lie there from the beginning: no button starts it, GO does.
  const [deck, setDeck] = useState<MemoryCard[] | null>(() => (versus ? makeVersusDeck(versus.level, seededRng(versus.seed)) : null));
  const [open, setOpen] = useState<string[]>([]);
  /** Which team has each found picture. */
  const [found, setFound] = useState<Record<string, number>>({});
  const [turn, setTurn] = useState(0);
  const [tries, setTries] = useState(0);
  const [parties, setParties] = useState(0);
  const timer = useRef<number | null>(null);
  /** In a challenge: the points of this team, and whether it has found everything before the time is up. */
  const [result, setResult] = useState({ points: 0, through: false });
  const all = deck ? deck.length / 2 : 0;
  const got = Object.keys(found).length;
  useStatus(deck ? `${got} of ${all} pairs` : '', got, all);
  useAward('memory', deck !== null && got === all, SIZES.findIndex((s) => s.value === all) + 1, `found all ${all} pairs`);
  useScore(versus, result.points, result.through);
  const stage = versus?.phase;

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  // GO in a challenge sounds like Start.
  useEffect(() => {
    if (stage === 'go') sfx.bell();
  }, [stage]);

  const start = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    setDeck(makeMemoryDeck(pairs, Math.random));
    setOpen([]);
    setFound({});
    setTurn(0);
    setTries(0);
    sfx.bell();
  };

  if (!deck) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-7 text-center">
        <p className="max-w-md text-lg text-white/90">Turn two cards. If the pictures match, you keep them and play again. If not, it is the next team’s turn.</p>
        <Choice label="How many pairs" value={pairs} options={SIZES} onChange={setPairs} />
        <Choice label="How many teams" value={teams} options={[1, 2, 3, 4].map((n) => ({ value: n, label: n === 1 ? '1 player' : `${n} teams` }))} onChange={setTeams} />
        <Button size="big" onClick={start}>
          Start
        </Button>
      </div>
    );
  }

  const scores = Array.from({ length: teams }, (_, t) => Object.values(found).filter((owner) => owner === t).length);
  const finished = Object.keys(found).length === deck.length / 2;

  const turnCard = (card: MemoryCard) => {
    // In a challenge the cards turn from GO until the time is up, and the clock decides, not the cover over the game.
    if (versus && (stage !== 'go' || Date.now() >= versus.ends)) return;
    if (open.length === 2 || open.includes(card.key) || card.picture.id in found) return;
    sfx.tap();
    const next = [...open, card.key];
    setOpen(next);
    if (next.length < 2) return;
    setTries((n) => n + 1);
    const first = deck.find((c) => c.key === next[0])!;
    if (first.picture.id === card.picture.id) {
      // In a challenge the pair counts now: the time may be up before the cards have turned.
      if (versus) setResult({ points: memoryPoints(got + 1, all, versus.ends - Date.now()), through: got + 1 === all });
      timer.current = window.setTimeout(() => {
        const now = { ...found, [card.picture.id]: turn };
        setFound(now);
        setOpen([]);
        if (Object.keys(now).length === deck.length / 2) {
          setParties((p) => p + 1);
          sfx.win();
        } else sfx.star();
      }, 450);
    } else {
      // Long enough for a small child to look at both pictures.
      timer.current = window.setTimeout(() => {
        setOpen([]);
        setTurn((t) => (t + 1) % teams);
      }, 1500);
    }
  };

  return (
    <div className="flex flex-1 flex-col items-center gap-5">
      <Confetti burst={parties} />
      {teams > 1 ? (
        <ScoreBoard scores={scores} turn={finished ? null : turn} />
      ) : (
        <p className="font-festive text-lg font-semibold" aria-live="polite">
          {Object.keys(found).length} of {deck.length / 2} pairs, {versus ? `${result.points} points` : `${tries} ${tries === 1 ? 'try' : 'tries'}`}
        </p>
      )}
      {/* As wide as the window is high, so the last row is not below the edge. On a low phone the cards stay large enough for a finger. */}
      <div
        className={`grid w-full gap-2 sm:gap-3 ${deck.length === 20 ? 'max-w-3xl grid-cols-4 sm:grid-cols-5' : 'max-w-2xl grid-cols-4'}`}
        style={{ maxWidth: `min(48rem, max(20rem, calc((var(--screen) - 14.75rem) * ${deck.length === 20 ? 1.25 : 16 / deck.length})))` }}
      >
        {deck.map((card, i) => {
          const owner = found[card.picture.id];
          const up = owner !== undefined || open.includes(card.key);
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => turnCard(card)}
              aria-label={up ? card.picture.word : `Card ${i + 1}, face down`}
              className="relative aspect-square rounded-2xl [perspective:700px] focus:outline-none focus-visible:ring-4 focus-visible:ring-white"
            >
              <span className={`absolute inset-0 rounded-2xl transition-transform duration-300 [transform-style:preserve-3d] motion-reduce:transition-none ${up ? '[transform:rotateY(180deg)]' : ''}`}>
                <span className="absolute inset-0 flex items-center justify-center rounded-2xl bg-xmas-berry shadow-md [-webkit-backface-visibility:hidden] [backface-visibility:hidden]">
                  <svg viewBox="-30 -30 60 60" className="h-2/3 w-2/3" aria-hidden="true">
                    <g stroke="#FFFFFF" strokeOpacity={0.75} strokeWidth={4} strokeLinecap="round" fill="none">
                      {[0, 60, 120].map((a) => (
                        <path key={a} d="M0 -21 V21 M-6 -16 L0 -10 L6 -16 M-6 16 L0 10 L6 16" transform={`rotate(${a})`} />
                      ))}
                    </g>
                  </svg>
                </span>
                <span
                  className="absolute inset-0 flex items-center justify-center rounded-2xl bg-xmas-cream shadow-md [-webkit-backface-visibility:hidden] [backface-visibility:hidden] [transform:rotateY(180deg)]"
                  style={owner !== undefined && teams > 1 ? { boxShadow: `inset 0 0 0 6px ${TEAMS[owner].colour}` } : undefined}
                >
                  <span className={`text-[2.5rem] text-[clamp(1.9rem,min(9vw,9vh),4.5rem)] leading-none ${owner !== undefined ? 'opacity-60' : ''}`} aria-hidden="true">
                    {card.picture.emoji}
                  </span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {versus ? (
        // No other game and no way out in a challenge: who has all pairs waits for the end.
        finished && <p className="text-center font-festive text-3xl font-bold">All found! Wait for the others.</p>
      ) : finished ? (
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3 text-center">
          <p className="font-festive text-3xl font-bold">{teams > 1 ? winnerText(scores) : `All found, in ${tries} tries!`}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={start}>Play again</Button>
            <Button look="plain" onClick={() => setDeck(null)}>
              Change the game
            </Button>
          </div>
        </div>
      ) : (
        <Button data-tv-aside="" look="plain" onClick={() => setDeck(null)}>
          Stop this game
        </Button>
      )}
    </div>
  );
}
