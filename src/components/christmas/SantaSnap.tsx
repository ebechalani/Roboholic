'use client';

/** Santa Snap (2 players, one screen): do the two cards belong together? First hand on the button gets the point. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { SNAP_GOAL, SNAP_LEVELS, isSnap, nextTurn, snapPictures, type SnapLevel, type SnapTurn } from '@/lib/christmas/snap';
import type { Picture } from '@/lib/christmas/pictures';
import { Button, Choice, Confetti } from './kit';
import { sfx } from './sound';
import { ScoreBoard, TEAMS } from './teams';

const KEYS = ['a', 'l'] as const;
/** Milliseconds the result stays on the screen. */
const PAUSE = 1300;

type Phase = 'ready' | 'cards' | 'result' | 'over';

export default function SantaSnap() {
  const [level, setLevel] = useState<SnapLevel>('slow');
  const [phase, setPhase] = useState<Phase>('ready');
  const [turn, setTurn] = useState<SnapTurn | null>(null);
  const [scores, setScores] = useState<[number, number]>([0, 0]);
  const [note, setNote] = useState('');
  const [parties, setParties] = useState(0);
  const pictures = useRef<Picture[]>([]);
  const since = useRef(0);
  // Two hands can land between two drawings: only the first one counts.
  const taken = useRef(true);

  const deal = useCallback(() => {
    const next = nextTurn(pictures.current, since.current, Math.random);
    since.current = isSnap(next) ? 0 : since.current + 1;
    taken.current = false;
    setTurn(next);
    setNote('');
    setPhase('cards');
  }, []);

  const start = () => {
    pictures.current = snapPictures(Math.random);
    since.current = 0;
    setScores([0, 0]);
    sfx.bell();
    deal();
  };

  // Cards that nobody hits make place for the next ones.
  useEffect(() => {
    if (phase === 'cards') {
      const timer = window.setTimeout(() => {
        taken.current = true;
        if (turn && isSnap(turn)) {
          setNote('Too slow! They belonged together.');
          setPhase('result');
        } else deal();
      }, SNAP_LEVELS[level].seconds * 1000);
      return () => window.clearTimeout(timer);
    }
    if (phase === 'result') {
      const timer = window.setTimeout(deal, PAUSE);
      return () => window.clearTimeout(timer);
    }
  }, [phase, turn, level, deal]);

  const hit = useCallback(
    (player: 0 | 1) => {
      if (phase !== 'cards' || !turn || taken.current) return;
      taken.current = true;
      const right = isSnap(turn);
      const next = scores.map((s, i) => (i === player ? Math.max(0, s + (right ? 1 : -1)) : s)) as [number, number];
      setScores(next);
      setNote(right ? `${TEAMS[player].name} was first!` : `Oops, ${TEAMS[player].name}! Not a pair: one point less.`);
      if (next[player] >= SNAP_GOAL) {
        sfx.win();
        setParties((p) => p + 1);
        setPhase('over');
        return;
      }
      if (right) sfx.good();
      else sfx.oops();
      setPhase('result');
    },
    [phase, turn, scores],
  );

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const player = KEYS.indexOf(e.key.toLowerCase() as (typeof KEYS)[number]);
      if (player >= 0 && !e.repeat) hit(player as 0 | 1);
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [hit]);

  const playing = phase === 'cards' || phase === 'result';
  const card = 'flex aspect-[3/4] w-[min(38vw,calc(var(--screen)*0.3))] items-center justify-center rounded-3xl bg-xmas-cream text-xmas-ink shadow-xl';

  if (!playing) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
        <Confetti burst={parties} />
        {phase === 'over' && (
          <>
            <p className="font-festive text-4xl font-bold sm:text-6xl">{TEAMS[scores[0] >= SNAP_GOAL ? 0 : 1].name} wins!</p>
            <ScoreBoard scores={scores} />
          </>
        )}
        <p className="max-w-md text-xl text-white/90">
          {SNAP_LEVELS[level].rule} A wrong hit costs a point. The first with {SNAP_GOAL} points wins.
        </p>
        <Choice
          label="Level"
          value={level}
          options={(Object.keys(SNAP_LEVELS) as SnapLevel[]).map((l) => ({ value: l, label: SNAP_LEVELS[l].label, note: SNAP_LEVELS[l].ages }))}
          onChange={setLevel}
        />
        <Button size="big" onClick={start}>
          {phase === 'over' ? 'Play again' : 'Start'}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-between gap-4">
      <ScoreBoard scores={scores} />
      <div className="flex items-center justify-center gap-4 sm:gap-8">
        <div className={card}>
          <span className="text-[min(20vw,calc(var(--screen)*0.15))] leading-none" role="img" aria-label={turn?.left.word}>
            {turn?.left.emoji}
          </span>
        </div>
        <div className={card}>
          {level === 'words' ? (
            <span className="px-1 font-festive text-[min(6vw,2.25rem)] font-bold">{turn?.right.word}</span>
          ) : (
            <span className="text-[min(20vw,calc(var(--screen)*0.15))] leading-none" role="img" aria-label={turn?.right.word}>
              {turn?.right.emoji}
            </span>
          )}
        </div>
      </div>
      <p aria-live="polite" className="min-h-[2rem] text-center font-festive text-xl font-semibold text-xmas-gold">
        {note}
      </p>
      <div className="grid w-full grid-cols-2 gap-4">
        {([0, 1] as const).map((p) => (
          <button
            key={p}
            type="button"
            onPointerDown={() => hit(p)}
            onClick={(e) => {
              if (e.detail === 0) hit(p); // from the keyboard
            }}
            className="flex h-[clamp(6rem,22vh,12rem)] touch-none flex-col items-center justify-center rounded-3xl font-festive text-3xl font-bold shadow-xl active:brightness-75 focus:outline-none focus-visible:ring-4 focus-visible:ring-white sm:text-4xl"
            style={{ background: TEAMS[p].colour, color: TEAMS[p].ink }}
          >
            {TEAMS[p].name}
            <span className="text-base font-medium">key {KEYS[p].toUpperCase()}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
