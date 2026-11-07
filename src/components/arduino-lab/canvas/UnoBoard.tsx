'use client';

import { memo } from 'react';
import type { KeyboardEvent } from 'react';
import {
  BOTTOM_HEADER_Y,
  HEADER_PITCH,
  TOP_HEADER_Y,
  UNO_HEADER_PINS,
  UNO_LANDMARKS,
  UNO_SIZE,
} from '@/lib/arduino-lab/circuit/uno';
import type { BuiltCircuit, HeaderPin } from '@/lib/arduino-lab/circuit/types';
import { holeTitle } from './geometry';
import { HIT } from './interaction';
import type { FrameClock } from './interaction';
import UnoLeds from './UnoLeds';

/** Board colours (docs/ARDUINO_LAB.md §10). */
const PCB = '#00878F';
const PCB_EDGE = '#006468';
const SILK = '#E6F7F8';
const METAL = '#C7CCD4';
const METAL_EDGE = '#8E96A3';
const PLASTIC = '#171A20';
const GOLD = '#D9A93A';

/** Half the height of a header strip around its row of holes. */
const STRIP_HALF = 9;
const FONT = 'ui-sans-serif, system-ui, sans-serif';

/** A run of neighbouring holes, drawn as one black strip. */
interface HeaderBlock {
  edge: 'top' | 'bottom';
  x0: number;
  x1: number;
  y: number;
}

/** Group the holes into the strips they sit in: a new strip starts wherever the pitch is broken. */
function headerBlocks(pins: readonly HeaderPin[]): HeaderBlock[] {
  const blocks: HeaderBlock[] = [];
  for (const pin of pins) {
    const last = blocks[blocks.length - 1];
    if (last && last.edge === pin.edge && last.y === pin.y && Math.abs(pin.x - last.x1 - HEADER_PITCH) < 0.01) {
      last.x1 = pin.x;
    } else {
      blocks.push({ edge: pin.edge, x0: pin.x, x1: pin.x, y: pin.y });
    }
  }
  return blocks;
}

const BLOCKS = headerBlocks(UNO_HEADER_PINS);

/** Silkscreen text printed on the board. */
function Silk({
  x,
  y,
  children,
  size = 7,
  anchor = 'middle',
  weight = 600,
  opacity = 1,
}: {
  x: number;
  y: number;
  children: string;
  size?: number;
  anchor?: 'start' | 'middle' | 'end';
  weight?: number;
  opacity?: number;
}) {
  return (
    <text
      x={x}
      y={y}
      fontSize={size}
      fontFamily={FONT}
      fontWeight={weight}
      textAnchor={anchor}
      fill={SILK}
      opacity={opacity}
      style={{ userSelect: 'none', pointerEvents: 'none' }}
    >
      {children}
    </text>
  );
}

/**
 * One header hole with its label. The label is printed sideways, as on the
 * real board, running away from the edge: under the top header, above the
 * bottom one.
 */
function Hole({ pin }: { pin: HeaderPin }) {
  const wirable = pin.net !== null;
  const labelY = pin.edge === 'top' ? pin.y + STRIP_HALF + 4 : pin.y - STRIP_HALF - 4;
  return (
    <g>
      <circle
        data-pin={pin.id}
        cx={pin.x}
        cy={pin.y}
        r={4.4}
        fill="#07090C"
        stroke={wirable ? GOLD : '#7B828E'}
        strokeWidth={1.6}
      >
        <title>{holeTitle(pin)}</title>
      </circle>
      {pin.label && (
        <text
          x={pin.x}
          y={labelY}
          transform={`rotate(-90 ${pin.x} ${labelY})`}
          fontSize={7}
          fontFamily={FONT}
          fontWeight={600}
          textAnchor={pin.edge === 'top' ? 'end' : 'start'}
          dominantBaseline="central"
          fill={SILK}
          style={{ userSelect: 'none', pointerEvents: 'none' }}
        >
          {pin.label}
        </text>
      )}
    </g>
  );
}

/** The ATmega328P: a black DIP chip with a row of legs along each long side. */
function Chip() {
  const { x, y, w, h } = UNO_LANDMARKS.chip;
  const legs = 14;
  const pitch = w / legs;
  return (
    <g>
      {Array.from({ length: legs }, (_, i) => (
        <g key={i}>
          <rect x={x + pitch * (i + 0.5) - 2} y={y - 4} width={4} height={5} fill={METAL} />
          <rect x={x + pitch * (i + 0.5) - 2} y={y + h - 1} width={4} height={5} fill={METAL} />
        </g>
      ))}
      <rect x={x} y={y} width={w} height={h} rx={3} fill={PLASTIC} stroke="#000000" strokeWidth={1} />
      <circle cx={x} cy={y + h / 2} r={5} fill="#2B3038" />
      <text
        x={x + w / 2}
        y={y + h / 2 + 3}
        fontSize={9}
        fontFamily={FONT}
        fontWeight={600}
        textAnchor="middle"
        fill="#8D96A3"
        style={{ userSelect: 'none', pointerEvents: 'none' }}
      >
        ATMEGA328P
      </text>
    </g>
  );
}

/** The parts of the board that never change: PCB, connectors, chip, headers, silkscreen. */
function StaticBoard() {
  const { usb, jack } = UNO_LANDMARKS;
  const { w, h } = UNO_SIZE;
  return (
    <g>
      {/* Soft shadow, then the PCB itself. */}
      <rect x={3} y={5} width={w} height={h} rx={12} fill="#0F172A" opacity={0.14} />
      <rect x={0} y={0} width={w} height={h} rx={12} fill={PCB} stroke={PCB_EDGE} strokeWidth={2} />

      {/* Mounting holes. */}
      {[
        [28, 12],
        [28, 308],
        [444, 66],
        [444, 256],
      ].map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={5} fill="#EEF2F8" stroke={PCB_EDGE} strokeWidth={1.5} />
      ))}

      {/* USB socket (overhangs the left edge). */}
      <rect x={usb.x} y={usb.y} width={usb.w} height={usb.h} rx={3} fill={METAL} stroke={METAL_EDGE} strokeWidth={1.5} />
      <rect x={usb.x + 8} y={usb.y + 10} width={usb.w - 20} height={usb.h - 20} rx={2} fill="#AEB5BF" />
      <path d={`M${usb.x + 4} ${usb.y + usb.h / 2} h10`} stroke={METAL_EDGE} strokeWidth={1.5} />
      <Silk x={usb.x + usb.w + 4} y={usb.y + usb.h + 10} anchor="end" size={6.5} opacity={0.85}>
        USB
      </Silk>

      {/* Barrel jack. */}
      <rect x={jack.x} y={jack.y} width={jack.w} height={jack.h} rx={4} fill={PLASTIC} stroke="#000000" strokeWidth={1} />
      <rect x={jack.x} y={jack.y + 8} width={16} height={jack.h - 16} rx={3} fill="#2B3038" />
      <circle cx={jack.x + 8} cy={jack.y + jack.h / 2} r={5} fill="#07090C" stroke="#4B5563" strokeWidth={1} />

      {/* A few of the smaller components, so the board reads as an UNO. */}
      <rect x={108} y={96} width={26} height={26} rx={2} fill={PLASTIC} stroke="#000000" strokeWidth={0.8} />
      <rect x={100} y={140} width={36} height={12} rx={6} fill={METAL} stroke={METAL_EDGE} strokeWidth={1} />
      <circle cx={96} cy={186} r={11} fill={METAL} stroke={METAL_EDGE} strokeWidth={1} />
      <path d="M85.5 182.5 A11 11 0 0 1 106.5 182.5 Z" fill="#3A4150" />
      <circle cx={124} cy={186} r={11} fill={METAL} stroke={METAL_EDGE} strokeWidth={1} />
      <path d="M113.5 182.5 A11 11 0 0 1 134.5 182.5 Z" fill="#3A4150" />
      <rect x={78} y={236} width={20} height={14} rx={1.5} fill={PLASTIC} />
      <rect x={74} y={239} width={4} height={8} fill={METAL} />

      {/* ICSP header. */}
      <rect x={424} y={142} width={30} height={44} rx={2} fill={PLASTIC} />
      {[150, 164, 178].map((cy) => (
        <g key={cy}>
          <rect x={429.5} y={cy - 2.5} width={5} height={5} fill={GOLD} />
          <rect x={443.5} y={cy - 2.5} width={5} height={5} fill={GOLD} />
        </g>
      ))}

      <Chip />

      {/* Name of the board. */}
      <Silk x={300} y={143} size={12} weight={700} opacity={0.9}>
        ARDUINO
      </Silk>
      <Silk x={300} y={176} size={22} weight={800}>
        UNO
      </Silk>

      {/* Header strips, then every hole with its label. */}
      {BLOCKS.map((b) => (
        <rect
          key={`${b.edge}-${b.x0}`}
          x={b.x0 - STRIP_HALF}
          y={b.y - STRIP_HALF}
          width={b.x1 - b.x0 + STRIP_HALF * 2}
          height={STRIP_HALF * 2}
          rx={2}
          fill={PLASTIC}
          stroke="#000000"
          strokeWidth={0.8}
        />
      ))}
      {UNO_HEADER_PINS.map((pin) => (
        <Hole key={pin.id} pin={pin} />
      ))}

      {/* What each group of pins is for. */}
      <Silk x={363} y={TOP_HEADER_Y + 50} size={6.5} opacity={0.85}>
        DIGITAL (PWM ~)
      </Silk>
      <Silk x={227} y={BOTTOM_HEADER_Y - 45} size={6.5} opacity={0.85}>
        POWER
      </Silk>
      <Silk x={363} y={BOTTOM_HEADER_Y - 45} size={6.5} opacity={0.85}>
        ANALOG IN
      </Silk>
    </g>
  );
}

const StaticBoardMemo = memo(StaticBoard);

/** The reset push button. It only does something while a sketch runs, and says so. */
function ResetButton({ running, onReset }: { running: boolean; onReset(): void }) {
  const { x, y, r } = UNO_LANDMARKS.reset;
  const onKeyDown = (e: KeyboardEvent<SVGGElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onReset();
    }
  };
  return (
    <g>
      <rect x={x - 12} y={y - 12} width={24} height={24} rx={3} fill={METAL} stroke={METAL_EDGE} strokeWidth={1} />
      <g
        // The canvas must not start a pan from here, or the click would be lost.
        data-hit={HIT.ui}
        role="button"
        aria-label="Reset the board: start the sketch again"
        aria-disabled={!running}
        tabIndex={running ? 0 : -1}
        onClick={running ? onReset : undefined}
        onKeyDown={running ? onKeyDown : undefined}
        className="outline-none [&:focus-visible_.focus-ring]:opacity-100"
        style={{ cursor: running ? 'pointer' : 'default' }}
      >
        <title>{running ? 'Reset: start the sketch again' : 'Reset button (works while the simulation runs)'}</title>
        {/* A press target a little bigger than the cap; its outline shows keyboard focus. */}
        <circle cx={x} cy={y} r={r + 4} fill="transparent" stroke="none" />
        <circle
          className="focus-ring opacity-0"
          cx={x}
          cy={y}
          r={r + 3}
          fill="none"
          stroke="#FFFFFF"
          strokeWidth={2}
          style={{ pointerEvents: 'none' }}
        />
        <circle cx={x} cy={y} r={r} fill={running ? '#DC2626' : '#B4534A'} stroke="#7F1D1D" strokeWidth={1.5} />
        <circle cx={x - 2.5} cy={y - 2.5} r={2.5} fill="#FFFFFF" opacity={0.35} style={{ pointerEvents: 'none' }} />
      </g>
      <Silk x={x} y={y + 23} size={6.5} opacity={0.9}>
        RESET
      </Silk>
    </g>
  );
}

export interface UnoBoardProps {
  /** The simulation is running: the ON LED is lit and the reset button works. */
  running: boolean;
  /** Board of the current run, for the L, TX and RX LEDs. */
  built: BuiltCircuit | null;
  /** Ticks once per animation frame while running; only the LEDs follow it. */
  clock: FrameClock;
  onResetBoard(): void;
}

/**
 * The Arduino UNO, drawn from `circuit/uno.ts` with its top-left corner at
 * the canvas origin: PCB, connectors, chip, header holes with their labels,
 * the reset button and the four status LEDs.
 */
function UnoBoard({ running, built, clock, onResetBoard }: UnoBoardProps) {
  return (
    <g>
      <StaticBoardMemo />
      <ResetButton running={running} onReset={onResetBoard} />
      <UnoLeds running={running} built={built} clock={clock} />
    </g>
  );
}

export default memo(UnoBoard);
