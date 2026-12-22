'use client';

/**
 * Follow the Lights (ages 4–7): which bulb is missing? Nothing to read, and
 * every colour has its own shape. Ten right answers light up the tree. The
 * sizes follow the height of the window: a small child does not scroll.
 */
import { useState } from 'react';
import { ROUNDS, makeRound, type BulbId } from '@/lib/christmas/patterns';
import { Button, COLOURS, Confetti } from './kit';
import { sfx } from './sound';
import { GOALS } from '@/lib/christmas/tv';
import { useStatus, useSteps } from './tv/onair';

const NAMES: Record<BulbId, string> = {
  red: 'red circle',
  gold: 'gold star',
  green: 'green triangle',
  blue: 'blue square',
  purple: 'purple heart',
};

/** The white shape on a bulb. */
function Shape({ id }: { id: BulbId }) {
  switch (id) {
    case 'red':
      return <circle r={11} />;
    case 'gold':
      return <polygon points="0,-14 4,-4.5 14,-4 6,2.5 8.7,12.5 0,7 -8.7,12.5 -6,2.5 -14,-4 -4,-4.5" />;
    case 'green':
      return <polygon points="0,-12 13,10 -13,10" />;
    case 'blue':
      return <rect x={-10} y={-10} width={20} height={20} rx={2} />;
    case 'purple':
      return <path d="M0 12 C-20 -2 -12 -15 0 -6 C12 -15 20 -2 0 12 Z" />;
  }
}

function Bulb({ id, dark = false }: { id: BulbId | null; dark?: boolean }) {
  if (id === null) {
    return (
      <g>
        <rect x={-8} y={-44} width={16} height={14} rx={3} fill="#0A2A1A" />
        <ellipse rx={27} ry={32} fill="#FFFFFF" fillOpacity={0.12} stroke="#FFFFFF" strokeWidth={4} strokeDasharray="9 8" />
        <text y={13} textAnchor="middle" fontSize={38} fontWeight={700} fill="#FFFFFF" fontFamily="var(--font-festive), sans-serif">
          ?
        </text>
      </g>
    );
  }
  return (
    <g>
      <rect x={-8} y={-44} width={16} height={14} rx={3} fill="#0A2A1A" />
      {!dark && <ellipse rx={40} ry={45} fill={COLOURS[id]} opacity={0.25} />}
      <ellipse rx={27} ry={32} fill={COLOURS[id]} />
      <g fill="#FFFFFF">
        <Shape id={id} />
      </g>
    </g>
  );
}

const TREE_LIGHTS = [
  [100, 172, 'red'],
  [62, 160, 'gold'],
  [138, 162, 'blue'],
  [84, 134, 'green'],
  [120, 130, 'red'],
  [74, 108, 'blue'],
  [128, 104, 'gold'],
  [100, 98, 'purple'],
  [88, 70, 'red'],
  [112, 66, 'gold'],
] as const;

/** The tree on the side: one light for every right answer, and the star at the end. */
function ProgressTree({ done }: { done: number }) {
  return (
    <svg viewBox="0 0 200 215" className="mx-auto block h-36 h-[clamp(6rem,20vh,13rem)]" role="img" aria-label={`${done} of ${ROUNDS} lights are on`}>
      <rect x={90} y={186} width={20} height={24} fill="#7A4A1E" />
      <path d="M100 95 L172 192 H28 Z" fill="#14623B" />
      <path d="M100 58 L156 142 H44 Z" fill="#1B7747" />
      <path d="M100 22 L140 98 H60 Z" fill="#238C55" />
      {TREE_LIGHTS.map(([x, y, c], i) => (
        <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
          {i < done && <circle r={12} fill={COLOURS[c]} opacity={0.35} />}
          <circle r={6} fill={i < done ? COLOURS[c] : '#0E4429'} stroke={i < done ? '#FFFFFF' : '#0B3620'} strokeWidth={1.5} />
        </g>
      ))}
      <polygon
        transform="translate(100 18) scale(1.15)"
        points="0,-14 4,-4.5 14,-4 6,2.5 8.7,12.5 0,7 -8.7,12.5 -6,2.5 -14,-4 -4,-4.5"
        fill={done >= ROUNDS ? '#F4B41A' : '#3A4D75'}
      />
    </svg>
  );
}

export default function PatternLights() {
  const [n, setN] = useState(0);
  const [round, setRound] = useState(() => makeRound(0, Math.random));
  const [wrong, setWrong] = useState<readonly BulbId[]>([]);
  const [solved, setSolved] = useState(false);
  const [parties, setParties] = useState(0);
  const finished = n >= ROUNDS;
  useStatus(finished ? 'The whole tree is shining!' : `${n} of ${ROUNDS} lights`, n, ROUNDS);
  useSteps('patterns', n, GOALS.patterns, finished ? 'lit up the whole tree' : `lit up ${n} lights`);

  const choose = (id: BulbId) => {
    if (solved || finished) return;
    if (id !== round.bulbs[round.missing]) {
      setWrong([...wrong, id]);
      sfx.oops();
      return;
    }
    setSolved(true);
    sfx.star();
    // A moment to look at the finished string before the next one comes.
    window.setTimeout(() => {
      const next = n + 1;
      setN(next);
      setSolved(false);
      setWrong([]);
      if (next < ROUNDS) setRound(makeRound(next, Math.random));
      else {
        setParties((p) => p + 1);
        sfx.win();
      }
    }, 1300);
  };

  const again = () => {
    setN(0);
    setWrong([]);
    setSolved(false);
    setRound(makeRound(0, Math.random));
  };

  const width = round.bulbs.length * 84;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 gap-[clamp(0.75rem,2.5vh,1.5rem)]">
      <Confetti burst={parties} />
      <ProgressTree done={n + (solved ? 1 : 0)} />
      {finished ? (
        <div className="flex flex-col items-center gap-4 text-center">
          <p className="font-festive text-3xl font-bold">The whole tree is shining!</p>
          <Button onClick={again}>Play again</Button>
        </div>
      ) : (
        <>
          <svg
            key={`${n}-${wrong.length}`}
            viewBox={`0 0 ${width} 130`}
            className={`max-h-[26vh] w-full max-w-3xl ${wrong.length > 0 && !solved ? 'xmas-wobble' : ''}`}
            role="img"
            aria-label={`Lights: ${round.bulbs.map((b, i) => (i === round.missing && !solved ? 'missing' : NAMES[b])).join(', ')}`}
          >
            <path
              d={`M0 26 ${round.bulbs.map((_, i) => `Q${i * 84 + 42} 44 ${(i + 1) * 84} 26`).join(' ')}`}
              fill="none"
              stroke="#0A2A1A"
              strokeWidth={5}
            />
            {round.bulbs.map((b, i) => (
              <g key={i} transform={`translate(${i * 84 + 42} 78)`}>
                <Bulb id={i === round.missing && !solved ? null : b} />
              </g>
            ))}
          </svg>
          <p className="font-festive text-2xl font-semibold">{solved ? 'Yes! It fits.' : 'Which light is missing?'}</p>
          <div className="flex gap-4 sm:gap-8">
            {round.choices.map((c) => {
              const no = wrong.includes(c);
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => choose(c)}
                  disabled={no || solved}
                  aria-label={NAMES[c]}
                  className="rounded-3xl bg-white/10 p-2 ring-1 ring-inset ring-white/25 transition-opacity hover:bg-white/20 focus:outline-none focus-visible:ring-4 focus-visible:ring-white disabled:hover:bg-white/10"
                  style={{ opacity: no ? 0.25 : 1 }}
                >
                  <svg viewBox="-45 -50 90 100" className="block h-20 w-20 h-[clamp(4.25rem,min(18vh,23vw),8rem)] w-[clamp(4.25rem,min(18vh,23vw),8rem)]" aria-hidden="true">
                    <Bulb id={c} dark={no} />
                  </svg>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
