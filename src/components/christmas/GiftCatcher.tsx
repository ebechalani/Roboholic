'use client';

/**
 * Gift Catcher (ages 6 and up): one minute, one sleigh. Steer with a finger,
 * the mouse, or the left and right arrow keys, which is also what a Makey
 * Makey sends.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FIELD,
  ROUND_SECONDS,
  SLEIGH,
  SPEEDS,
  newCatcher,
  stepCatcher,
  type CatcherState,
  type Speed,
  type Steering,
  type ThingKind,
} from '@/lib/christmas/catcher';
import { seededRng } from '@/lib/christmas/rng';
import { Button, COLOURS, Choice, Confetti, useRest } from './kit';
import { sfx } from './sound';
import { GOALS, steps } from '@/lib/christmas/tv';
import { award, setScore, setStatus } from './tv/onair';
import { useVersus } from './tv/versus';

const STARS = (() => {
  const rng = seededRng(5);
  return Array.from({ length: 40 }, () => ({ x: rng() * FIELD.w, y: rng() * 330, r: 0.8 + rng() * 1.6 }));
})();

/** A floating "+1" where something was caught. */
interface Pop {
  text: string;
  x: number;
  age: number;
}

const POP_TEXT: Record<ThingKind, string> = { gift: '+1', star: '+3', coal: '−2' };

function drawGift(c: CanvasRenderingContext2D, id: number) {
  const colours = [COLOURS.red, COLOURS.green, COLOURS.blue, COLOURS.purple];
  c.fillStyle = colours[id % colours.length];
  c.fillRect(-19, -13, 38, 32);
  c.fillRect(-23, -20, 46, 12);
  c.fillStyle = 'rgba(255,255,255,0.25)';
  c.fillRect(-23, -20, 46, 12);
  c.fillStyle = COLOURS.gold;
  c.fillRect(-4, -20, 8, 39);
  c.strokeStyle = COLOURS.gold;
  c.lineWidth = 5;
  // Two loops, drawn one by one: in a single path a line would join them.
  for (const side of [-1, 1]) {
    c.beginPath();
    c.ellipse(9 * side, -25, 9, 6, -0.4 * side, 0, Math.PI * 2);
    c.stroke();
  }
}

function drawStar(c: CanvasRenderingContext2D) {
  c.fillStyle = '#FFE08A';
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 24 : 10;
    const a = (Math.PI * i) / 5 - Math.PI / 2;
    c.lineTo(r * Math.cos(a), r * Math.sin(a));
  }
  c.closePath();
  c.fill();
  c.lineWidth = 3;
  c.strokeStyle = '#E39A0B';
  c.stroke();
}

function drawCoal(c: CanvasRenderingContext2D) {
  // A light edge, so the coal can be seen against the night sky.
  c.fillStyle = '#23262E';
  c.strokeStyle = '#AEB6C6';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(-20, 4);
  c.lineTo(-12, -14);
  c.lineTo(4, -19);
  c.lineTo(19, -7);
  c.lineTo(20, 10);
  c.lineTo(6, 19);
  c.lineTo(-13, 17);
  c.closePath();
  c.fill();
  c.stroke();
  c.fillStyle = '#4A5060';
  c.beginPath();
  c.moveTo(-10, -9);
  c.lineTo(3, -13);
  c.lineTo(-2, -2);
  c.closePath();
  c.fill();
}

function drawSleigh(c: CanvasRenderingContext2D) {
  c.strokeStyle = COLOURS.gold;
  c.lineWidth = 6;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(-60, 44);
  c.lineTo(50, 44);
  c.quadraticCurveTo(76, 44, 72, 20);
  c.moveTo(-34, 30);
  c.lineTo(-34, 44);
  c.moveTo(28, 30);
  c.lineTo(28, 44);
  c.stroke();
  c.fillStyle = COLOURS.red;
  c.beginPath();
  c.moveTo(-SLEIGH.half, -4);
  c.lineTo(SLEIGH.half, -4);
  c.quadraticCurveTo(SLEIGH.half + 6, 32, 34, 32);
  c.lineTo(-36, 32);
  c.quadraticCurveTo(-SLEIGH.half - 4, 30, -SLEIGH.half, -4);
  c.fill();
  c.fillStyle = COLOURS.gold;
  c.fillRect(-SLEIGH.half - 4, -9, SLEIGH.half * 2 + 8, 9);
}

/** Draw one picture of the game, in field units. */
function draw(c: CanvasRenderingContext2D, s: CatcherState, pops: readonly Pop[]) {
  const sky = c.createLinearGradient(0, 0, 0, FIELD.h);
  sky.addColorStop(0, '#0B1B3A');
  sky.addColorStop(1, '#2A4F8F');
  c.fillStyle = sky;
  c.fillRect(0, 0, FIELD.w, FIELD.h);
  c.fillStyle = 'rgba(255,255,255,0.75)';
  for (const p of STARS) {
    c.beginPath();
    c.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = '#E8F0FD';
  c.beginPath();
  c.moveTo(0, FIELD.h);
  c.lineTo(0, 492);
  c.quadraticCurveTo(200, 468, 400, 494);
  c.quadraticCurveTo(620, 516, FIELD.w, 484);
  c.lineTo(FIELD.w, FIELD.h);
  c.fill();
  for (const t of s.things) {
    c.save();
    c.translate(t.x, t.y);
    if (t.kind === 'gift') drawGift(c, t.id);
    else if (t.kind === 'star') drawStar(c);
    else drawCoal(c);
    c.restore();
  }
  c.save();
  c.translate(s.x, SLEIGH.y);
  drawSleigh(c);
  c.restore();
  c.textAlign = 'center';
  c.font = '700 34px Inter, system-ui, sans-serif';
  for (const p of pops) {
    c.globalAlpha = Math.max(0, 1 - p.age / 0.8);
    c.fillStyle = p.text === '−2' ? '#FF9AA8' : '#FFE08A';
    c.fillText(p.text, p.x, SLEIGH.y - 34 - p.age * 60);
  }
  c.globalAlpha = 1;
}

type Phase = 'ready' | 'playing' | 'over';

/** In a challenge the coach chooses how hard it is, for all groups. */
const VERSUS_SPEEDS: readonly Speed[] = ['gentle', 'fast', 'storm'];

export default function GiftCatcher() {
  /** All groups of the TV play against each other: the same things fall for everybody, from GO until the time is up. */
  const versus = useVersus('catcher');
  const [speed, setSpeed] = useState<Speed>(versus ? VERSUS_SPEEDS[versus.level] : 'gentle');
  const [phase, setPhase] = useState<Phase>('ready');
  const [last, setLast] = useState<CatcherState | null>(null);
  const [board, setBoard] = useState<number[]>([]);
  const [parties, setParties] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scoreRef = useRef<HTMLSpanElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const steer = useRef<Steering>({ dir: 0, target: null });
  const keys = useRef(new Set<string>());
  /** The time of the challenge is up, whatever the clock of the round says. */
  const cut = useRef(false);
  const round = versus?.n ?? 0;
  const seed = versus?.seed ?? 0;
  const stage = versus?.phase;
  /** When the challenge ends, on the clock of this tablet. 0 without one. */
  const ends = useRef(0);
  ends.current = versus?.ends ?? 0;
  /** Whether somebody has steered the sleigh in this round: a tablet that lies on the table alone wins no challenge. */
  const steered = useRef(false);

  const start = useCallback(() => {
    steer.current = { dir: 0, target: null };
    steered.current = false;
    keys.current.clear();
    sfx.bell();
    setPhase('playing');
  }, []);

  // The game itself: one step for every picture the browser draws.
  useEffect(() => {
    const canvas = canvasRef.current;
    const c = canvas?.getContext('2d');
    if (!canvas || !c) return;
    const sharp = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = FIELD.w * sharp;
    canvas.height = FIELD.h * sharp;
    c.setTransform(sharp, 0, 0, sharp, 0, 0);
    let state = newCatcher();
    draw(c, state, []);
    if (phase !== 'playing') return;

    let pops: Pop[] = [];
    let before = performance.now();
    let handle = 0;
    const luck = round ? seededRng(seed) : Math.random;
    const next = (now: number) => {
      // After a pause (another window in front) the game goes on where it was.
      const dt = Math.min(0.05, (now - before) / 1000);
      before = now;
      state = stepCatcher(state, SPEEDS[speed], dt, steer.current, luck);
      if (cut.current) state = { ...state, over: true };
      for (const got of state.caught) {
        if (got.kind === 'star') sfx.star();
        else if (got.kind === 'gift') sfx.good();
        else sfx.oops();
        pops.push({ text: POP_TEXT[got.kind], x: got.x, age: 0 });
      }
      pops = pops.map((p) => ({ ...p, age: p.age + dt })).filter((p) => p.age < 0.8);
      draw(c, state, pops);
      if (scoreRef.current) scoreRef.current.textContent = String(state.score);
      setStatus(`${state.score} ${state.score === 1 ? 'point' : 'points'}`);
      if (round) setScore(round, steered.current ? state.score : 0);
      // In a challenge its clock counts: a group that came late has less time than the game itself would give.
      const left = ends.current ? (ends.current - Date.now()) / 1000 : ROUND_SECONDS - state.t;
      if (timeRef.current) timeRef.current.textContent = String(Math.max(0, Math.ceil(left)));
      if (state.over) {
        const { score } = state;
        if (score > 0) award('catcher', steps(score, GOALS.catcher), `scored ${score} ${score === 1 ? 'point' : 'points'}`);
        setLast(state);
        setBoard((b) => [...b, score].sort((a, z) => z - a).slice(0, 5));
        setPhase('over');
        setParties((p) => p + 1);
        sfx.win();
        return;
      }
      handle = requestAnimationFrame(next);
    };
    handle = requestAnimationFrame(next);
    return () => cancelAnimationFrame(handle);
  }, [phase, speed, round, seed]);

  // In a challenge no button starts the round: GO does, for everybody at the same moment.
  useEffect(() => {
    if (stage === 'go') {
      cut.current = false;
      if (round) setScore(round, 0);
      start();
    } else if (stage === 'over') cut.current = true;
  }, [stage, round, start]);

  // Keys: the arrows, or A and D. The space bar starts a round.
  useEffect(() => {
    const side: Record<string, -1 | 1> = { ArrowLeft: -1, a: -1, A: -1, ArrowRight: 1, d: 1, D: 1 };
    const update = () => {
      let dir = 0;
      keys.current.forEach((k) => (dir += side[k]));
      steer.current = { dir: Math.sign(dir) as -1 | 0 | 1, target: null };
      if (dir !== 0) steered.current = true;
    };
    const down = (e: KeyboardEvent) => {
      if (e.key in side) {
        e.preventDefault();
        keys.current.add(e.key);
        update();
      } else if (e.key === ' ' && phase !== 'playing' && !round && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        start();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (keys.current.delete(e.key)) update();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [phase, start, round]);

  // The finger is still steering when the time is up.
  const { resting } = useRest(phase, 900);
  const point = (clientX: number) => {
    const box = canvasRef.current?.getBoundingClientRect();
    if (!box) return;
    steer.current = { dir: 0, target: ((clientX - box.left) / box.width) * FIELD.w };
    steered.current = true;
  };

  return (
    <div className="flex flex-1 flex-col items-center gap-4">
      <Confetti burst={parties} />
      {/* Never higher than the window: the sleigh is at the bottom and has to stay in sight, also on a phone held sideways. */}
      <div className="flex w-full flex-col gap-4 [--rest:14rem] [@media(max-height:30rem)]:[--rest:8.5rem]" style={{ maxWidth: `min(56rem, calc((var(--screen) - var(--rest)) * ${(FIELD.w / FIELD.h).toFixed(3)}))` }}>
        <div className="flex items-center justify-between px-2 font-festive text-2xl font-bold">
          <span>
            Points <span ref={scoreRef} className="tabular-nums text-xmas-gold">{last && phase === 'over' ? last.score : 0}</span>
          </span>
          <span>
            <span ref={timeRef} className="tabular-nums text-xmas-gold">{phase === 'over' ? 0 : ROUND_SECONDS}</span> s
          </span>
        </div>
        <div className="relative">
          <canvas
            ref={canvasRef}
            aria-label="The game: a sleigh under falling presents"
            className="block w-full touch-none select-none rounded-3xl"
            style={{ aspectRatio: `${FIELD.w} / ${FIELD.h}` }}
            onPointerDown={(e) => point(e.clientX)}
            onPointerMove={(e) => point(e.clientX)}
          />
          {phase !== 'playing' && (
            <div className={`absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-3xl bg-xmas-night/80 p-4 text-center ${phase === 'over' ? resting : ''}`}>
              {phase === 'over' && last ? (
                <>
                  <p className="font-festive text-3xl font-bold sm:text-5xl [@media(max-height:30rem)]:text-3xl">{last.score} {last.score === 1 ? 'point' : 'points'}!</p>
                  <p className="text-white/90">
                    {last.gifts} {last.gifts === 1 ? 'present' : 'presents'}, {last.stars} {last.stars === 1 ? 'star' : 'stars'}, {last.coal} coal
                  </p>
                </>
              ) : (
                <p className="max-w-md text-white/90 sm:text-lg [@media(max-height:30rem)]:hidden">
                  Move with your finger, the mouse or the arrow keys. A present is 1 point, a star is 3, coal costs 2.
                </p>
              )}
              {!versus && (
                <Button size="big" onClick={start}>
                  {phase === 'over' ? 'Next player' : 'Start'}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      {!versus && (
        <Choice
          label="How fast"
          value={speed}
          disabled={phase === 'playing'}
          options={(Object.keys(SPEEDS) as Speed[]).map((s) => ({ value: s, label: SPEEDS[s].label, note: SPEEDS[s].forWhom }))}
          onChange={(s) => {
            setSpeed(s);
            setBoard([]);
            setPhase('ready');
            setStatus('');
          }}
        />
      )}
      {board.length > 0 && (
        <p className="text-center text-lg text-white/90">
          Best scores: <span className="font-festive font-semibold text-white">{board.join(' · ')}</span>
        </p>
      )}
    </div>
  );
}
