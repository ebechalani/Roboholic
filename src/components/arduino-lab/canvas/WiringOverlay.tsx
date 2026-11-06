'use client';

import { memo } from 'react';
import { WIRABLE_PINS, headerPin } from '@/lib/arduino-lab/circuit/uno';
import type { TerminalNeed } from '@/lib/arduino-lab/circuit/types';
import { holePosition, holeSuits, netColor, wirePath } from './geometry';
import type { Point } from './geometry';

const FONT = 'ui-sans-serif, system-ui, sans-serif';

/**
 * The marks on the holes while a wire is being drawn: every hole that can
 * take a wire gets a thin ring, the holes that suit this terminal a bigger,
 * filled, pulsing one (size and fill as well as colour).
 */
function HoleMarks({ need }: { need: TerminalNeed }) {
  return (
    <g>
      {WIRABLE_PINS.filter((hole) => !holeSuits(need, hole)).map((hole) => (
        <circle
          key={hole.id}
          data-hole-mark="faint"
          cx={hole.x}
          cy={hole.y}
          r={6.5}
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity={0.55}
          strokeWidth={1.4}
        />
      ))}
      <g className="animate-pulse">
        {WIRABLE_PINS.filter((hole) => holeSuits(need, hole)).map((hole) => (
          <circle
            key={hole.id}
            data-hole-mark="strong"
            cx={hole.x}
            cy={hole.y}
            r={8.5}
            fill="#4ADE80"
            fillOpacity={0.45}
            stroke="#BBF7D0"
            strokeWidth={2}
          />
        ))}
      </g>
    </g>
  );
}

const HoleMarksMemo = memo(HoleMarks);

export interface WiringOverlayProps {
  /** The terminal the wire starts from, in canvas units. */
  from: Point;
  /** Where the pointer is, in canvas units. */
  to: Point;
  /** What the terminal needs, to mark the holes that suit it. */
  need: TerminalNeed;
  /** Hole the pointer is on (the wire would land there), or null. */
  hover: string | null;
}

/**
 * Drawn on top of everything while a wire is being made: the marks on the
 * holes, the preview wire following the pointer, and the name of the hole
 * the wire would land on. It never takes pointer events: holes are found by
 * position, not by what is under the pointer.
 */
function WiringOverlay({ from, to, need, hover }: WiringOverlayProps) {
  const hole = hover ? headerPin(hover) : undefined;
  const end = hole ? holePosition(hole) : to;
  // Nothing to preview until the pointer has left the terminal.
  const showWire = Math.hypot(end.x - from.x, end.y - from.y) > 3;
  const color = hole ? netColor(hole.net) : '#2563EB';
  const name = hole ? hole.label || hole.id : '';
  const nameWidth = Math.max(22, name.length * 6.2 + 12);
  const nameY = hole && hole.edge === 'bottom' ? hole.y + 14 : (hole?.y ?? 0) - 30;

  return (
    <g style={{ pointerEvents: 'none' }}>
      <HoleMarksMemo need={need} />
      {showWire && (
        <>
          <path d={wirePath(from, end)} fill="none" stroke="#FFFFFF" strokeWidth={5.5} strokeLinecap="round" />
          <path
            data-wire-preview="true"
            d={wirePath(from, end)}
            fill="none"
            stroke={color}
            strokeWidth={3}
            strokeLinecap="round"
            strokeDasharray={hole ? undefined : '7 6'}
          />
        </>
      )}
      {hole && (
        <g>
          <circle cx={hole.x} cy={hole.y} r={10.5} fill="none" stroke="#FFFFFF" strokeWidth={4} />
          <circle cx={hole.x} cy={hole.y} r={10.5} fill="none" stroke="#2563EB" strokeWidth={2.2} />
          <rect x={hole.x - nameWidth / 2} y={nameY} width={nameWidth} height={16} rx={8} fill="#0F2044" />
          <text
            x={hole.x}
            y={nameY + 11.5}
            fontSize={10}
            fontFamily={FONT}
            fontWeight={700}
            textAnchor="middle"
            fill="#FFFFFF"
            style={{ userSelect: 'none' }}
          >
            {name}
          </text>
        </g>
      )}
    </g>
  );
}

export default memo(WiringOverlay);
