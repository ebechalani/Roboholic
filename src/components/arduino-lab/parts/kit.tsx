import type { ReactNode } from 'react';
import type { Part } from '@/lib/arduino-lab/circuit/types';
import { TERMINAL_LABEL_BAND } from '@/lib/arduino-lab/circuit/layout';

/**
 * Shared drawing kit for part bodies, so every module looks like it came out
 * of the same box: one board colour, one silkscreen style, one kind of glow.
 */

/** Board colour of every module. */
export const PCB = '#1F3A5F';
/** Darker edge / shadow of the board, and the strip the terminal labels sit on. */
export const PCB_DARK = '#16304F';
/** Silkscreen text and outlines. */
export const SILK = '#E8EEF7';
/** Bare metal: pins, cans, solder pads. */
export const METAL = '#C9CED6';
/** Black plastic: housings, headers, chips. */
export const PLASTIC = '#1B1F27';

/** An id that is unique on the page for this part (use it for <defs>). */
export const uid = (part: Part, name: string): string => `${part.id}-${name}`;

/**
 * The module's circuit board: a rounded rectangle with two mounting holes
 * and the darker strip along the bottom where the canvas prints the
 * terminal labels. Draw the component on top of it, above that strip.
 */
export function Pcb({ w, h, color = PCB, holes = true }: { w: number; h: number; color?: string; holes?: boolean }) {
  const band = TERMINAL_LABEL_BAND;
  return (
    <g>
      <rect x={0} y={0} width={w} height={h} rx={6} fill={color} stroke={PCB_DARK} strokeWidth={1} />
      <path d={`M0 ${h - band} H${w} V${h - 6} a6 6 0 0 1 -6 6 H6 a6 6 0 0 1 -6 -6 Z`} fill={PCB_DARK} />
      {holes && (
        <>
          <circle cx={7} cy={7} r={2.4} fill="#0B1626" stroke={METAL} strokeWidth={0.8} />
          <circle cx={w - 7} cy={7} r={2.4} fill="#0B1626" stroke={METAL} strokeWidth={0.8} />
        </>
      )}
    </g>
  );
}

/** Silkscreen text printed on the board. */
export function Silk({
  x,
  y,
  children,
  size = 7,
  anchor = 'middle',
  bold = false,
}: {
  x: number;
  y: number;
  children: ReactNode;
  size?: number;
  anchor?: 'start' | 'middle' | 'end';
  bold?: boolean;
}) {
  return (
    <text
      x={x}
      y={y}
      fontSize={size}
      fontFamily="ui-sans-serif, system-ui, sans-serif"
      fontWeight={bold ? 700 : 500}
      textAnchor={anchor}
      fill={SILK}
      style={{ userSelect: 'none', pointerEvents: 'none' }}
    >
      {children}
    </text>
  );
}

/**
 * A soft radial glow for anything that lights up. Put it in <defs> and fill a
 * circle with `url(#id)`; scale that circle's opacity with the brightness.
 */
export function GlowGradient({ id, color }: { id: string; color: string }) {
  return (
    <radialGradient id={id} cx="50%" cy="50%" r="50%">
      <stop offset="0%" stopColor={color} stopOpacity={0.95} />
      <stop offset="45%" stopColor={color} stopOpacity={0.45} />
      <stop offset="100%" stopColor={color} stopOpacity={0} />
    </radialGradient>
  );
}

/** Lit and unlit colours of the LED colours the lab offers. */
export const LED_COLORS: Record<string, { on: string; off: string }> = {
  red: { on: '#FF3B30', off: '#7A2A26' },
  green: { on: '#34E36B', off: '#1F6B3A' },
  yellow: { on: '#FFD60A', off: '#7D6A12' },
  blue: { on: '#3B9BFF', off: '#1F4C82' },
  white: { on: '#FFFFFF', off: '#8C939E' },
};

/** Mix two `#rrggbb` colours: t = 0 gives `a`, t = 1 gives `b`. */
export function mix(a: string, b: string, t: number): string {
  const k = Math.max(0, Math.min(1, t));
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const out = pa.map((v, i) => Math.round(v + (pb[i] - v) * k));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
