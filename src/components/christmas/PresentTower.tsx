'use client';

/** Present Tower (all ages): drop each present on the one below. What hangs over falls off. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { TOWER_LEVELS, TOWER_W, VERSUS_TOWER, drop, newTower, slideX, towerHeight, towerPoints, type TowerLevel, type TowerState } from '@/lib/christmas/tower';
import { Button, COLOURS, Choice, Confetti, anyFinger, useRest } from './kit';
import { sfx } from './sound';
import { GOALS, steps } from '@/lib/christmas/tv';
import { useAward, useStatus } from './tv/onair';
import { useScore, useVersus } from './tv/versus';

const H = 40; // height of a present
const VIEW = 520;
const WRAPS = [COLOURS.red, COLOURS.green, COLOURS.blue, COLOURS.purple, '#D9480F', '#0F8A8A'];

function Gift({ n, w }: { n: number; w: number }) {
  const ribbon = Math.min(12, w / 3);
  return (
    <g>
      <rect width={w} height={H} rx={Math.min(5, w / 4)} fill={WRAPS[n % WRAPS.length]} stroke="#FFFFFF" strokeWidth={1.5} />
      <rect width={w} height={9} rx={Math.min(4, w / 4)} fill="#FFFFFF" opacity={0.22} />
      <rect x={(w - ribbon) / 2} width={ribbon} height={H} fill={COLOURS.gold} />
    </g>
  );
}

type Phase = 'ready' | 'playing' | 'over';

/** In a challenge the next tower comes by itself, so long after a fall: time to see what happened, and a miss costs a little. */
const AGAIN = 1500;

export default function PresentTower() {
  /** All teams of the TV play against each other: the highest tower before the time is up wins. Nothing here is luck, so every team has the same game. */
  const versus = useVersus('tower');
  const stage = versus?.phase;
  const [level, setLevel] = useState<TowerLevel>(versus ? VERSUS_TOWER[versus.level] : 'calm');
  const [phase, setPhase] = useState<Phase>('ready');
  const [tower, setTower] = useState<TowerState>(() => newTower(level));
  const [best, setBest] = useState(0);
  const [parties, setParties] = useState(0);
  // A second tap on the present that fell must not start the next game.
  const { calm, resting } = useRest(phase, 900);
  const slider = useRef<SVGGElement>(null);
  const x = useRef(0);
  /** From when on a press counts. A present that has only just come is still at the wall, and a flat hand is several presses at once. */
  const from = useRef(0);

  const start = useCallback(() => {
    setTower(newTower(level));
    setPhase('playing');
    sfx.bell();
  }, [level]);

  // In a challenge no button starts a tower: GO does, and after a fall the next one comes by itself.
  useEffect(() => {
    // The time is up: the tower stays as it stands, and counts.
    if (stage === 'over' && phase === 'playing') setPhase('over');
    if (stage !== 'go' || phase === 'playing') return;
    const timer = window.setTimeout(start, phase === 'ready' ? 0 : AGAIN);
    return () => window.clearTimeout(timer);
  }, [stage, phase, start]);

  // The present slides: moved directly, without drawing the whole page again.
  useEffect(() => {
    if (phase !== 'playing') return;
    const y = -(tower.boxes.length + 1) * H - 14;
    let t = 0;
    let before = performance.now();
    let handle = 0;
    from.current = before + (tower.boxes.length === 1 ? 400 : 250);
    const next = (now: number) => {
      t += Math.min(0.05, Math.max(0, now - before) / 1000);
      before = now;
      x.current = slideX(level, tower, t);
      slider.current?.setAttribute('transform', `translate(${x.current.toFixed(1)} ${y})`);
      handle = requestAnimationFrame(next);
    };
    next(before);
    return () => cancelAnimationFrame(handle);
  }, [phase, tower, level]);

  const letGo = useCallback(() => {
    if (phase !== 'playing' || stage === 'over' || performance.now() < from.current) return;
    const next = drop(level, tower, x.current);
    setTower(next);
    if (next.over) {
      const height = towerHeight(next);
      if (height > best) {
        setBest(height);
        if (height >= 5) setParties((p) => p + 1);
      }
      setPhase('over');
      sfx.oops();
    } else if (next.streak > 0) sfx.star();
    else sfx.tap();
  }, [phase, stage, tower, level, best]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat || e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      if (phase === 'playing') letGo();
      else if (!stage && (phase === 'ready' || calm)) start();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [phase, stage, calm, letGo, start]);

  const height = towerHeight(tower);
  const top = tower.boxes[tower.boxes.length - 1];
  const points = towerPoints(best, tower);
  useScore(versus, points);
  useStatus(phase === 'ready' ? '' : `${height} ${height === 1 ? 'present' : 'presents'}${best > height ? `, best ${best}` : ''}`);
  useAward('tower', phase === 'over' && height > 0, steps(height, level === 'calm' ? GOALS.towerCalm : GOALS.towerQuick), `stacked ${height} ${height === 1 ? 'present' : 'presents'}`);
  // The camera climbs with the tower.
  const climb = Math.max(0, (tower.boxes.length + 2) * H - (VIEW - 90));

  return (
    <div className="flex flex-1 flex-col items-center gap-4">
      <Confetti burst={parties} />
      <div className="flex w-full max-w-md items-center justify-between px-2 font-festive text-2xl font-bold">
        <span>
          Presents <span className="tabular-nums text-xmas-gold">{height}</span>
        </span>
        <span>
          {versus ? 'Points' : 'Best'} <span className="tabular-nums text-xmas-gold">{versus ? points : best}</span>
        </span>
      </div>
      {/* A phone held sideways is very low: there the tower gets all the room. */}
      <div data-tv-view="" className="relative w-full [--rest:14rem] [@media(max-height:30rem)]:[--rest:8.5rem]" style={{ maxWidth: `min(28rem, calc((var(--screen) - var(--rest)) * ${(TOWER_W / VIEW).toFixed(3)}))` }}>
        <svg
          viewBox={`0 0 ${TOWER_W} ${VIEW}`}
          role="img"
          aria-label={`A tower of ${height} presents`}
          onPointerDown={letGo}
          className="block w-full cursor-pointer touch-none overflow-hidden rounded-3xl bg-gradient-to-b from-[#0B1B3A] to-[#3A66A8]"
        >
          <g transform={`translate(0 ${VIEW - 34})`}>
            <g className="transition-transform duration-300 motion-reduce:transition-none" style={{ transform: `translateY(${climb}px)` }}>
              <rect y={0} x={-10} width={TOWER_W + 20} height={600} fill="#F4F8FF" />
              {tower.boxes.map((b, i) => (
                <g key={i} transform={`translate(${b.x} ${-(i + 1) * H})`}>
                  <Gift n={i} w={b.w} />
                </g>
              ))}
              {tower.cut && (
                <g key={`cut-${tower.boxes.length}-${phase}`} transform={`translate(${tower.cut.x} ${-(tower.boxes.length + (tower.over ? 1 : 0)) * H})`}>
                  <g className="xmas-drop">
                    <Gift n={tower.boxes.length - (tower.over ? 0 : 1)} w={tower.cut.w} />
                  </g>
                </g>
              )}
              {phase === 'playing' && (
                <g ref={slider}>
                  <Gift n={tower.boxes.length} w={top.w} />
                </g>
              )}
              {tower.streak > 0 && phase === 'playing' && (
                <text x={TOWER_W / 2} y={-(tower.boxes.length + 1) * H - 30} textAnchor="middle" fill="#FFE08A" fontSize={26} className="font-festive font-bold">
                  {tower.streak > 1 ? `Perfect × ${tower.streak}` : 'Perfect!'}
                </text>
              )}
            </g>
          </g>
        </svg>
        {phase !== 'playing' && (
          <div className={`absolute inset-0 flex flex-col items-center justify-center gap-4 rounded-3xl bg-xmas-night/75 p-5 text-center [@media(max-height:30rem)]:p-2 ${phase === 'over' ? resting : ''}`}>
            {phase === 'over' ? (
              <p className="font-festive text-4xl font-bold [@media(max-height:30rem)]:text-xl">
                You stacked {height} {height === 1 ? 'present' : 'presents'}!
              </p>
            ) : (
              <p className="text-lg text-white [@media(max-height:30rem)]:hidden">Tap to drop the present. Three perfect drops in a row make your tower wider again.</p>
            )}
            {!versus ? (
              <Button size="big" className="[@media(max-height:30rem)]:px-3 [@media(max-height:30rem)]:text-base" {...anyFinger(start)}>
                {phase === 'over' ? 'Next player' : 'Start'}
              </Button>
            ) : (
              phase === 'over' && stage === 'go' && <p className="text-xl text-white [@media(max-height:30rem)]:text-base">Only your highest tower counts. The next one is coming!</p>
            )}
          </div>
        )}
      </div>
      {!versus && (
        <div className={phase === 'playing' ? '[@media(max-height:30rem)]:hidden' : ''}>
          <Choice
            label="How fast"
            value={level}
            disabled={phase === 'playing'}
            options={(Object.keys(TOWER_LEVELS) as TowerLevel[]).map((l) => ({ value: l, label: TOWER_LEVELS[l].label, note: TOWER_LEVELS[l].ages }))}
            onChange={(l) => {
              setLevel(l);
              setTower(newTower(l));
              setBest(0);
              setPhase('ready');
            }}
          />
        </div>
      )}
    </div>
  );
}
