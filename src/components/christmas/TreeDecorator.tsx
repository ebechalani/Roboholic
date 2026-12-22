'use client';

/**
 * Decorate the Tree (ages 4–7). Pull a decoration onto the tree, or tap it
 * and then tap the tree. Pull it off the picture to take it away again.
 * The finished tree can be printed to take home.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Lightbulb, Printer, RotateCcw, Undo2 } from 'lucide-react';
import { Button, COLOURS } from './kit';
import { sfx } from './sound';
import { GOALS } from '@/lib/christmas/tv';
import { useStatus, useSteps } from './tv/onair';

const W = 600;
const H = 700;
/** A small child with ten fingers hangs hundreds. (A TV takes 300 candy canes, see tv/guard.ts.) */
const MOST = 250;

type Kind = 'red' | 'gold' | 'blue' | 'star' | 'bell' | 'cane' | 'bow' | 'robot' | 'gear' | 'flake';

const KINDS: readonly { id: Kind; name: string }[] = [
  { id: 'red', name: 'Red ball' },
  { id: 'gold', name: 'Gold ball' },
  { id: 'blue', name: 'Blue ball' },
  { id: 'star', name: 'Star' },
  { id: 'bell', name: 'Bell' },
  { id: 'cane', name: 'Candy cane' },
  { id: 'bow', name: 'Bow' },
  { id: 'robot', name: 'Gingerbread robot' },
  { id: 'gear', name: 'Gear' },
  { id: 'flake', name: 'Snowflake' },
];

/** The points of a star with `n` tips, as an SVG polygon. */
function starPoints(n: number, outer: number, inner: number): string {
  return Array.from({ length: n * 2 }, (_, i) => {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI * i) / n - Math.PI / 2;
    return `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
}

/** One decoration, drawn around the middle, about 60 units high. */
function Ornament({ kind }: { kind: Kind }) {
  switch (kind) {
    case 'red':
    case 'gold':
    case 'blue':
      return (
        <g>
          <rect x={-5} y={-31} width={10} height={8} rx={2} fill="#C9A227" />
          <circle r={24} fill={COLOURS[kind]} />
          <path d="M-23 4 Q0 14 23 4 L22 11 Q0 21 -22 11 Z" fill="#FFFFFF" opacity={0.35} />
          <ellipse cx={-8} cy={-10} rx={5} ry={8} fill="#FFFFFF" opacity={0.6} transform="rotate(28 -8 -10)" />
        </g>
      );
    case 'star':
      return <polygon points={starPoints(5, 32, 14)} fill="#F4B41A" stroke="#D98F0B" strokeWidth={3} strokeLinejoin="round" />;
    case 'bell':
      return (
        <g>
          <path d="M0 -28 C15 -28 18 -10 19 4 C20 12 26 14 26 19 H-26 C-26 14 -20 12 -19 4 C-18 -10 -15 -28 0 -28 Z" fill="#F4B41A" stroke="#C9830A" strokeWidth={2.5} />
          <circle cy={24} r={6} fill="#8A5A0B" />
          <path d="M-9 -16 C-13 -10 -13 -2 -14 6" stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" fill="none" opacity={0.6} />
        </g>
      );
    case 'cane':
      return (
        <g fill="none" strokeLinecap="round">
          <path d="M8 30 V-10 A14 14 0 0 0 -20 -10 V-4" stroke="#FFFFFF" strokeWidth={13} />
          <path d="M8 30 V-10 A14 14 0 0 0 -20 -10 V-4" stroke={COLOURS.red} strokeWidth={13} strokeDasharray="9 11" strokeLinecap="butt" />
        </g>
      );
    case 'bow':
      return (
        <g fill={COLOURS.red} stroke="#96172A" strokeWidth={2} strokeLinejoin="round">
          <path d="M0 0 L-28 -17 Q-34 0 -28 17 Z" />
          <path d="M0 0 L28 -17 Q34 0 28 17 Z" />
          <path d="M-4 4 L-14 30 L-4 26 L0 8 Z" />
          <path d="M4 4 L14 30 L4 26 L0 8 Z" />
          <circle r={8} />
        </g>
      );
    case 'robot':
      return (
        <g fill="#B5702D" stroke="#8A4F18" strokeWidth={2}>
          <path d="M0 -30 V-22" stroke="#8A4F18" strokeWidth={3} />
          <circle cy={-32} r={4} fill={COLOURS.red} stroke="none" />
          <rect x={-15} y={-23} width={30} height={22} rx={6} />
          <rect x={-19} y={1} width={38} height={24} rx={6} />
          <rect x={-14} y={25} width={10} height={8} rx={3} />
          <rect x={4} y={25} width={10} height={8} rx={3} />
          <circle cx={-6} cy={-13} r={3} fill="#FFFFFF" stroke="none" />
          <circle cx={6} cy={-13} r={3} fill="#FFFFFF" stroke="none" />
          <path d="M-6 -6 Q0 -2 6 -6" stroke="#FFFFFF" strokeWidth={2.5} fill="none" strokeLinecap="round" />
          <circle cx={0} cy={9} r={2.6} fill={COLOURS.green} stroke="none" />
          <circle cx={0} cy={17} r={2.6} fill={COLOURS.red} stroke="none" />
        </g>
      );
    case 'gear':
      return (
        <g>
          {Array.from({ length: 8 }, (_, i) => (
            <rect key={i} x={-5} y={-30} width={10} height={14} rx={2} fill="#A9B4C6" transform={`rotate(${i * 45})`} />
          ))}
          <circle r={21} fill="#A9B4C6" />
          <circle r={14} fill="#C7D0DE" />
          <circle r={7} fill="#5F6B80" />
        </g>
      );
    case 'flake':
      return (
        <g stroke="#D9ECFF" strokeWidth={5} strokeLinecap="round">
          {[0, 60, 120].map((a) => (
            <g key={a} transform={`rotate(${a})`}>
              <path d="M0 -29 V29" />
              <path d="M-8 -22 L0 -14 L8 -22 M-8 22 L0 14 L8 22" fill="none" strokeWidth={4} />
            </g>
          ))}
        </g>
      );
  }
}

/** The branches from top to bottom: [top, bottom, half the width]. */
const TIERS = [
  [350, 600, 235],
  [215, 455, 185],
  [90, 305, 130],
] as const;

/** One storey of the tree, with a wavy lower edge. */
function tierPath(top: number, bottom: number, half: number): string {
  const waves = 5;
  const step = (half * 2) / waves;
  let d = `M${W / 2} ${top} Q${W / 2 + half * 0.42} ${top + (bottom - top) * 0.62} ${W / 2 + half} ${bottom}`;
  for (let i = 0; i < waves; i++) {
    const from = W / 2 + half - i * step;
    d += ` Q${from - step / 2} ${bottom + 30} ${from - step} ${bottom}`;
  }
  return `${d} Q${W / 2 - half * 0.42} ${top + (bottom - top) * 0.62} ${W / 2} ${top} Z`;
}

/** The little lights: places along each storey's edge. */
const LIGHTS = TIERS.flatMap(([, bottom, half], tier) =>
  Array.from({ length: 6 - tier }, (_, i) => {
    const k = (i + 0.5) / (6 - tier);
    return { x: W / 2 - half * 0.86 + half * 1.72 * k, y: bottom - 34 + 22 * Math.sin(Math.PI * k), n: tier * 7 + i };
  }),
);
const LIGHT_COLOURS = [COLOURS.gold, COLOURS.red, COLOURS.blue, '#FFFFFF'];

interface Hung {
  id: number;
  kind: Kind;
  x: number;
  y: number;
}

interface Drag {
  kind: Kind;
  /** The decoration being moved, or null for a new one from the tray. */
  id: number | null;
  startX: number;
  startY: number;
  /** Where the finger is, in the window. */
  x: number;
  y: number;
  moved: boolean;
}

export default function TreeDecorator() {
  const [hung, setHung] = useState<Hung[]>([]);
  const [past, setPast] = useState<Hung[][]>([]);
  const [chosen, setChosen] = useState<Kind | null>('red');
  const [lights, setLights] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [asking, setAsking] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const nextId = useRef(1);
  useStatus(`${hung.length} ${hung.length === 1 ? 'decoration' : 'decorations'}${lights ? ', the lights are on' : ''}`);
  useSteps('tree', hung.length, GOALS.tree, `hung ${hung.length} decorations on the tree`);

  const change = useCallback(
    (next: Hung[]) => {
      setPast((p) => [...p.slice(-30), hung]);
      setHung(next);
    },
    [hung],
  );

  /** A place in the window, in the units of the picture; null when it is outside. */
  const place = useCallback((clientX: number, clientY: number): { x: number; y: number } | null => {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return p.x < 0 || p.y < 0 || p.x > W || p.y > H ? null : { x: p.x, y: p.y };
  }, []);

  const hang = useCallback(
    (kind: Kind, at: { x: number; y: number }) => {
      // On a full tree the oldest one falls off: it is far behind the others.
      change([...hung.slice(1 - MOST), { id: nextId.current++, kind, ...at }]);
      sfx.good();
    },
    [change, hung],
  );

  // While something is being dragged, the whole window follows the finger.
  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const moved = drag.moved || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 8;
      setDrag({ ...drag, x: e.clientX, y: e.clientY, moved });
    };
    const drop = (e: PointerEvent) => {
      setDrag(null);
      if (!drag.moved) return;
      const at = place(e.clientX, e.clientY);
      if (drag.id === null) {
        if (at) hang(drag.kind, at);
      } else if (at) {
        change(hung.map((h) => (h.id === drag.id ? { ...h, ...at } : h)));
        sfx.tap();
      } else {
        change(hung.filter((h) => h.id !== drag.id));
        sfx.tap();
      }
    };
    const cancel = () => setDrag(null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', cancel);
    };
  }, [drag, place, hang, change, hung]);

  const begin = (e: ReactPointerEvent, kind: Kind, id: number | null) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    // A touch belongs to the element it started on; let it go, so the window sees it everywhere.
    const el = e.target as Element;
    if (el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
    setDrag({ kind, id, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, moved: false });
  };

  const tapTree = (e: ReactPointerEvent) => {
    if (e.button !== 0 || !chosen || drag) return;
    const at = place(e.clientX, e.clientY);
    if (at) hang(chosen, at);
  };

  /** For the keyboard: hang it somewhere on the tree. */
  const hangAnywhere = (kind: Kind) => {
    const y = 180 + Math.random() * 380;
    const half = ((y - 90) / 510) * 150 + 20;
    hang(kind, { x: W / 2 + (Math.random() * 2 - 1) * half, y });
  };

  return (
    <div className="flex flex-1 flex-col items-center gap-4 lg:flex-row lg:items-start lg:justify-center lg:gap-8 print:block">
      <div className="w-full max-w-[min(100%,56vh)] lg:max-w-[min(56%,70vh)] print:mx-auto print:max-w-[150mm]">
        <svg
          data-tv-view=""
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`A Christmas tree with ${hung.length} decorations`}
          onPointerDown={tapTree}
          className="block w-full touch-none select-none rounded-3xl"
        >
          <rect width={W} height={H} fill="#12305F" className="print:hidden" />
          {[[60, 80], [150, 40], [505, 70], [545, 190], [40, 240], [470, 25], [95, 360], [560, 340]].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r={4} fill="#FFFFFF" opacity={0.8} className="print:hidden" />
          ))}
          <path d={`M0 640 Q150 600 300 632 T${W} 625 V${H} H0 Z`} fill="#EDF4FF" />
          <rect x={272} y={590} width={56} height={70} rx={6} fill="#7A4A1E" />
          <path d="M235 642 H365 L352 695 H248 Z" fill={COLOURS.red} />
          <rect x={229} y={632} width={142} height={18} rx={6} fill="#E8495D" />
          {TIERS.map(([top, bottom, half], i) => (
            <path key={top} d={tierPath(top, bottom, half)} fill={['#14623B', '#1B7747', '#238C55'][i]} />
          ))}
          {LIGHTS.map((l) => {
            const colour = LIGHT_COLOURS[l.n % LIGHT_COLOURS.length];
            return (
              <g key={l.n} transform={`translate(${l.x.toFixed(1)} ${l.y.toFixed(1)})`}>
                {lights && <circle className="xmas-glow" r={18} fill={colour} opacity={0.35} style={{ animationDelay: `${(l.n % 4) * -0.8}s` }} />}
                <circle r={6.5} fill={lights ? colour : '#0E4429'} stroke={lights ? '#FFFFFF' : '#0B3620'} strokeWidth={1.5} />
              </g>
            );
          })}
          {hung.map((h) => {
            const mine = drag?.moved && drag.id === h.id;
            return (
              <g
                key={h.id}
                transform={`translate(${h.x.toFixed(1)} ${h.y.toFixed(1)})`}
                opacity={mine ? 0.25 : 1}
                className="cursor-grab"
                onPointerDown={(e) => begin(e, h.kind, h.id)}
              >
                <circle r={34} fill="transparent" />
                <Ornament kind={h.kind} />
              </g>
            );
          })}
        </svg>
        <p className="mt-6 hidden text-center font-festive text-xl text-xmas-ink print:block">This tree was decorated by ________________</p>
      </div>

      <div className="flex w-full max-w-md flex-col gap-4 print:hidden">
        <p className="text-center text-white/85 lg:text-left">Pull a decoration onto the tree. Pull it off the picture to take it away.</p>
        <div role="group" aria-label="Decorations" className="grid grid-cols-5 gap-2">
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              aria-label={k.name}
              aria-pressed={chosen === k.id}
              onPointerDown={(e) => {
                setChosen(k.id);
                sfx.tap();
                begin(e, k.id, null);
              }}
              onClick={(e) => {
                // A click without a pointer comes from the keyboard.
                if (e.detail === 0) {
                  setChosen(k.id);
                  hangAnywhere(k.id);
                }
              }}
              className={`touch-none rounded-2xl p-1 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70 ${
                chosen === k.id ? 'bg-white/30 ring-4 ring-xmas-gold' : 'bg-white/10 hover:bg-white/20'
              }`}
            >
              <svg viewBox="-42 -42 84 84" className="pointer-events-none block w-full" aria-hidden="true">
                <Ornament kind={k.id} />
              </svg>
            </button>
          ))}
        </div>
        <Button
          onClick={() => {
            setLights(!lights);
            if (!lights) sfx.win();
          }}
          aria-pressed={lights}
        >
          <Lightbulb size={20} aria-hidden="true" /> {lights ? 'Lights off' : 'Lights on'}
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button
            look="plain"
            disabled={past.length === 0}
            onClick={() => {
              setHung(past[past.length - 1]);
              setPast(past.slice(0, -1));
            }}
          >
            <Undo2 size={20} aria-hidden="true" /> Undo
          </Button>
          <Button look="plain" onClick={() => window.print()}>
            <Printer size={20} aria-hidden="true" /> Print
          </Button>
        </div>
        {asking ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl bg-white/10 p-3">
            <span className="font-festive font-semibold">Start a new tree?</span>
            <Button
              calm
              look="berry"
              onClick={() => {
                change([]);
                setAsking(false);
              }}
            >
              Yes
            </Button>
            <Button calm look="plain" onClick={() => setAsking(false)}>
              No
            </Button>
          </div>
        ) : (
          <Button calm look="plain" disabled={hung.length === 0} onClick={() => setAsking(true)}>
            <RotateCcw size={20} aria-hidden="true" /> New tree
          </Button>
        )}
      </div>

      {drag?.moved && (
        <svg
          viewBox="-42 -42 84 84"
          aria-hidden="true"
          className="pointer-events-none fixed z-50 h-20 w-20 -translate-x-1/2 -translate-y-1/2 drop-shadow-lg print:hidden"
          style={{ left: drag.x, top: drag.y }}
        >
          <Ornament kind={drag.kind} />
        </svg>
      )}
    </div>
  );
}
