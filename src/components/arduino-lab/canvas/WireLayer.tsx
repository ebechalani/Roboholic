'use client';

import { memo, useMemo } from 'react';
import type { Part, Wire } from '@/lib/arduino-lab/circuit/types';
import { POWER_NETS } from '@/lib/arduino-lab/circuit/types';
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

/** Tidy power wires: a short stub from the pin and a tag naming the net. Ground stubs are longer, so neighbouring tags never touch. */
const STUB_POWER = 12;
const STUB_GROUND = 28;
const TAG_HEIGHT = 11;
const TAG_FONT = 7;
const TAG_CHAR = 4.4;

/** What a tidy stub says: '5V', '3.3V', 'GND', 'VIN'. */
function netTag(net: string): string {
  return net === '3V3' ? '3.3V' : net;
}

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

/**
 * A power wire drawn tidily: a short stub hanging from the pin and a small
 * tag with the net's name, instead of a long wire to the 5V or GND hole.
 * Selecting it shows the full wire, so a student can still see where it goes.
 */
function PowerStub({ routed, net, editable }: { routed: RoutedWire; net: string; editable: boolean }) {
  const { wire, from, color } = routed;
  const label = netTag(net);
  const stub = net === 'GND' ? STUB_GROUND : STUB_POWER;
  const width = label.length * TAG_CHAR + 6;
  const top = from.y + stub;
  return (
    <g data-hit={HIT.wire} data-wire={wire.id} style={{ cursor: editable ? 'pointer' : undefined }}>
      {editable && <title>{`Wire to ${label}: click to select it`}</title>}
      <line x1={from.x} y1={from.y} x2={from.x} y2={top} stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" />
      <line x1={from.x} y1={from.y} x2={from.x} y2={top} stroke={color} strokeWidth={2} strokeLinecap="round" />
      <rect x={from.x - width / 2} y={top} width={width} height={TAG_HEIGHT} rx={3} fill={color} stroke="#FFFFFF" strokeWidth={1} />
      <text
        x={from.x}
        y={top + TAG_HEIGHT / 2 + 2.5}
        fontSize={TAG_FONT}
        fontWeight={700}
        fontFamily="ui-sans-serif, system-ui, sans-serif"
        textAnchor="middle"
        fill="#FFFFFF"
        style={{ userSelect: 'none', pointerEvents: 'none' }}
      >
        {label}
      </text>
      {/* A generous press target around the stub and its tag. */}
      <rect
        x={from.x - Math.max(width, PRESS_WIDTH) / 2}
        y={from.y - 2}
        width={Math.max(width, PRESS_WIDTH)}
        height={stub + TAG_HEIGHT + 4}
        fill="transparent"
        style={{ pointerEvents: 'fill' }}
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
  /** Draw wires to 5V, 3.3V, GND and VIN as short tagged stubs. The selected wire is always drawn in full. */
  tidyPower?: boolean;
}

/** The power net a wire ends on, or null for an I/O pin. */
function powerNetOf(wire: Wire): string | null {
  const net = headerPin(wire.pin)?.net ?? null;
  return net && (POWER_NETS as readonly string[]).includes(net) ? net : null;
}

/**
 * Every wire of the circuit, drawn above the board and under the parts. Each
 * wire carries its own white underlay, so where two wires cross the upper
 * one reads as passing over the lower one.
 */
function WireLayer({ parts, wires, selectedId, drag, editable, tidyPower = false }: WireLayerProps) {
  const routed = useMemo(
    () => routeWires({ parts: parts as Part[], wires: wires as Wire[] }, drag),
    [parts, wires, drag],
  );
  const selected = selectedId === null ? undefined : routed.find((r) => r.wire.id === selectedId);
  return (
    <g>
      {routed.map((r) => {
        if (r === selected) return null;
        const net = tidyPower ? powerNetOf(r.wire) : null;
        return net ? (
          <PowerStub key={r.wire.id} routed={r} net={net} editable={editable} />
        ) : (
          <WirePath key={r.wire.id} routed={r} selected={false} editable={editable} />
        );
      })}
      {/* The selected wire last, so it lies on top of the others. */}
      {selected && <WirePath key={selected.wire.id} routed={selected} selected editable={editable} />}
    </g>
  );
}

export default memo(WireLayer);
