/**
 * Geometry of the circuit canvas, as pure functions: where terminals and
 * holes are, how a wire bends, which holes suit a terminal, how the viewport
 * pans, zooms and fits. Nothing here touches React or the DOM, so all of it
 * is unit-tested (tests/arduino-lab/ui-canvas.test.tsx).
 *
 * Two coordinate systems are used:
 *  - canvas units: the UNO's top-left corner is (0, 0); parts, terminals,
 *    holes and wires are all placed in these;
 *  - screen pixels: measured from the top-left corner of the <svg>.
 * A `Viewport` maps one to the other: `screen = canvas * k + (x, y)`.
 */
import { effectiveProps } from '@/lib/arduino-lab/circuit/build';
import { partModule } from '@/lib/arduino-lab/circuit/catalog';
import { TERMINAL_STUB } from '@/lib/arduino-lab/circuit/layout';
import { UNO_LANDMARKS, UNO_SIZE, WIRABLE_PINS, headerPin } from '@/lib/arduino-lab/circuit/uno';
import { netToPin } from '@/lib/arduino-lab/circuit/types';
import type {
  Circuit,
  HeaderPin,
  NetId,
  Part,
  PartModule,
  TerminalDef,
  TerminalNeed,
  Wire,
} from '@/lib/arduino-lab/circuit/types';

// ---------------------------------------------------------------------------
// Basic shapes and tuning constants
// ---------------------------------------------------------------------------

/** A point, in canvas units or in screen pixels (each function says which). */
export interface Point {
  x: number;
  y: number;
}

/** An axis-aligned box. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Pan and zoom of the canvas: `screen = canvas * k + (x, y)`. */
export interface Viewport {
  x: number;
  y: number;
  k: number;
}

/** The viewport before anything has been measured: no pan, no zoom. */
export const IDENTITY_VIEW: Viewport = { x: 0, y: 0, k: 1 };

/** Zoom limits (docs/ARDUINO_LAB.md §10). */
export const MIN_ZOOM = 0.3;
export const MAX_ZOOM = 3;
/** How much one press of a zoom button changes the zoom. */
export const ZOOM_STEP = 1.25;
/** "Fit" never zooms in further than this, so a lone UNO does not fill the screen. */
export const FIT_MAX_ZOOM = 1.5;
/** Free space kept around the circuit by "fit", in screen pixels. */
export const FIT_PADDING = 36;

/** A press that moves less than this many screen pixels is a click, not a drag. */
export const DRAG_THRESHOLD = 4;
/** The same for a finger, which never holds perfectly still. */
export const TOUCH_DRAG_THRESHOLD = 8;

/** Radius of the press target around a terminal, in canvas units. */
export const TERMINAL_HIT_RADIUS = 8;
/** How close to a hole (canvas units) a click or a released wire has to be to count as that hole. */
export const HOLE_SNAP_RADIUS = 12;

/** Body size used for a part whose type this version does not know. */
export const UNKNOWN_PART_SIZE = { w: 60, h: 60 } as const;
/** Room above a body for the part's name. */
export const LABEL_ROOM = 18;
/** Size of one range slider, stacked above the name. */
export const SLIDER_WIDTH = 120;
export const SLIDER_HEIGHT = 30;

/** Finds the module of a part type; the tests pass their own to stay independent of the catalogue. */
export type ModuleLookup = (type: string) => PartModule | undefined;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** One decimal is plenty for a path and keeps the markup short and stable. */
const n = (v: number) => String(Math.round(v * 10) / 10);

// ---------------------------------------------------------------------------
// Viewport
// ---------------------------------------------------------------------------

/** Keep a zoom factor inside the allowed range. */
export function clampZoom(k: number): number {
  if (!Number.isFinite(k)) return 1;
  return clamp(k, MIN_ZOOM, MAX_ZOOM);
}

/**
 * Convert a pointer position (client coordinates, as pointer events report
 * them) to canvas units. `origin` is the <svg>'s bounding box. This is the
 * ONE place that conversion happens: every interaction goes through it.
 */
export function clientToCanvas(
  clientX: number,
  clientY: number,
  origin: { left: number; top: number },
  view: Viewport,
): Point {
  return {
    x: (clientX - origin.left - view.x) / view.k,
    y: (clientY - origin.top - view.y) / view.k,
  };
}

/** Where a canvas point is drawn, in screen pixels. */
export function canvasToScreen(p: Point, view: Viewport): Point {
  return { x: p.x * view.k + view.x, y: p.y * view.k + view.y };
}

/** Move the viewport by a distance in screen pixels. */
export function panBy(view: Viewport, dx: number, dy: number): Viewport {
  return { x: view.x + dx, y: view.y + dy, k: view.k };
}

/**
 * Zoom by `factor` while keeping the canvas point under the screen position
 * (sx, sy) exactly where it is. At a zoom limit the viewport does not move.
 */
export function zoomAbout(view: Viewport, sx: number, sy: number, factor: number): Viewport {
  const k = clampZoom(view.k * factor);
  if (k === view.k) return view;
  const ratio = k / view.k;
  return { x: sx - (sx - view.x) * ratio, y: sy - (sy - view.y) * ratio, k };
}

/**
 * Zoom factor for one wheel event. Rolling away from you zooms in. A
 * trackpad pinch arrives as a wheel event with ctrlKey set and small deltas,
 * so it is made more sensitive; a mouse that reports lines instead of pixels
 * (deltaMode 1) is scaled up. One event never changes the zoom by more than 2x.
 */
export function wheelZoomFactor(deltaY: number, deltaMode = 0, pinch = false): number {
  const pixels = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  const factor = Math.exp(-pixels * (pinch ? 0.01 : 0.0015));
  return clamp(factor, 0.5, 2);
}

/**
 * The viewport after a two-finger pinch that started at screen points
 * (a0, b0) with viewport `start` and has moved to (a1, b1): the canvas point
 * that was between the fingers stays between them, and the zoom follows
 * their distance.
 */
export function pinchView(start: Viewport, a0: Point, b0: Point, a1: Point, b1: Point): Viewport {
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y);
  const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
  const k = d0 > 0 ? clampZoom((start.k * d1) / d0) : start.k;
  const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
  const m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
  const ratio = k / start.k;
  return { x: m1.x - (m0.x - start.x) * ratio, y: m1.y - (m0.y - start.y) * ratio, k };
}

/** The `transform` attribute of the viewport group. */
export function viewTransform(view: Viewport): string {
  return `translate(${n(view.x)} ${n(view.y)}) scale(${Math.round(view.k * 10000) / 10000})`;
}

// ---------------------------------------------------------------------------
// Parts and terminals
// ---------------------------------------------------------------------------

/** Body size of a part; a type this version does not know gets a plain square. */
export function partSize(part: Part, lookup: ModuleLookup = partModule): { w: number; h: number } {
  return lookup(part.type)?.def.size ?? UNKNOWN_PART_SIZE;
}

/**
 * The terminals of a part with its current settings. Empty for an unknown
 * type, and for a module whose `terminals` throws (a part must never take
 * the canvas down with it).
 */
export function partTerminals(part: Part, lookup: ModuleLookup = partModule): TerminalDef[] {
  const partMod = lookup(part.type);
  if (!partMod) return [];
  try {
    return partMod.def.terminals(effectiveProps(partMod.def, part));
  } catch (err) {
    console.error(`terminals of part '${part.type}' could not be listed`, err);
    return [];
  }
}

/** Where a terminal is on the canvas: the tip of its pin, where a wire attaches. */
export function terminalPosition(part: Pick<Part, 'x' | 'y'>, terminal: Pick<TerminalDef, 'x' | 'y'>): Point {
  return { x: part.x + terminal.x, y: part.y + terminal.y };
}

/** A terminal with its place on the canvas. */
export interface PlacedTerminal {
  def: TerminalDef;
  x: number;
  y: number;
}

/** Every terminal of a part with its position on the canvas. */
export function terminalPositions(part: Part, lookup: ModuleLookup = partModule): PlacedTerminal[] {
  return partTerminals(part, lookup).map((def) => ({ def, ...terminalPosition(part, def) }));
}

/**
 * Where the wire of terminal `terminalId` leaves the part. A terminal the
 * part does not have (an unknown part type, or settings that changed) is
 * placed under the middle of the body, so its wire is still drawn.
 */
export function wireStart(part: Part, terminalId: string, lookup: ModuleLookup = partModule): Point {
  const def = partTerminals(part, lookup).find((t) => t.id === terminalId);
  if (def) return terminalPosition(part, def);
  const size = partSize(part, lookup);
  return { x: part.x + size.w / 2, y: part.y + size.h + TERMINAL_STUB };
}

/**
 * Break a name into lines of at most `maxChars` characters for a body
 * without a drawing of its own: at spaces where it can, and with an
 * ellipsis when the name does not fit in `maxLines`.
 */
export function wrapLabel(text: string, maxChars: number, maxLines = 3): string[] {
  const width = Math.max(1, Math.floor(maxChars));
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let rest = word;
    // A word longer than a line is cut where the line ends.
    while (rest.length > width) {
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    if (!line) line = rest;
    else if (line.length + 1 + rest.length <= width) line = `${line} ${rest}`;
    else {
      lines.push(line);
      line = rest;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  const last = kept[maxLines - 1];
  kept[maxLines - 1] = `${last.slice(0, Math.max(0, width - 1))}…`;
  return kept;
}

/** Centre of a header hole on the canvas (the UNO's corner is the origin). */
export function holePosition(hole: Pick<HeaderPin, 'x' | 'y'>): Point {
  return { x: hole.x, y: hole.y };
}

// ---------------------------------------------------------------------------
// Wires
// ---------------------------------------------------------------------------

/**
 * How far the control points of a wire sit from its ends: half the height
 * the wire has to cover, but never so little that the wire leaves at an
 * angle, nor so much that it balloons.
 */
function wireSlack(from: Point, to: Point): number {
  return clamp(Math.abs(to.y - from.y) * 0.5, 28, 150);
}

/**
 * The two control points of a wire from a terminal to a hole. The wire
 * always leaves the terminal straight down. It arrives at the hole
 * vertically: from above when the terminal is above the hole (the usual
 * case, parts sit above the board, for the top header and the bottom one
 * alike), and from below, in a U, when the part sits lower than the hole.
 */
export function wireControls(from: Point, to: Point): { c1: Point; c2: Point } {
  const slack = wireSlack(from, to);
  const fromAbove = from.y <= to.y;
  return {
    c1: { x: from.x, y: from.y + slack },
    c2: { x: to.x, y: fromAbove ? to.y - slack : to.y + slack },
  };
}

/** SVG path of a wire from a terminal (`from`) to a hole (`to`), both in canvas units. */
export function wirePath(from: Point, to: Point): string {
  const { c1, c2 } = wireControls(from, to);
  return `M${n(from.x)} ${n(from.y)} C${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${n(to.x)} ${n(to.y)}`;
}

/** Colours of the power nets. */
export const POWER_WIRE_COLORS: Readonly<Record<string, string>> = {
  '5V': '#E11D48',
  '3V3': '#F97316',
  GND: '#111827',
  VIN: '#7C2D12',
};
/** Colours the I/O nets take turns with. */
export const IO_WIRE_COLORS: readonly string[] = [
  '#2563EB',
  '#16A34A',
  '#EAB308',
  '#9333EA',
  '#0891B2',
  '#DB2777',
  '#EA580C',
];
/** Colour of a wire that ends on a hole without a net. */
export const NEUTRAL_WIRE_COLOR = '#64748B';

/** The colour of a wire on a net: fixed for power, and for I/O always the same colour for the same pin. */
export function netColor(net: NetId | null | undefined): string {
  if (!net) return NEUTRAL_WIRE_COLOR;
  const power = POWER_WIRE_COLORS[net];
  if (power) return power;
  const pin = netToPin(net);
  return pin === null ? NEUTRAL_WIRE_COLOR : IO_WIRE_COLORS[pin % IO_WIRE_COLORS.length];
}

/** The colour a wire is drawn in: its own if the student chose one, else its net's. */
export function wireColor(wire: Pick<Wire, 'pin' | 'color'>): string {
  if (wire.color) return wire.color;
  return netColor(headerPin(wire.pin)?.net);
}

/** A part being dragged: it, and its wires, are drawn moved by (dx, dy) canvas units. */
export interface DragOffset {
  id: string;
  dx: number;
  dy: number;
}

/** A wire ready to draw. */
export interface RoutedWire {
  wire: Wire;
  /** Terminal end. */
  from: Point;
  /** Hole end. */
  to: Point;
  /** SVG path. */
  d: string;
  color: string;
}

/**
 * Work out every wire of a circuit: its ends, its path, its colour. A wire
 * whose part or hole does not exist is left out instead of being guessed.
 */
export function routeWires(
  circuit: Pick<Circuit, 'parts' | 'wires'>,
  drag: DragOffset | null = null,
  lookup: ModuleLookup = partModule,
): RoutedWire[] {
  const parts = new Map<string, Part>();
  for (const part of circuit.parts) {
    parts.set(part.id, drag && drag.id === part.id ? { ...part, x: part.x + drag.dx, y: part.y + drag.dy } : part);
  }
  /** Terminal positions of each part, listed once however many wires it has. */
  const placed = new Map<string, PlacedTerminal[]>();
  const out: RoutedWire[] = [];
  for (const wire of circuit.wires) {
    const part = parts.get(wire.part);
    const hole = headerPin(wire.pin);
    if (!part || !hole) continue;
    let terminals = placed.get(part.id);
    if (!terminals) {
      terminals = terminalPositions(part, lookup);
      placed.set(part.id, terminals);
    }
    const terminal = terminals.find((t) => t.def.id === wire.terminal);
    const from = terminal ? { x: terminal.x, y: terminal.y } : wireStart(part, wire.terminal, lookup);
    const to = holePosition(hole);
    out.push({ wire, from, to, d: wirePath(from, to), color: wireColor(wire) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Holes
// ---------------------------------------------------------------------------

/**
 * True when a hole is the natural place for a terminal with this need:
 * analog → A0–A5, power → 5V, ground → the three GNDs, sda → A4 and SDA,
 * scl → A5 and SCL, digital and pwm → every numbered pin. (A wire may still
 * go anywhere; the wiring check then explains what is wrong.)
 */
export function holeSuits(need: TerminalNeed, hole: HeaderPin): boolean {
  if (hole.net === null) return false;
  /** A numbered pin, printed with its own name (not the SDA / SCL copies of A4 / A5). */
  const numbered = netToPin(hole.net) !== null && hole.id === hole.net;
  switch (need) {
    case 'analog':
      return numbered && hole.net.startsWith('A');
    case 'power':
      return hole.net === '5V';
    case 'ground':
      return hole.net === 'GND';
    case 'sda':
      return hole.net === 'A4';
    case 'scl':
      return hole.net === 'A5';
    case 'digital':
    case 'pwm':
      return numbered;
    default:
      return false;
  }
}

/** The holes that suit a terminal need, in board order. */
export function suitableHoles(need: TerminalNeed, holes: readonly HeaderPin[] = WIRABLE_PINS): HeaderPin[] {
  return holes.filter((hole) => holeSuits(need, hole));
}

/** The hole nearest to a canvas point, if one is within `radius`. Only holes that can take a wire by default. */
export function nearestHole(
  p: Point,
  radius: number = HOLE_SNAP_RADIUS,
  holes: readonly HeaderPin[] = WIRABLE_PINS,
): HeaderPin | null {
  let best: HeaderPin | null = null;
  let bestDistance = radius * radius;
  for (const hole of holes) {
    const dx = hole.x - p.x;
    const dy = hole.y - p.y;
    const distance = dx * dx + dy * dy;
    if (distance <= bestDistance) {
      best = hole;
      bestDistance = distance;
    }
  }
  return best;
}

/** What a hole is, in words, for its tooltip. */
export function holeTitle(hole: HeaderPin): string {
  if (hole.net === null) return hole.label ? `${hole.label} (wires cannot go here)` : 'Not used (wires cannot go here)';
  if (hole.id === 'SDA') return 'SDA (the same pin as A4)';
  if (hole.id === 'SCL') return 'SCL (the same pin as A5)';
  switch (hole.net) {
    case '5V':
      return '5V power';
    case '3V3':
      return '3.3V power';
    case 'GND':
      return 'GND (ground)';
    case 'VIN':
      return 'VIN (power in)';
    case 'D0':
      return 'Pin 0 (RX, also used by Serial)';
    case 'D1':
      return 'Pin 1 (TX, also used by Serial)';
    default:
      break;
  }
  if (hole.net.startsWith('A')) return `Pin ${hole.net} (analog)`;
  return hole.pwm ? `Pin ${hole.net.slice(1)} (~ can do analogWrite)` : `Pin ${hole.net.slice(1)}`;
}

// ---------------------------------------------------------------------------
// Bounds and fit
// ---------------------------------------------------------------------------

/** The UNO with its USB socket and barrel jack, which stick out on the left. */
export function boardBounds(): Rect {
  const left = Math.min(0, UNO_LANDMARKS.usb.x, UNO_LANDMARKS.jack.x);
  return { x: left, y: 0, w: UNO_SIZE.w - left, h: UNO_SIZE.h };
}

/** The smallest box around two boxes. */
export function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/**
 * Everything the canvas draws for a part: its body, the pins under it, its
 * name above it and the sliders stacked above the name while it runs.
 */
export function partBounds(part: Part, lookup: ModuleLookup = partModule): Rect {
  const def = lookup(part.type)?.def;
  const size = def?.size ?? UNKNOWN_PART_SIZE;
  const sliders = def ? def.controls.filter((c) => c.kind === 'range').length : 0;
  const width = sliders > 0 ? Math.max(size.w, SLIDER_WIDTH) : size.w;
  const top = LABEL_ROOM + sliders * SLIDER_HEIGHT;
  return {
    x: part.x + (size.w - width) / 2,
    y: part.y - top,
    w: width,
    h: top + size.h + TERMINAL_STUB,
  };
}

/** The box around the whole circuit: the board and every part. */
export function circuitBounds(circuit: Pick<Circuit, 'parts'>, lookup: ModuleLookup = partModule): Rect {
  let box = boardBounds();
  for (const part of circuit.parts) {
    if (!Number.isFinite(part.x) || !Number.isFinite(part.y)) continue;
    box = unionRect(box, partBounds(part, lookup));
  }
  return box;
}

/**
 * The viewport that shows `bounds` whole and centred in a canvas of
 * `width` × `height` screen pixels. Before the canvas has a size there is
 * nothing to fit to, and the identity viewport is returned.
 */
export function fitViewport(bounds: Rect, width: number, height: number, padding: number = FIT_PADDING): Viewport {
  if (!(width > 0) || !(height > 0) || !(bounds.w > 0) || !(bounds.h > 0)) return IDENTITY_VIEW;
  // On a very small canvas the padding gives way before the circuit does.
  const pad = Math.min(padding, width / 8, height / 8);
  const k = clamp(Math.min((width - 2 * pad) / bounds.w, (height - 2 * pad) / bounds.h), MIN_ZOOM, FIT_MAX_ZOOM);
  return {
    x: (width - bounds.w * k) / 2 - bounds.x * k,
    y: (height - bounds.h * k) / 2 - bounds.y * k,
    k,
  };
}
