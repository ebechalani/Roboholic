'use client';

/**
 * Snowflake Maker (all ages): draw one line and it appears twelve times.
 * The flake can be printed and cut out for the window.
 */
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Dices, Printer, RotateCcw, Undo2 } from 'lucide-react';
import { FLAKE_R, FLAKE_TURNS, strokePath, surpriseFlake, type Stroke } from '@/lib/christmas/flake';
import { Button, Choice } from './kit';
import { sfx } from './sound';

const PENS = [
  { name: 'White', colour: '#FFFFFF' },
  { name: 'Ice blue', colour: '#8FD0FF' },
  { name: 'Gold', colour: '#F4B41A' },
  { name: 'Pink', colour: '#FF8FB1' },
  { name: 'Green', colour: '#6EE0A0' },
] as const;

const SIDE = FLAKE_R + 20;

export default function SnowflakeMaker() {
  // Every entry is a whole flake, so that undo also brings back one that was wiped.
  const [past, setPast] = useState<Stroke[][]>([]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [now, setNow] = useState<Stroke | null>(null);
  const [colour, setColour] = useState<string>(PENS[0].colour);
  const [width, setWidth] = useState(10);
  const svg = useRef<SVGSVGElement>(null);
  const pen = useRef<number | null>(null);

  const change = (next: Stroke[]) => {
    setPast((p) => [...p.slice(-40), strokes]);
    setStrokes(next);
  };

  const at = (e: ReactPointerEvent): [number, number] => {
    const box = svg.current!.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width - 0.5) * 2 * SIDE;
    const y = ((e.clientY - box.top) / box.height - 0.5) * 2 * SIDE;
    // A line that leaves the paper stops at its edge.
    const far = Math.max(1, Math.hypot(x, y) / FLAKE_R);
    return [x / far, y / far];
  };

  const end = (e: ReactPointerEvent) => {
    if (pen.current !== e.pointerId) return;
    pen.current = null;
    if (now) change([...strokes, now]);
    setNow(null);
  };

  return (
    <div className="flex flex-1 flex-col items-center gap-5 lg:flex-row lg:justify-center lg:gap-10">
      <div className="w-full max-w-[min(100%,calc(var(--screen)-7rem))] flex-1 print:max-w-none">
        <svg
          ref={svg}
          viewBox={`${-SIDE} ${-SIDE} ${2 * SIDE} ${2 * SIDE}`}
          role="img"
          aria-label="Your snowflake. Draw on it with a finger or the mouse."
          className="block w-full cursor-crosshair touch-none"
          onPointerDown={(e) => {
            if (pen.current !== null) return; // One finger draws; the hand that rests on the glass does not.
            pen.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            setNow({ points: [at(e)], colour, width });
          }}
          onPointerMove={(e) => {
            if (pen.current !== e.pointerId) return;
            const p = at(e);
            setNow((s) => {
              if (!s) return s;
              const [x, y] = s.points[s.points.length - 1];
              return Math.hypot(p[0] - x, p[1] - y) < 4 ? s : { ...s, points: [...s.points, p] };
            });
          }}
          onPointerUp={end}
          onPointerCancel={end}
        >
          <circle r={FLAKE_R + 12} fill="#143265" className="print:fill-white" stroke="#FFFFFF" strokeOpacity={0.35} strokeWidth={3} />
          {/* Where the six arms are, very faint. */}
          <g stroke="#FFFFFF" strokeOpacity={0.12} strokeWidth={2} className="print:hidden">
            {[0, 60, 120].map((a) => (
              <path key={a} d={`M0 ${-FLAKE_R} V${FLAKE_R}`} transform={`rotate(${a})`} />
            ))}
          </g>
          {strokes.length === 0 && !now && (
            <text y={8} textAnchor="middle" fill="#FFFFFF" fontSize={30} className="pointer-events-none font-festive font-semibold print:hidden">
              Draw here!
            </text>
          )}
          {FLAKE_TURNS.map((turn) => (
            <g key={turn} transform={turn} fill="none" strokeLinecap="round" strokeLinejoin="round">
              {[...strokes, ...(now ? [now] : [])].map((s, i) => (
                // White ink cannot be seen on paper: a printed flake is blue.
                <path key={i} d={strokePath(s.points)} stroke={s.colour} strokeWidth={s.width} className="print:stroke-[#1D4E89]" />
              ))}
            </g>
          ))}
        </svg>
        <p className="mt-4 hidden text-center font-festive text-xl text-xmas-ink print:block">Snowflake number 1 of 1, made by ________________</p>
      </div>

      <div className="flex w-full max-w-xs flex-col gap-4 print:hidden">
        <p className="text-center text-white/90">Draw one line and see what happens. No two snowflakes are the same!</p>
        <div role="group" aria-label="Colour" className="flex justify-center gap-2">
          {PENS.map((p) => (
            <button
              key={p.name}
              type="button"
              aria-label={p.name}
              aria-pressed={colour === p.colour}
              onClick={() => {
                setColour(p.colour);
                sfx.tap();
              }}
              className={`h-12 w-12 rounded-full ring-offset-4 ring-offset-xmas-dusk focus:outline-none focus-visible:ring-4 focus-visible:ring-white ${colour === p.colour ? 'ring-4 ring-xmas-gold' : ''}`}
              style={{ background: p.colour }}
            />
          ))}
        </div>
        <Choice
          label="Pen"
          value={width}
          options={[
            { value: 4, label: 'Thin' },
            { value: 10, label: 'Middle' },
            { value: 20, label: 'Thick' },
          ]}
          onChange={setWidth}
        />
        <Button
          onClick={() => {
            change(surpriseFlake(Math.random, PENS.map((p) => p.colour)));
            sfx.star();
          }}
        >
          <Dices size={20} aria-hidden="true" /> Surprise me
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button
            look="plain"
            disabled={past.length === 0}
            onClick={() => {
              setStrokes(past[past.length - 1]);
              setPast(past.slice(0, -1));
            }}
          >
            <Undo2 size={20} aria-hidden="true" /> Undo
          </Button>
          <Button look="plain" disabled={strokes.length === 0} onClick={() => change([])}>
            <RotateCcw size={20} aria-hidden="true" /> New
          </Button>
        </div>
        <Button look="plain" disabled={strokes.length === 0} onClick={() => window.print()}>
          <Printer size={20} aria-hidden="true" /> Print
        </Button>
      </div>
    </div>
  );
}
