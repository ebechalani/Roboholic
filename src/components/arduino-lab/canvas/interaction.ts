/**
 * The decisions behind the canvas's pointer and keyboard handling, as pure
 * functions: what was pressed, what a press starts, when a press has become a
 * drag, when a key belongs to a text field instead. Also the little clock
 * that tells the parts layer to redraw once per animation frame.
 *
 * No React and no DOM types are needed to call these, so they are unit-tested
 * (tests/arduino-lab/ui-canvas.test.tsx).
 */
import { DRAG_THRESHOLD } from './geometry';

// ---------------------------------------------------------------------------
// What was pressed
// ---------------------------------------------------------------------------

/**
 * What a pointer went down on. Elements of the canvas say what they are with
 * a `data-hit` attribute; anything without one is the background.
 *  - 'ui'        a slider or another control that handles the pointer itself
 *  - 'terminal'  the press target of a part's terminal
 *  - 'part'      a part's body
 *  - 'wire'      a wire
 */
export type Hit =
  | { kind: 'ui' }
  | { kind: 'terminal'; partId: string; terminal: string }
  | { kind: 'part'; partId: string }
  | { kind: 'wire'; wireId: string }
  | { kind: 'background' };

/** `data-hit` values, shared by the components that set them and `hitOf` that reads them. */
export const HIT = { ui: 'ui', terminal: 'terminal', part: 'part', wire: 'wire' } as const;

interface ElementLike {
  closest?(selector: string): ElementLike | null;
  getAttribute?(name: string): string | null;
}

/** Work out what an event target is, from the nearest ancestor that carries `data-hit`. */
export function hitOf(target: unknown): Hit {
  const el = target as ElementLike | null;
  if (!el || typeof el !== 'object' || typeof el.closest !== 'function') return { kind: 'background' };
  const node = el.closest('[data-hit]');
  if (!node || typeof node.getAttribute !== 'function') return { kind: 'background' };
  const attr = (name: string) => node.getAttribute?.(name) ?? '';
  switch (attr('data-hit')) {
    case HIT.ui:
      return { kind: 'ui' };
    case HIT.terminal: {
      const partId = attr('data-part');
      const terminal = attr('data-terminal');
      return partId && terminal ? { kind: 'terminal', partId, terminal } : { kind: 'background' };
    }
    case HIT.part: {
      const partId = attr('data-part');
      return partId ? { kind: 'part', partId } : { kind: 'background' };
    }
    case HIT.wire: {
      const wireId = attr('data-wire');
      return wireId ? { kind: 'wire', wireId } : { kind: 'background' };
    }
    default:
      return { kind: 'background' };
  }
}

/**
 * What a press starts.
 *  - 'none'  the canvas leaves the pointer alone (a slider; a part's body
 *            while the simulation runs, which belongs to the part's drawing)
 *  - 'pan'   drag the viewport (a click selects the wire under it, or clears the selection)
 *  - 'move'  drag a part (a click selects it)
 *  - 'wire'  start a wire from a terminal
 */
export type PressAction = 'none' | 'pan' | 'move' | 'wire';

/** Decide what a press on `hit` starts. While running the circuit is locked: nothing moves, nothing is wired. */
export function pressAction(hit: Hit, running: boolean): PressAction {
  switch (hit.kind) {
    case 'ui':
      return 'none';
    case 'terminal':
      return running ? 'none' : 'wire';
    case 'part':
      return running ? 'none' : 'move';
    case 'wire':
    case 'background':
      return 'pan';
  }
}

/** True once a press has moved far enough (in screen pixels) to be a drag rather than a click. */
export function exceedsDragThreshold(dx: number, dy: number, threshold: number = DRAG_THRESHOLD): boolean {
  return dx * dx + dy * dy > threshold * threshold;
}

// ---------------------------------------------------------------------------
// Keyboard
// ---------------------------------------------------------------------------

interface TypingTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?(selector: string): unknown;
}

/**
 * True when a key event belongs to something the student is typing in: an
 * input, a textarea, a select, or an editable element such as the code
 * editor. The canvas's shortcuts (Delete, Escape) must ignore those.
 */
export function isTypingTarget(target: unknown): boolean {
  const el = target as TypingTargetLike | null;
  if (!el || typeof el !== 'object') return false;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable === true) return true;
  if (typeof el.closest === 'function') {
    try {
      return Boolean(el.closest('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'));
    } catch {
      return false;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

/** A slider value as text: whole numbers plain, half steps with the decimals the step needs. */
export function formatControlValue(value: number, step: number = 1): string {
  if (!Number.isFinite(value)) return '0';
  const text = String(step);
  const dot = text.indexOf('.');
  const decimals = dot < 0 ? 0 : Math.min(3, text.length - dot - 1);
  return value.toFixed(decimals);
}

/** The position of a range control: the stored value if it is a usable number, else the default, kept inside the limits. */
export function rangePosition(
  control: { min: number; max: number; default: number },
  value: number | boolean | undefined,
): number {
  const v = typeof value === 'number' && Number.isFinite(value) ? value : control.default;
  return Math.min(control.max, Math.max(control.min, v));
}

// ---------------------------------------------------------------------------
// Frame clock
// ---------------------------------------------------------------------------

/**
 * Tells the parts that draw live state to redraw. The canvas ticks it once
 * per animation frame while the simulation runs; only the components that
 * subscribe re-render, so the board, the wires and the grid stay still.
 */
export interface FrameClock {
  /** Register a listener; returns the function that removes it. */
  subscribe(listener: () => void): () => void;
  /** Number of the current frame (grows by one per tick). */
  frame(): number;
  /** Start a new frame and tell every listener. */
  tick(): void;
}

/** Create a frame clock at frame 0. */
export function createFrameClock(): FrameClock {
  const listeners = new Set<() => void>();
  let frame = 0;
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    frame: () => frame,
    tick() {
      // Wrapping keeps the number a small integer however long a sketch runs.
      frame = frame >= 0x3fffffff ? 1 : frame + 1;
      for (const listener of listeners) listener();
    },
  };
}
