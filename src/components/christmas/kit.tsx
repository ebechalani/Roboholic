'use client';

/** Pieces every Christmas game is made of: the frame, buttons, confetti, a countdown. */
import { useCallback, useEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { ArrowLeft, Maximize, Minimize, Volume2, VolumeX } from 'lucide-react';
import type { GameInfo } from '@/lib/christmas/games';
import { seededRng } from '@/lib/christmas/rng';
import { useMuted } from './sound';

/** Colours of the bulbs, the teams and the wheel. */
export const COLOURS = {
  red: '#D7263D',
  gold: '#F4B41A',
  green: '#2E9E5B',
  blue: '#2F7DE1',
  purple: '#8B5CF6',
  white: '#E8EEF9',
} as const;

const RING = 'focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70';

const BUTTONS = {
  gold: 'bg-xmas-gold text-xmas-ink hover:bg-[#FFC63D] active:bg-[#E5A50F]',
  berry: 'bg-xmas-berry text-white hover:bg-[#D22A49] active:bg-[#9C1830]',
  pine: 'bg-[#1E7A4B] text-white hover:bg-[#268F59] active:bg-xmas-pine',
  plain: 'bg-white/10 text-white ring-1 ring-inset ring-white/25 hover:bg-white/20',
  paper: 'bg-white text-xmas-ink ring-1 ring-inset ring-[#D9CDB4] hover:bg-[#FFF3DA]',
} as const;

// Sizes are a choice and not a class name: of two classes for the same thing
// the one that comes later in the style sheet wins, not the one written last.
const SIZES = {
  icon: 'px-3 py-2.5 text-base',
  normal: 'px-5 py-2.5 text-base',
  /** The one button of a page that everybody looks for. */
  big: 'px-10 py-3 text-2xl',
} as const;

/** A button, easy to hit with a small finger. */
export function Button({
  look = 'gold',
  size = 'normal',
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof BUTTONS; size?: keyof typeof SIZES }) {
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl font-festive font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${SIZES[size]} ${BUTTONS[look]} ${RING} ${className}`}
    />
  );
}

/** A row of choices, one of them picked. */
export function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  options: readonly { value: NoInfer<T>; label: string; note?: string }[];
  onChange(value: NoInfer<T>): void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap justify-center gap-2">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={`min-h-[48px] rounded-2xl px-4 py-2 font-festive font-semibold transition-colors disabled:opacity-40 ${RING} ${
              on ? 'bg-xmas-gold text-xmas-ink' : 'bg-white/10 text-white ring-1 ring-inset ring-white/25 hover:bg-white/20'
            }`}
          >
            <span className="block leading-tight">{o.label}</span>
            {o.note && <span className={`block text-xs font-medium ${on ? 'text-xmas-ink/75' : 'text-white/75'}`}>{o.note}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** A sheet of cream paper on the night sky. */
export function Paper({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-3xl bg-xmas-cream p-5 text-xmas-ink shadow-xl sm:p-7 ${className}`}>{children}</div>;
}

/** The frame of a game: way back, title, sound and full screen. */
export function GameFrame({ game, onExit, children }: { game: GameInfo; onExit(): void; children: ReactNode }) {
  const [muted, setMuted] = useMuted();
  const [full, setFull] = useState(false);
  const canFull = typeof document !== 'undefined' && document.fullscreenEnabled;

  useEffect(() => {
    const look = () => setFull(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', look);
    return () => document.removeEventListener('fullscreenchange', look);
  }, []);

  const toggleFull = () => {
    // Some browsers refuse; the game then simply stays as it is.
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  };

  const icon = `flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-white hover:bg-white/20 ${RING}`;
  // For small fingers on a tablet: two quick taps do not zoom, and a long press does not mark text
  // (except where a code is typed).
  return (
    <div className={`flex min-h-screen touch-manipulation flex-col bg-gradient-to-b from-xmas-night to-xmas-dusk text-white print:block print:min-h-0 print:bg-none ${game.id === 'escape' ? '' : 'select-none'}`}>
      {/* Pulling the page down reloads it on some tablets, and the game would be lost. */}
      <style>{'html { overscroll-behavior-y: none; }'}</style>
      <header className="flex items-center gap-2 px-3 py-3 sm:px-5 print:hidden">
        <button type="button" onClick={onExit} className={`${icon} w-auto gap-2 px-4 font-festive font-semibold`}>
          <ArrowLeft size={20} aria-hidden="true" />
          <span className="hidden sm:inline">All games</span>
          <span className="sr-only sm:hidden">All games</span>
        </button>
        <h1 className="min-w-0 flex-1 truncate text-center font-festive text-xl font-semibold sm:text-2xl">
          <span aria-hidden="true">{game.emoji} </span>
          {game.title}
        </h1>
        <button type="button" onClick={() => setMuted(!muted)} aria-pressed={muted} aria-label={muted ? 'Switch the sound on' : 'Switch the sound off'} className={icon}>
          {muted ? <VolumeX size={22} aria-hidden="true" /> : <Volume2 size={22} aria-hidden="true" />}
        </button>
        {canFull && (
          <button type="button" onClick={toggleFull} aria-label={full ? 'Leave full screen' : 'Full screen'} className={`${icon} hidden sm:flex`}>
            {full ? <Minimize size={22} aria-hidden="true" /> : <Maximize size={22} aria-hidden="true" />}
          </button>
        )}
      </header>
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-3 pb-8 sm:px-5 print:max-w-none print:p-0">{children}</div>
    </div>
  );
}

const PIECES = 46;

/** A shower of paper bits. Give it a new `burst` number to throw again; 0 shows nothing. */
export function Confetti({ burst }: { burst: number }) {
  const bits = useMemo(() => {
    const rng = seededRng(burst * 101 + 7);
    const colours = Object.values(COLOURS);
    return Array.from({ length: PIECES }, (_, i) => ({
      left: rng() * 100,
      delay: rng() * 0.6,
      time: 2.2 + rng() * 1.6,
      size: 7 + rng() * 8,
      turn: (rng() < 0.5 ? -1 : 1) * (240 + rng() * 480),
      sway: (rng() - 0.5) * 160,
      colour: colours[i % colours.length],
    }));
  }, [burst]);
  if (burst === 0) return null;
  return (
    <div key={burst} aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 overflow-hidden motion-reduce:hidden print:hidden">
      {bits.map((b, i) => (
        <span
          key={i}
          className="xmas-confetti absolute -top-6 rounded-[2px]"
          style={{
            left: `${b.left}%`,
            width: b.size,
            height: b.size * 0.6,
            background: b.colour,
            animationDelay: `${b.delay}s`,
            animationDuration: `${b.time}s`,
            ['--turn' as string]: `${b.turn}deg`,
            ['--sway' as string]: `${b.sway}px`,
          }}
        />
      ))}
    </div>
  );
}

/**
 * A countdown in whole seconds. It follows the clock of the computer, so it
 * stays right when the tab is in the background for a while.
 */
export function useCountdown(onEnd: () => void): {
  left: number;
  running: boolean;
  start(seconds: number): void;
  stop(): void;
  /** Take seconds away (a hint in the escape room). */
  take(seconds: number): void;
} {
  const [left, setLeft] = useState(0);
  const [running, setRunning] = useState(false);
  const ends = useRef(0);
  const finish = useRef(onEnd);
  useEffect(() => {
    finish.current = onEnd;
  });

  useEffect(() => {
    if (!running) return;
    const look = () => {
      const now = Math.max(0, Math.ceil((ends.current - Date.now()) / 1000));
      setLeft(now);
      if (now === 0) {
        setRunning(false);
        finish.current();
      }
    };
    const timer = window.setInterval(look, 200);
    return () => window.clearInterval(timer);
  }, [running]);

  const start = useCallback((seconds: number) => {
    ends.current = Date.now() + seconds * 1000;
    setLeft(seconds);
    setRunning(true);
  }, []);
  const stop = useCallback(() => setRunning(false), []);
  const take = useCallback((seconds: number) => {
    ends.current -= seconds * 1000;
    setLeft((l) => Math.max(0, l - seconds));
  }, []);
  return { left, running, start, stop, take };
}

/** 754 → '12:34'. */
export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Snow that falls slowly behind a page. Drawn from a fixed list, so the server and the browser agree. */
export function Snowfall({ flakes = 34 }: { flakes?: number }) {
  const list = useMemo(() => {
    const rng = seededRng(2026);
    return Array.from({ length: flakes }, () => ({
      left: Math.round(rng() * 1000) / 10,
      size: Math.round((2 + rng() * 5) * 10) / 10,
      time: Math.round(14 + rng() * 16),
      delay: -Math.round(rng() * 30),
      light: Math.round((0.35 + rng() * 0.5) * 100) / 100,
    }));
  }, [flakes]);
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden motion-reduce:hidden print:hidden">
      {list.map((f, i) => (
        <span
          key={i}
          className="xmas-flake absolute -top-3 rounded-full bg-white"
          style={{ left: `${f.left}%`, width: f.size, height: f.size, opacity: f.light, animationDuration: `${f.time}s`, animationDelay: `${f.delay}s` }}
        />
      ))}
    </div>
  );
}

const GARLAND = [COLOURS.red, COLOURS.gold, COLOURS.green, COLOURS.blue];

/** A string of lights along the top of a page, glowing in turn (slowly: never a strobe). */
export function Garland({ bulbs = 22 }: { bulbs?: number }) {
  const step = 1200 / bulbs;
  const sag = (x: number) => 14 + 20 * Math.sin((Math.PI * (x % 300)) / 300);
  const wire = Array.from({ length: 61 }, (_, i) => `${i === 0 ? 'M' : 'L'}${i * 20} ${sag(i * 20).toFixed(1)}`).join(' ');
  return (
    // The height follows the width, so no bulb is ever cut off.
    <svg viewBox="0 0 1200 74" preserveAspectRatio="xMidYMin slice" aria-hidden="true" className="block w-full" style={{ height: 'max(3.5rem, 6.2vw)' }}>
      <path d={wire} fill="none" stroke="#0A2A1A" strokeWidth={3} />
      {Array.from({ length: bulbs }, (_, i) => {
        const x = step * (i + 0.5);
        const y = sag(x);
        const colour = GARLAND[i % GARLAND.length];
        return (
          <g key={i} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
            <rect x={-4} y={-1} width={8} height={8} rx={2} fill="#0A2A1A" />
            <ellipse cx={0} cy={17} rx={8} ry={11} fill={colour} />
            <ellipse className="xmas-glow" cx={0} cy={17} rx={17} ry={20} fill={colour} opacity={0.3} style={{ animationDelay: `${(i % 4) * -0.9}s` }} />
            <ellipse cx={-2.5} cy={13} rx={2} ry={4} fill="#FFFFFF" opacity={0.65} />
          </g>
        );
      })}
    </svg>
  );
}
