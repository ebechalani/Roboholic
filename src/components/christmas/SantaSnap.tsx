'use client';

/** Santa Snap (2 players, one screen): do the two cards belong together? First hand on the button gets the point. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { SNAP_GOAL, SNAP_LEVELS, isSnap, nextTurn, snapPictures, type SnapLevel, type SnapTurn } from '@/lib/christmas/snap';
import type { Picture } from '@/lib/christmas/pictures';
import { Button, Choice, Confetti, isKey, quick, useRest } from './kit';
import { sfx } from './sound';
import { ScoreBoard, TEAMS } from './teams';
import { useAward, useStatus } from './tv/onair';

const KEYS = ['A', 'L'] as const;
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
  const last = useRef<SnapTurn | null>(null);
  const buttons = useRef<HTMLDivElement>(null);
  // Two hands can land between two drawings: only the first one counts.
  const taken = useRef(true);

  const deal = useCallback(() => {
    const next = nextTurn(pictures.current, since.current, Math.random, last.current);
    last.current = next;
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
      // A wrong hit is a point for the other one. If it only cost a point, a child
      // that hits all the time would take every turn, and nobody could ever win.
      const winner = right ? player : 1 - player;
      const next = scores.map((s, i) => (i === winner ? s + 1 : s)) as [number, number];
      setScores(next);
      setNote(right ? `${TEAMS[player].name} was first!` : `Oops, ${TEAMS[player].name}! Not a pair: a point for ${TEAMS[winner].name}.`);
      if (next[winner] >= SNAP_GOAL) {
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
      const player = KEYS.findIndex((k) => isKey(e, k));
      if (player >= 0 && !e.repeat) hit(player as 0 | 1);
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [hit]);

  const playing = phase === 'cards' || phase === 'result';
  const top = Math.max(...scores);
  useStatus(phase === 'ready' ? '' : `${scores[0]} to ${scores[1]}`, top, SNAP_GOAL);
  useAward('snap', phase === 'over', Object.keys(SNAP_LEVELS).indexOf(level) + 1, `finished Santa Snap ${top} to ${Math.min(...scores)}`);
  // Both hands are still flying when the last point is made.
  const { resting } = useRest(playing ? 'playing' : phase, 1500);
  // On a phone that is held sideways the buttons would start below the edge.
  useEffect(() => {
    if (playing) buttons.current?.scrollIntoView({ block: 'nearest' });
  }, [playing]);
  // The height is written out: an iPad from before 2021 does not know aspect-ratio.
  const card = 'flex h-[min(50.7vw,calc(var(--screen)*0.4))] w-[min(38vw,calc(var(--screen)*0.3))] items-center justify-center rounded-3xl bg-xmas-cream text-xmas-ink shadow-xl';

  if (!playing) {
    return (
      <div className={`flex flex-1 flex-col items-center justify-center gap-6 text-center ${resting}`}>
        <Confetti burst={parties} />
        {phase === 'over' && (
          <>
            <p className="font-festive text-4xl font-bold sm:text-6xl">{TEAMS[scores[0] >= SNAP_GOAL ? 0 : 1].name} wins!</p>
            <ScoreBoard scores={scores} />
          </>
        )}
        <p className="max-w-md text-xl text-white/90">
          {SNAP_LEVELS[level].rule} A wrong hit is a point for the other one. The first with {SNAP_GOAL} points wins.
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
    <div className="flex flex-1 touch-pan-y flex-col items-center justify-between gap-4">
      <ScoreBoard scores={scores} />
      <div data-tv-view="" className="flex items-center justify-center gap-4 sm:gap-8">
        <div className={card}>
          <span className="text-[min(20vw,calc(var(--screen)*0.15))] leading-none" role="img" aria-label={turn?.left.word}>
            {turn?.left.emoji}
          </span>
        </div>
        <div className={card}>
          {level === 'words' ? (
            <span className="px-1 font-festive text-[min(6vw,2.25rem,calc(var(--screen)*0.065))] font-bold">{turn?.right.word}</span>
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
      <div ref={buttons} className="grid w-full grid-cols-2 gap-4">
        {([0, 1] as const).map((p) => (
          <button
            key={p}
            type="button"
            {...quick(() => hit(p))}
            className="flex h-36 h-[clamp(6rem,22vh,12rem)] touch-none flex-col items-center justify-center rounded-3xl font-festive text-3xl font-bold shadow-xl active:scale-[0.97] focus:outline-none focus-visible:ring-4 focus-visible:ring-white sm:text-4xl"
            style={{ background: TEAMS[p].colour, color: TEAMS[p].ink }}
          >
            {TEAMS[p].name}
            <span className="text-base font-medium">key {KEYS[p]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
