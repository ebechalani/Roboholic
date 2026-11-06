'use client';

import { memo, useMemo } from 'react';
import type { Part, Wire } from '@/lib/arduino-lab/circuit/types';
import { headerPin } from '@/lib/arduino-lab/circuit/uno';
import { routeWires } from './geometry';
import type { DragOffset, RoutedWire } from './geometry';
import { HIT } from './interaction';

/** Widths, in canvas units (docs/ARDUINO_LAB.md §10). */
const WIRE_WIDTH = 3;
const SELECTED_WIDTH = 4.5;
const UNDERLAY_WIDTH = 5.5;
const HALO_WIDTH = 11;
/** The invisible stroke that makes a thin wire easy to click. */
const PRESS_WIDTH = 16;

/** One wire: halo when selected, white underlay, the coloured wire, its plug in the hole, and the press target. */
function WirePath({ routed, selected, editable }: { routed: RoutedWire; selected: boolean; editable: boolean }) {
  const { wire, d, color, to } = routed;
  const hole = headerPin(wire.pin);
  return (
    <g data-hit={HIT.wire} data-wire={wire.id} style={{ cursor: editable ? 'pointer' : undefined }}>
      {editable && (
        <title>{hole?.label ? `Wire to ${hole.label}: click to select it` : 'Wire: click to select it'}</title>
      )}
      {selected && (
        <path d={d} fill="none" stroke="#2563EB" strokeOpacity={0.35} strokeWidth={HALO_WIDTH} strokeLinecap="round" />
      )}
      <path d={d} fill="none" stroke="#FFFFFF" strokeWidth={selected ? UNDERLAY_WIDTH + 1.5 : UNDERLAY_WIDTH} strokeLinecap="round" />
      <path
        data-wire-path={wire.id}
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={selected ? SELECTED_WIDTH : WIRE_WIDTH}
        strokeLinecap="round"
      />
      {/* The end of the wire sitting in the hole. */}
      <circle cx={to.x} cy={to.y} r={3.4} fill={color} stroke="#FFFFFF" strokeWidth={1} />
      <path
        d={d}
        fill="none"
        stroke="transparent"
        strokeWidth={PRESS_WIDTH}
        strokeLinecap="round"
        style={{ pointerEvents: 'stroke' }}
      />
    </g>
  );
}

export interface WireLayerProps {
  parts: readonly Part[];
  wires: readonly Wire[];
  /** Id of the selected wire, or null. */
  selectedId: string | null;
  /** The part being dragged: its wires follow it. */
  drag: DragOffset | null;
  /** Wires can be selected (false while the simulation runs). */
  editable: boolean;
}

/**
 * Every wire of the circuit, drawn above the board and under the parts. Each
 * wire carries its own white underlay, so where two wires cross the upper
 * one reads as passing over the lower one.
 */
function WireLayer({ parts, wires, selectedId, drag, editable }: WireLayerProps) {
  const routed = useMemo(
    () => routeWires({ parts: parts as Part[], wires: wires as Wire[] }, drag),
    [parts, wires, drag],
  );
  const selected = selectedId === null ? undefined : routed.find((r) => r.wire.id === selectedId);
  return (
    <g>
      {routed.map((r) =>
        r === selected ? null : <WirePath key={r.wire.id} routed={r} selected={false} editable={editable} />,
      )}
      {/* The selected wire last, so it lies on top of the others. */}
      {selected && <WirePath key={selected.wire.id} routed={selected} selected editable={editable} />}
    </g>
  );
}

export default memo(WireLayer);
