'use client';

import { memo, useMemo } from 'react';
import type { BuiltCircuit, CircuitIssue, Part, PartValues, Wire } from '@/lib/arduino-lab/circuit/types';
import type { DragOffset } from './geometry';
import type { FrameClock } from './interaction';
import PartFrame, { WIRED_SEPARATOR } from './PartFrame';
import { useFrame } from './useFrame';

const NO_ISSUES: readonly CircuitIssue[] = [];

export interface PartsLayerProps {
  parts: readonly Part[];
  wires: readonly Wire[];
  issues: readonly CircuitIssue[];
  values: Readonly<Record<string, PartValues>>;
  /** Id of the selected part, or null. */
  selectedId: string | null;
  running: boolean;
  built: BuiltCircuit | null;
  /** Ticks once per animation frame while running. */
  clock: FrameClock;
  /** The part being dragged, with how far. */
  drag: DragOffset | null;
  /** Part and terminal a wire is being drawn from. */
  wiringPartId: string | null;
  wiringTerminal: string | null;
  onControl(partId: string, key: string, value: number | boolean): void;
}

/**
 * Every part of the circuit. This is the one layer that follows the frame
 * clock: while the simulation runs it re-renders each frame, and hands the
 * frame number only to the parts that are live, so a part that does nothing
 * (and everything else on the canvas) is left alone.
 */
function PartsLayer({
  parts,
  wires,
  issues,
  values,
  selectedId,
  running,
  built,
  clock,
  drag,
  wiringPartId,
  wiringTerminal,
  onControl,
}: PartsLayerProps) {
  const frame = useFrame(clock);

  const issuesByPart = useMemo(() => {
    const map = new Map<string, CircuitIssue[]>();
    for (const issue of issues) {
      if (!issue.partId) continue;
      const list = map.get(issue.partId);
      if (list) list.push(issue);
      else map.set(issue.partId, [issue]);
    }
    return map;
  }, [issues]);

  /** Part id -> its wired terminal ids as one string, which stays equal (and so skips a redraw) while nothing changed. */
  const wiredByPart = useMemo(() => {
    const lists = new Map<string, string[]>();
    for (const wire of wires) {
      const list = lists.get(wire.part);
      if (list) list.push(wire.terminal);
      else lists.set(wire.part, [wire.terminal]);
    }
    const keys = new Map<string, string>();
    for (const [id, list] of lists) keys.set(id, list.sort().join(WIRED_SEPARATOR));
    return keys;
  }, [wires]);

  return (
    <g>
      {parts.map((part) => {
        const builtPart = running && built ? built.parts.get(part.id) : undefined;
        const live = builtPart !== undefined && builtPart.working && builtPart.runtime !== null;
        const dragged = drag !== null && drag.id === part.id;
        return (
          <PartFrame
            key={part.id}
            part={part}
            values={values[part.id]}
            issues={issuesByPart.get(part.id) ?? NO_ISSUES}
            selected={selectedId === part.id}
            running={running}
            builtPart={builtPart}
            tick={live ? frame : 0}
            dx={dragged ? drag.dx : 0}
            dy={dragged ? drag.dy : 0}
            wiredKey={wiredByPart.get(part.id) ?? ''}
            wiringTerminal={wiringPartId === part.id ? wiringTerminal : null}
            onControl={onControl}
          />
        );
      })}
    </g>
  );
}

export default memo(PartsLayer);
