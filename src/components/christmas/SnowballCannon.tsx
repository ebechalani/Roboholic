'use client';

/**
 * Snowball Cannon (ages 8 and up): choose the angle and the power, knock out
 * the coal. The path of the last shot stays, so the next one can be better.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Minus, Plus, RotateCcw, Wind } from 'lucide-react';
import { BALL, CANNON_FIELD, CANNON_LEVELS, COAL, MISS_REST, MUZZLE, STEP, shoot, versusLevels, versusPoints, type Spot } from '@/lib/christmas/cannon';
import { seededRng } from '@/lib/christmas/rng';
import { Button, Confetti, anyFinger, quick } from './kit';
import { sfx } from './sound';
import { useAward, useStatus } from './tv/onair';
import { useScore, useVersus } from './tv/versus';

const { w: W, h: H, ground: GROUND } = CANNON_FIELD;
/** A weaker shot would fall out of the side of the barrel. */
const WEAKEST = 35;
/** In a challenge the next level comes by itself after so many milliseconds: time to see that all is gone. */
const NEXT_AFTER = 1500;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
const line = (path: readonly Spot[]) => path.filter((_, i) => i % 5 === 0 || i === path.length - 1).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

function Dial({ label, unit, value, min, max, onChange }: { label: string; unit: string; value: number; min: number; max: number; onChange(v: number): void }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <Button look="plain" size="icon" aria-label={`${label}: less`} {...quick(() => onChange(clamp(value - 1, min, max)))}>
        <Minus size={20} aria-hidden="true" />
      </Button>
      <label className="min-w-0 flex-1 text-center font-festive text-lg font-semibold">
        {label} <span className="tabular-nums text-xmas-gold">{value}{unit}</span>
        <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="block h-11 w-full accent-xmas-gold" />
      </label>
      <Button look="plain" size="icon" aria-label={`${label}: more`} {...quick(() => onChange(clamp(value + 1, min, max)))}>
        <Plus size={20} aria-hidden="true" />
      </Button>
    </div>
  );
}

type Phase = 'aim' | 'flying' | 'won' | 'lost';

export default function SnowballCannon() {
  /** All teams of the TV play against each other: the same levels with the same wind, from GO until the time is up. */
  const versus = useVersus('cannon');
  // The page starts the game anew for a challenge and after it: what is played is decided once.
  const [plan] = useState(() => (versus ? versusLevels(versus.level, seededRng(versus.seed)) : null));
  /** In a challenge: the levels that are behind us, all the coal that was hit, and whether the cannon is loaded. */
  const [step, setStep] = useState(0);
  const [hits, setHits] = useState(0);
  const [ready, setReady] = useState(true);
  const [n, setN] = useState(plan ? plan[0].n : 0);
  const [angle, setAngle] = useState(40);
  const [power, setPower] = useState(60);
  const [gone, setGone] = useState<readonly number[]>([]);
  const [shots, setShots] = useState(0);
  const [trail, setTrail] = useState<readonly Spot[]>([]);
  const [flight, setFlight] = useState<ReturnType<typeof shoot> | null>(null);
  const [phase, setPhase] = useState<Phase>('aim');
  const [parties, setParties] = useState(0);
  const svg = useRef<SVGSVGElement>(null);
  const ball = useRef<SVGCircleElement>(null);
  const aiming = useRef(false);
  const level = plan ? plan[step % plan.length] : CANNON_LEVELS[n];
  const last = n === CANNON_LEVELS.length - 1;
  /** Before GO and when the time is up nothing flies and nothing counts. */
  const frozen = plan !== null && versus?.phase !== 'go';
  const points = versusPoints(hits, step + (phase === 'won' ? 1 : 0));
  useScore(plan && versus, points);
  useStatus(`Level ${n + 1}: ${gone.length} of ${level.coal.length} coal hit`, gone.length, level.coal.length);
  useAward('cannon', phase === 'won', `${n + 1}`, `cleared level ${n + 1} with ${shots} ${shots === 1 ? 'snowball' : 'snowballs'}`);

  const open = useCallback((next: number) => {
    setN(next);
    setGone([]);
    setShots(0);
    setTrail([]);
    setFlight(null);
    setPhase('aim');
  }, []);

  const shootNow = useCallback(() => {
    if (phase !== 'aim' || frozen || !ready) return;
    setFlight(shoot(level, angle, power, gone));
    setTrail([]);
    setShots((s) => s + 1);
    setPhase('flying');
    sfx.tap();
  }, [phase, level, angle, power, gone, frozen, ready]);

  // The ball follows the path that was calculated.
  useEffect(() => {
    if (phase !== 'flying' || !flight || frozen) return;
    let t = 0;
    let before = performance.now();
    let handle = 0;
    const next = (now: number) => {
      t += Math.min(0.05, Math.max(0, now - before) / 1000);
      before = now;
      const i = Math.min(flight.path.length - 1, Math.floor(t / STEP));
      ball.current?.setAttribute('cx', flight.path[i].x.toFixed(1));
      ball.current?.setAttribute('cy', flight.path[i].y.toFixed(1));
      if (i < flight.path.length - 1) {
        handle = requestAnimationFrame(next);
        return;
      }
      setTrail(flight.path);
      const left = flight.hit === null ? gone : [...gone, flight.hit];
      setGone(left);
      if (flight.hit !== null) setHits((h) => h + 1);
      // In a challenge the snowballs are free, so a miss costs a moment: firing blindly must not be the quickest way.
      else if (plan) setReady(false);
      if (left.length === level.coal.length) {
        setPhase('won');
        setParties((p) => p + 1);
        sfx.win();
      } else {
        setPhase(!plan && shots >= level.shots ? 'lost' : 'aim');
        if (flight.hit === null) sfx.oops();
        else sfx.star();
      }
    };
    handle = requestAnimationFrame(next);
    return () => cancelAnimationFrame(handle);
  }, [phase, flight, gone, level, shots, frozen, plan]);

  // Aiming goes on meanwhile: only the button waits.
  useEffect(() => {
    if (ready) return;
    const timer = window.setTimeout(() => setReady(true), MISS_REST * 1000);
    return () => window.clearTimeout(timer);
  }, [ready]);

  // In a challenge nobody presses "Next level": it comes by itself, after the same wait for every team.
  useEffect(() => {
    if (!plan || phase !== 'won' || frozen) return;
    const timer = window.setTimeout(() => {
      setStep(step + 1);
      open(plan[(step + 1) % plan.length].n);
    }, NEXT_AFTER);
    return () => window.clearTimeout(timer);
  }, [plan, phase, frozen, step, open]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      // A slider and a button that are chosen use these keys themselves.
      if (frozen || e.target instanceof HTMLInputElement || (e.key === ' ' && e.target instanceof HTMLButtonElement)) return;
      if (e.key === 'ArrowUp') setAngle((a) => clamp(a + 1, 5, 85));
      else if (e.key === 'ArrowDown') setAngle((a) => clamp(a - 1, 5, 85));
      else if (e.key === 'ArrowRight') setPower((p) => clamp(p + 1, WEAKEST, 100));
      else if (e.key === 'ArrowLeft') setPower((p) => clamp(p - 1, WEAKEST, 100));
      else if (e.key === ' ') {
        if (!e.repeat) shootNow();
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [shootNow, frozen]);

  /** Point at the sky to aim the barrel; the power has its own slider. */
  const aim = (e: ReactPointerEvent) => {
    const box = svg.current!.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    const y = ((e.clientY - box.top) / box.height) * H;
    setAngle(clamp((Math.atan2(MUZZLE.y - y, x - MUZZLE.x) * 180) / Math.PI, 5, 85));
  };

  return (
    <div className="flex flex-1 flex-col items-center gap-3">
      <Confetti burst={parties} />
      <div className="flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-2 px-1 font-festive text-lg font-semibold sm:text-xl">
        {/* In a challenge nobody chooses a level or starts one again: coal that comes back would be points for nothing. */}
        {plan ? (
          <span>
            Level <span className="tabular-nums text-xmas-gold">{n + 1}</span>
          </span>
        ) : (
          <div role="group" aria-label="Level" className="flex gap-1.5">
            {CANNON_LEVELS.map((l, i) => (
              <Button key={l.title} look={i === n ? 'gold' : 'plain'} size="icon" className="min-w-[44px]" aria-label={`Level ${i + 1}: ${l.title}`} aria-pressed={i === n} disabled={phase === 'flying'} onClick={() => open(i)}>
                {i + 1}
              </Button>
            ))}
          </div>
        )}
        {level.wind !== 0 && (
          <span className="inline-flex items-center gap-2 text-[#A9D6FF]">
            {/* In a challenge the wind is new in every level, so it also says how strong it is. */}
            <Wind size={22} aria-hidden="true" className={level.wind < 0 ? '-scale-x-100' : ''} /> {plan && Math.abs(level.wind) >= 60 ? 'Strong wind' : plan && Math.abs(level.wind) <= 30 ? 'Light wind' : 'Wind'}{' '}
            {level.wind < 0 ? 'to the left' : 'to the right'}
          </span>
        )}
        {plan ? (
          <span>
            Points <span className="tabular-nums text-xmas-gold">{points}</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-3">
            Snowballs <span className="tabular-nums text-xmas-gold">{level.shots - shots}</span>
            <Button look="plain" size="icon" aria-label="Start this level again" onClick={() => open(n)} disabled={shots === 0 || phase === 'flying'}>
              <RotateCcw size={20} aria-hidden="true" />
            </Button>
          </span>
        )}
      </div>
      <div data-tv-view="" className="relative w-full" style={{ maxWidth: `min(100%, calc((var(--screen) - 18.5rem) * ${(W / H).toFixed(3)}))`, minWidth: 'min(100%, 20rem)' }}>
        <svg
          ref={svg}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label="A cannon on the left, coal to hit on the right"
          className="block w-full cursor-crosshair touch-none overflow-hidden rounded-3xl bg-gradient-to-b from-[#0B1B3A] to-[#4877B8]"
          onPointerDown={(e) => {
            if (phase !== 'aim') return;
            aiming.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            aim(e);
          }}
          onPointerMove={(e) => {
            if (aiming.current && phase === 'aim') aim(e);
          }}
          onPointerUp={() => (aiming.current = false)}
          onPointerCancel={() => (aiming.current = false)}
        >
          <rect y={GROUND} width={W} height={H - GROUND} fill="#F4F8FF" />
          {level.ice.map((i) => (
            <g key={`${i.x}-${i.y}`}>
              <rect x={i.x} y={i.y} width={i.w} height={i.h} rx={6} fill="#BFE3FF" stroke="#7DB9EA" strokeWidth={3} />
              <path d={`M${i.x + 9} ${i.y + 10} v${Math.max(4, i.h - 26)}`} stroke="#FFFFFF" strokeWidth={5} strokeLinecap="round" opacity={0.8} />
            </g>
          ))}
          {trail.length > 0 && <polyline points={line(trail)} fill="none" stroke="#FFFFFF" strokeOpacity={0.6} strokeWidth={4} strokeDasharray="2 13" strokeLinecap="round" />}
          {level.coal.map(
            (c, i) =>
              !gone.includes(i) && (
                <g key={i} transform={`translate(${c.x} ${c.y})`}>
                  <path d={`M${-COAL} 5 L-15 -18 L4 -${COAL} L22 -9 L${COAL} 12 L8 ${COAL} L-16 21 Z`} fill="#23262E" stroke="#FF9AA8" strokeWidth={3} strokeLinejoin="round" />
                  <circle cx={-7} cy={-3} r={4} fill="#FFFFFF" />
                  <circle cx={8} cy={-3} r={4} fill="#FFFFFF" />
                  <path d="M-7 11 Q0 5 8 11" stroke="#FFFFFF" strokeWidth={3} fill="none" strokeLinecap="round" />
                </g>
              ),
          )}
          {/* The ball leaves from the hinge, so the barrel is drawn over it. */}
          <circle ref={ball} r={BALL} cx={MUZZLE.x} cy={MUZZLE.y} fill="#FFFFFF" opacity={phase === 'flying' ? 1 : 0} />
          <g transform={`translate(${MUZZLE.x} ${MUZZLE.y})`}>
            <g transform={`rotate(${-angle})`}>
              <rect x={-26} y={-19} width={92} height={38} rx={14} fill="#B91F3C" />
              <rect x={52} y={-23} width={16} height={46} rx={6} fill="#F4B41A" />
            </g>
            <circle cy={18} r={25} fill="#6B3F1D" stroke="#F4B41A" strokeWidth={5} />
            <circle cy={18} r={6} fill="#F4B41A" />
          </g>
        </svg>
        {(phase === 'won' || phase === 'lost') && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 rounded-3xl bg-xmas-night/75 p-4 text-center">
            <p className="font-festive text-3xl font-bold sm:text-5xl">
              {plan ? 'All gone!' : phase === 'lost' ? 'No snowballs left!' : last ? 'The sky is clear. You did it!' : `All gone with ${shots} ${shots === 1 ? 'snowball' : 'snowballs'}!`}
            </p>
            {plan ? (
              <p className="font-festive text-xl font-semibold sm:text-2xl">50 points more. Here comes the next level.</p>
            ) : (
              <Button size="big" onClick={() => open(phase === 'lost' ? n : last ? 0 : n + 1)}>
                {phase === 'lost' ? 'Try again' : last ? 'From the start' : 'Next level'}
              </Button>
            )}
          </div>
        )}
      </div>
      <p className="text-center text-white/90">
        <strong className="font-festive font-semibold text-white">{level.title}.</strong> {level.hint}
      </p>
      <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
        <Dial label="Angle" unit="°" value={angle} min={5} max={85} onChange={setAngle} />
        {/* On a phone right under the picture, or it is below the edge. */}
        <Button look="berry" size="big" className="order-first sm:order-none" disabled={phase !== 'aim' || frozen || !ready} {...anyFinger(shootNow)}>
          Fire!
        </Button>
        <Dial label="Power" unit="%" value={power} min={WEAKEST} max={100} onChange={setPower} />
      </div>
    </div>
  );
}
