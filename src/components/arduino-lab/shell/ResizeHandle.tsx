'use client';

import { useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

interface ResizeHandleProps {
  /**
   * 'column': a vertical bar between two panes that sit side by side (drag left / right).
   * 'row': a horizontal bar between two panes stacked on each other (drag up / down).
   */
  axis: 'column' | 'row';
  /** Current size in pixels of the pane this handle resizes. */
  value: number;
  /** Smallest and largest size the pane may ever have. */
  min: number;
  max: number;
  /** The largest size that fits right now (it depends on the window). Asked only while the handle is being moved. */
  roomNow?(): number;
  /** The pane grows when the handle moves towards the start of the axis (left / up). */
  growsBackwards?: boolean;
  onChange(value: number): void;
  /** What the handle resizes, for screen readers: "Resize the code panel". */
  label: string;
  className?: string;
}

/** Pixels one press of an arrow key moves the handle. */
const KEY_STEP = 24;

/**
 * The bar between two panes. Drag it (mouse, pen or finger) or focus it and
 * use the arrow keys.
 */
export default function ResizeHandle({ axis, value, min, max, roomNow, growsBackwards = false, onChange, label, className }: ResizeHandleProps) {
  const drag = useRef<{ pointerId: number; from: number; value: number } | null>(null);
  const sign = growsBackwards ? -1 : 1;

  function apply(next: number): void {
    const most = Math.max(min, Math.min(max, roomNow ? roomNow() : max));
    const clamped = Math.round(Math.min(most, Math.max(min, next)));
    if (clamped !== value) onChange(clamped);
  }

  const position = (event: ReactPointerEvent<HTMLDivElement>): number => (axis === 'column' ? event.clientX : event.clientY);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, from: position(event), value };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    apply(current.value + sign * (position(event) - current.from));
  }

  function onPointerEnd(event: ReactPointerEvent<HTMLDivElement>): void {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    const back = axis === 'column' ? 'ArrowLeft' : 'ArrowUp';
    const forward = axis === 'column' ? 'ArrowRight' : 'ArrowDown';
    if (event.key !== back && event.key !== forward) return;
    event.preventDefault();
    apply(value + sign * (event.key === forward ? KEY_STEP : -KEY_STEP));
  }

  const column = axis === 'column';
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={column ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(value)}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(Math.max(max, min))}
      title={column ? 'Drag to make the panel wider or narrower' : 'Drag to make the panel taller or shorter'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onKeyDown={onKeyDown}
      style={{ touchAction: 'none' }}
      className={`group relative flex shrink-0 items-center justify-center bg-gray-100 hover:bg-blue-100 focus:outline-none focus-visible:bg-blue-200 ${
        column ? 'w-2 cursor-col-resize' : 'h-2 cursor-row-resize'
      } ${className ?? ''}`}
    >
      {/* The grip: a short darker bar, so the handle reads as something to drag. */}
      <span
        aria-hidden="true"
        className={`rounded-full bg-gray-300 group-hover:bg-blue-500 group-focus-visible:bg-blue-600 ${column ? 'h-8 w-1' : 'h-1 w-8'}`}
      />
    </div>
  );
}
