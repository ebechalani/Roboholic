'use client';

/**
 * Snowflake Maker (all ages): draw one line and it appears twelve times.
 * The flake can be printed and cut out for the window.
 */
import { memo, useId, useReducer, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Dices, Printer, RotateCcw, Undo2 } from 'lucide-react';
import { FLAKE_R, FLAKE_TURNS, strokePath, surpriseFlake, type Stroke } from '@/lib/christmas/flake';
import { Button, Choice, useStill } from './kit';
import { sfx } from './sound';
import { GOALS } from '@/lib/christmas/tv';
import { useStatus, useSteps } from './tv/onair';

const PENS = [
  { name: 'White', colour: '#FFFFFF' },
  { name: 'Ice blue', colour: '#8FD0FF' },
  { name: 'Gold', colour: '#F4B41A' },
  { name: 'Pink', colour: '#FF8FB1' },
  { name: 'Green', colour: '#6EE0A0' },
] as const;

const SIDE = FLAKE_R + 20;
/** Lines, before a finger has moved this far, are a dot. */
const FIRST_STEP = 9;
const STEP = 4;

/**
 * One line, twelve times. Drawn once: a flake with a hundred lines is as quick
 * as an empty one. And written down once, the other eleven are copies: twelve
 * times a hundred long lines would be too much for the live TV.
 */
const Line = memo(function Line({ stroke }: { stroke: Stroke }) {
  const id = useId();
  return (
    // White ink cannot be seen on paper: there it is blue.
    <g fill="none" stroke={stroke.colour} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" className={stroke.colour === PENS[0].colour ? 'print:stroke-[#1D4E89]' : undefined}>
      <path id={id} d={strokePath(stroke.points)} />
      {/* The first of the twelve places is where it was drawn. */}
      {FLAKE_TURNS.slice(1).map((turn) => (
        <use key={turn} href={`#${id}`} transform={turn} />
      ))}
    </g>
  );
});

interface Finger {
  line: Stroke;
  /** It lay still while another finger drew: a hand that rests on the glass leaves no dot. */
  rests: boolean;
}

export default function SnowflakeMaker() {
  // Every entry is a whole flake, so that undo also brings back one that was wiped.
  const [past, setPast] = useState<Stroke[][]>([]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  /** The lines that are not finished, one for each finger: two children can draw at the same time. */
  const fingers = useRef(new Map<number, Finger>());
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const [colour, setColour] = useState<string>(PENS[0].colour);
  const [width, setWidth] = useState(10);
  /** Lines drawn by hand: a surprise brings no stars on the TV. */
  const [drawn, setDrawn] = useState(0);
  const svg = useRef<SVGSVGElement>(null);
  useStill(svg);
  useStatus(strokes.length === 0 ? 'A new snowflake' : `${strokes.length} ${strokes.length === 1 ? 'line' : 'lines'}, times twelve`);
  useSteps('flake', drawn, GOALS.flake, `drew ${drawn} lines on a snowflake`);

  const change = (next: Stroke[]) => {
    setPast((p) => [...p.slice(-40), strokes]);
    setStrokes(next);
  };

  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const box = svg.current!.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width - 0.5) * 2 * SIDE;
    const y = ((e.clientY - box.top) / box.height - 0.5) * 2 * SIDE;
    // A line that leaves the paper stops at its edge.
    const far = Math.max(1, Math.hypot(x, y) / FLAKE_R);
    return [x / far, y / far];
  };

  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { line: { points: [at(e)], colour, width }, rests: false });
    draw();
  };

  const move = (e: ReactPointerEvent) => {
    const finger = fingers.current.get(e.pointerId);
    if (!finger) return;
    const points = [...finger.line.points];
    // A slow tablet reports only some of the places where the finger was, and keeps the others for those who ask.
    const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const place of all.length > 0 ? all : [e.nativeEvent]) {
      const p = at(place);
      const [x, y] = points[points.length - 1];
      if (Math.hypot(p[0] - x, p[1] - y) >= (points.length === 1 ? FIRST_STEP : STEP)) points.push(p);
    }
    if (points.length === finger.line.points.length) return;
    finger.line = { ...finger.line, points };
    fingers.current.forEach((f) => (f.rests ||= f.line.points.length === 1));
    draw();
  };

  const up = (e: ReactPointerEvent) => {
    const finger = fingers.current.get(e.pointerId);
    if (!finger) return;
    fingers.current.delete(e.pointerId);
    if (finger.rests && finger.line.points.length === 1) return draw();
    change([...strokes, finger.line]);
    setDrawn((n) => n + 1);
  };

  return (
    <div className="flex flex-1 flex-col items-center gap-5 lg:flex-row lg:justify-center lg:gap-10">
      {/* On an upright tablet the pens stand under the flake, and they stay in sight. */}
      <div className="w-full max-w-[min(100%,max(18rem,calc(var(--screen)-31rem)))] flex-1 lg:max-w-[min(100%,calc(var(--screen)-7rem))] print:mx-auto print:max-w-[150mm]">
        <svg
          data-tv-view=""
          ref={svg}
          viewBox={`${-SIDE} ${-SIDE} ${2 * SIDE} ${2 * SIDE}`}
          role="img"
          aria-label="Your snowflake. Draw on it with a finger or the mouse."
          className="block w-full cursor-crosshair touch-none"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        >
          <circle r={FLAKE_R + 12} fill="#143265" className="print:fill-white" stroke="#FFFFFF" strokeOpacity={0.35} strokeWidth={3} />
          {/* Where the six arms are, very faint. */}
          <g stroke="#FFFFFF" strokeOpacity={0.12} strokeWidth={2} className="print:hidden">
            {[0, 60, 120].map((a) => (
              <path key={a} d={`M0 ${-FLAKE_R} V${FLAKE_R}`} transform={`rotate(${a})`} />
            ))}
          </g>
          {strokes.length === 0 && fingers.current.size === 0 && (
            <text y={8} textAnchor="middle" fill="#FFFFFF" fontSize={30} className="pointer-events-none font-festive font-semibold print:hidden">
              Draw here!
            </text>
          )}
          {/* Line by line, so that a new one always lies on top. */}
          {strokes.map((stroke, i) => (
            <Line key={i} stroke={stroke} />
          ))}
          {Array.from(fingers.current, ([id, finger]) => (
            <Line key={`finger ${id}`} stroke={finger.line} />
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
            { value: 10, label: 'Medium' },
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
          <Button
            look="plain"
            disabled={strokes.length === 0}
            onClick={() => {
              change([]);
              setDrawn(0);
            }}
          >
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
