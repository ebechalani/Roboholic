'use client';

/** Party Wheel (everybody): spin it, then the whole group does what it says. */
import { useEffect, useRef, useState } from 'react';
import { Timer } from 'lucide-react';
import { randomInt } from '@/lib/christmas/rng';
import { Button, COLOURS, Confetti, useCountdown } from './kit';
import { sfx } from './sound';
import { useStatus } from './tv/onair';

const TASKS: readonly { emoji: string; text: string; seconds?: number }[] = [
  { emoji: '🐧', text: 'Walk like a penguin to the wall and back.' },
  { emoji: '⛄', text: 'Freeze like a snowman. Who moves first?', seconds: 15 },
  { emoji: '🦌', text: 'Gallop on the spot like a reindeer.', seconds: 15 },
  { emoji: '🛷', text: 'Make a sleigh train: hands on the shoulders in front of you, once round the room.' },
  { emoji: '🤖', text: 'Dance like a robot.', seconds: 20 },
  { emoji: '🔔', text: 'Be a giant bell: half of you say DING, the other half say DONG. Ten times!' },
  { emoji: '❄️', text: 'Shake off the snow: hands, arms, shoulders, legs, everything.', seconds: 15 },
  { emoji: '🎅', text: 'Laugh like Santa: ho, ho, ho! Who has the deepest voice?' },
  { emoji: '🎁', text: 'Pass a present round the circle, but only with your elbows.' },
  { emoji: '🎄', text: 'Be a tree: arms up, stand on one leg. Do not fall over!', seconds: 20 },
  { emoji: '🧝', text: 'Elf march: lift your knees high, twenty steps.' },
  { emoji: '⭐', text: 'Say something nice to the person next to you.' },
];

const SLICE = 360 / TASKS.length;
const SPIN_MS = 4200;
const SLICE_COLOURS = [COLOURS.red, '#1E7A4B', COLOURS.gold, '#2467C2'];

/** A slice of the wheel; slice 0 starts at the top and goes clockwise. */
function slicePath(i: number): string {
  const point = (deg: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${(195 * Math.cos(a)).toFixed(2)} ${(195 * Math.sin(a)).toFixed(2)}`;
  };
  return `M0 0 L${point(i * SLICE)} A195 195 0 0 1 ${point((i + 1) * SLICE)} Z`;
}

export default function PartyWheel() {
  const [angle, setAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [task, setTask] = useState<number | null>(null);
  const [parties, setParties] = useState(0);
  const timers = useRef<number[]>([]);
  const countdown = useCountdown(() => {
    sfx.win();
    setParties((p) => p + 1);
  });

  useEffect(() => {
    const list = timers.current;
    return () => list.forEach((t) => window.clearTimeout(t));
  }, []);

  const spin = () => {
    if (spinning) return;
    countdown.stop();
    // Never the same task twice in a row.
    let i = randomInt(Math.random, TASKS.length);
    if (i === task) i = (i + 1 + randomInt(Math.random, TASKS.length - 1)) % TASKS.length;
    const quick = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Turn until the middle of slice i (give or take a little) is under the pointer.
    const goal = 360 - (i + 0.5) * SLICE + (Math.random() - 0.5) * SLICE * 0.7;
    const turns = quick ? 0 : 5;
    setAngle(angle + turns * 360 + ((((goal - angle) % 360) + 360) % 360));
    setTask(null);
    setSpinning(true);
    const wait = quick ? 50 : SPIN_MS;
    // The pointer ticks slower and slower.
    if (!quick) for (let k = 0; k < 22; k++) timers.current.push(window.setTimeout(sfx.tick, SPIN_MS * 0.92 * (k / 22) ** 2));
    timers.current.push(
      window.setTimeout(() => {
        setSpinning(false);
        setTask(i);
        sfx.star();
      }, wait),
    );
  };

  const now = task === null ? null : TASKS[task];
  useStatus(spinning ? 'Round and round…' : now ? 'Everybody moves!' : 'Who wants to spin?');
  return (
    // Side by side also on a phone that is held sideways, so that everybody sees it turn.
    <div className="flex flex-1 flex-col items-center justify-center gap-6 lg:flex-row lg:gap-12 [@media(max-height:30rem)]:flex-row">
      <Confetti burst={parties} />
      <div className="relative w-full max-w-[min(100%,58vh)]">
        <svg viewBox="-210 -225 420 435" className="block w-full" role="img" aria-label="A wheel with twelve Christmas tasks">
          <circle r={206} fill={COLOURS.gold} />
          <g style={{ transform: `rotate(${angle}deg)`, transition: `transform ${SPIN_MS}ms cubic-bezier(0.12, 0.75, 0.12, 1)` }} className="motion-reduce:!transition-none">
            {TASKS.map((t, i) => (
              <g key={t.emoji}>
                <path d={slicePath(i)} fill={SLICE_COLOURS[i % SLICE_COLOURS.length]} stroke="#FFF8EC" strokeWidth={3} />
                <text transform={`rotate(${(i + 0.5) * SLICE}) translate(0 -140)`} textAnchor="middle" dominantBaseline="central" fontSize={46} aria-hidden="true">
                  {t.emoji}
                </text>
              </g>
            ))}
          </g>
          <circle r={30} fill="#FFF8EC" stroke={COLOURS.gold} strokeWidth={6} />
          <path d="M0 -178 L-17 -216 H17 Z" fill="#FFF8EC" stroke="#14213D" strokeWidth={3} strokeLinejoin="round" />
        </svg>
      </div>
      <div className="flex w-full max-w-md flex-col items-center gap-5 text-center">
        <div aria-live="polite" className="flex min-h-[13rem] w-full flex-col items-center justify-center gap-3 rounded-3xl bg-white/10 p-6">
          {now ? (
            <>
              <span className="text-7xl leading-none" aria-hidden="true">
                {now.emoji}
              </span>
              <p className="font-festive text-2xl font-semibold leading-snug sm:text-3xl">{now.text}</p>
              {now.seconds !== undefined &&
                (countdown.running ? (
                  <p className="font-festive text-6xl font-bold tabular-nums text-xmas-gold">{countdown.left}</p>
                ) : (
                  <Button look="plain" onClick={() => countdown.start(now.seconds!)}>
                    <Timer size={20} aria-hidden="true" /> {now.seconds} seconds
                  </Button>
                ))}
            </>
          ) : (
            <p className="font-festive text-2xl font-semibold text-white/90">{spinning ? 'Round and round…' : 'Who wants to spin?'}</p>
          )}
        </div>
        <Button size="big" className="w-full max-w-xs" onClick={spin} disabled={spinning}>
          Spin!
        </Button>
      </div>
    </div>
  );
}
