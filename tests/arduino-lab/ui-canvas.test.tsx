/**
 * The circuit canvas (docs/ARDUINO_LAB.md §10, "Canvas").
 *
 * Its geometry and its interaction decisions are pure functions and are
 * tested as such. The component itself is rendered to static markup: there
 * is no DOM here, so effects, pointer events and the animation loop do not
 * run and are not covered by these tests.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CircuitCanvas from '@/components/arduino-lab/CircuitCanvas';
import type { CircuitCanvasProps } from '@/components/arduino-lab/types';
import {
  FIT_MAX_ZOOM,
  HOLE_SNAP_RADIUS,
  IDENTITY_VIEW,
  IO_WIRE_COLORS,
  LABEL_ROOM,
  MAX_ZOOM,
  MIN_ZOOM,
  SLIDER_HEIGHT,
  SLIDER_WIDTH,
  UNKNOWN_PART_SIZE,
  boardBounds,
  canvasToScreen,
  circuitBounds,
  clampZoom,
  clientToCanvas,
  fitViewport,
  holePosition,
  holeSuits,
  holeTitle,
  nearestHole,
  netColor,
  panBy,
  partBounds,
  partSize,
  partTerminals,
  pinchView,
  routeWires,
  suitableHoles,
  terminalPosition,
  terminalPositions,
  unionRect,
  viewTransform,
  wheelZoomFactor,
  wireColor,
  wireControls,
  wirePath,
  wireStart,
  wrapLabel,
  zoomAbout,
} from '@/components/arduino-lab/canvas/geometry';
import type { Viewport } from '@/components/arduino-lab/canvas/geometry';
import {
  createFrameClock,
  exceedsDragThreshold,
  formatControlValue,
  hitOf,
  isTypingTarget,
  pressAction,
  rangePosition,
} from '@/components/arduino-lab/canvas/interaction';
import { buildCircuit } from '@/lib/arduino-lab/circuit/build';
import { PART_MODULES } from '@/lib/arduino-lab/circuit/catalog';
import { TERMINAL_STUB, rowTerminals } from '@/lib/arduino-lab/circuit/layout';
import {
  BOTTOM_HEADER_Y,
  TOP_HEADER_Y,
  UNO_HEADER_PINS,
  UNO_SIZE,
  WIRABLE_PINS,
  headerPin,
} from '@/lib/arduino-lab/circuit/uno';
import { IO_NETS } from '@/lib/arduino-lab/circuit/types';
import type {
  Circuit,
  ControlDef,
  HeaderPin,
  Part,
  PartModule,
  TerminalDef,
  TerminalNeed,
  Wire,
} from '@/lib/arduino-lab/circuit/types';
import { VirtualClock } from '@/lib/arduino-lab/engine/runtime/clock';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A part module made for these tests, so the geometry is tested without depending on the catalogue. */
function fakeModule(
  type: string,
  size: { w: number; h: number },
  terminals: TerminalDef[],
  controls: ControlDef[] = [],
): PartModule {
  return {
    def: {
      type,
      name: 'Test part',
      labelPrefix: 'Test',
      category: 'output',
      description: 'A part made for the tests.',
      size,
      terminals: () => terminals,
      props: [],
      controls,
    },
    build: () => ({ peripherals: [], state: () => ({}), setControl() {} }),
    idle: () => ({}),
  };
}

const WIDGET_SIZE = { w: 60, h: 80 };
const WIDGET_TERMINALS = rowTerminals(WIDGET_SIZE, [
  { id: 'vcc', label: '+', need: 'power' },
  { id: 'sig', label: 'S', need: 'analog', drives: true },
  { id: 'gnd', label: '−', need: 'ground' },
]);
const WIDGET = fakeModule('widget', WIDGET_SIZE, WIDGET_TERMINALS, [
  { key: 'level', label: 'Level', kind: 'range', min: 0, max: 1023, default: 512 },
]);
const lookup = (type: string) => (type === 'widget' ? WIDGET : undefined);

const part = (id: string, type: string, x: number, y: number): Part => ({ id, type, label: `${type} ${id}`, x, y, props: {} });
const wire = (id: string, partId: string, terminal: string, pin: string, color?: string): Wire => ({
  id,
  part: partId,
  terminal,
  pin,
  ...(color ? { color } : {}),
});
const hole = (id: string): HeaderPin => {
  const found = headerPin(id);
  if (!found) throw new Error(`no hole ${id}`);
  return found;
};
const ids = (holes: readonly HeaderPin[]) => holes.map((h) => h.id).sort();

/** The numbers of a wire path: [fromX, fromY, c1x, c1y, c2x, c2y, toX, toY]. */
const pathNumbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

const noop = () => {};
function canvasProps(circuit: Circuit, extra: Partial<CircuitCanvasProps> = {}): CircuitCanvasProps {
  return {
    circuit,
    issues: [],
    values: {},
    selection: null,
    running: false,
    built: null,
    onSelect: noop,
    onMovePart: noop,
    onConnect: noop,
    onDeleteSelection: noop,
    onControl: noop,
    onResetBoard: noop,
    ...extra,
  };
}
const render = (circuit: Circuit, extra: Partial<CircuitCanvasProps> = {}) =>
  renderToStaticMarkup(<CircuitCanvas {...canvasProps(circuit, extra)} />);
const count = (html: string, needle: string) => html.split(needle).length - 1;

// ---------------------------------------------------------------------------
// Viewport
// ---------------------------------------------------------------------------

describe('canvas viewport', () => {
  const view: Viewport = { x: 120, y: -40, k: 1.6 };
  const origin = { left: 300, top: 80 };

  it('converts client coordinates to canvas coordinates through the viewport', () => {
    expect(clientToCanvas(300, 80, origin, IDENTITY_VIEW)).toEqual({ x: 0, y: 0 });
    // Client (500, 200) is screen (200, 120); minus the pan (120, -40) and divided by the zoom 1.6.
    expect(clientToCanvas(500, 200, origin, view)).toEqual({ x: 50, y: 100 });
  });

  it('round-trips between canvas and screen', () => {
    const p = { x: 37.5, y: -212 };
    const s = canvasToScreen(p, view);
    const back = clientToCanvas(s.x + origin.left, s.y + origin.top, origin, view);
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
  });

  it('pans by a screen distance without changing the zoom', () => {
    expect(panBy(view, 10, -5)).toEqual({ x: 130, y: -45, k: 1.6 });
  });

  it('keeps the point under the cursor fixed when zooming', () => {
    const cursor = { x: 333, y: 211 };
    const under = clientToCanvas(cursor.x, cursor.y, { left: 0, top: 0 }, view);
    for (const factor of [1.25, 0.8, 1.7, 0.4]) {
      const zoomed = zoomAbout(view, cursor.x, cursor.y, factor);
      expect(zoomed.k).toBeCloseTo(view.k * factor, 9);
      const after = canvasToScreen(under, zoomed);
      expect(after.x).toBeCloseTo(cursor.x, 9);
      expect(after.y).toBeCloseTo(cursor.y, 9);
    }
  });

  it('stops at the zoom limits, and does not drift when it is already there', () => {
    expect(clampZoom(10)).toBe(MAX_ZOOM);
    expect(clampZoom(0.01)).toBe(MIN_ZOOM);
    expect(clampZoom(Number.NaN)).toBe(1);
    const far = zoomAbout(view, 50, 50, 100);
    expect(far.k).toBe(MAX_ZOOM);
    // The point under the cursor is still fixed even though the factor was cut short.
    const under = clientToCanvas(50, 50, { left: 0, top: 0 }, view);
    expect(canvasToScreen(under, far).x).toBeCloseTo(50, 9);
    expect(zoomAbout(far, 400, 300, 2)).toBe(far);
    const near = zoomAbout(view, 50, 50, 0.0001);
    expect(near.k).toBe(MIN_ZOOM);
    expect(zoomAbout(near, 400, 300, 0.5)).toBe(near);
  });

  it('turns the wheel into a zoom factor: away zooms in, towards zooms out, never wildly', () => {
    expect(wheelZoomFactor(-100)).toBeGreaterThan(1);
    expect(wheelZoomFactor(100)).toBeLessThan(1);
    expect(wheelZoomFactor(0)).toBe(1);
    expect(wheelZoomFactor(-100) * wheelZoomFactor(100)).toBeCloseTo(1, 9);
    // A mouse that reports lines moves as far as one that reports pixels.
    expect(wheelZoomFactor(-3, 1)).toBeCloseTo(wheelZoomFactor(-48, 0), 9);
    // A trackpad pinch (small deltas) is made more sensitive.
    expect(wheelZoomFactor(-10, 0, true)).toBeGreaterThan(wheelZoomFactor(-10, 0, false));
    expect(wheelZoomFactor(-100000)).toBe(2);
    expect(wheelZoomFactor(100000)).toBe(0.5);
  });

  it('follows a two-finger pinch: zoom by the finger distance, the point between them stays between them', () => {
    const start: Viewport = { x: 10, y: 20, k: 1 };
    const a0 = { x: 100, y: 100 };
    const b0 = { x: 200, y: 100 };
    const a1 = { x: 80, y: 150 };
    const b1 = { x: 280, y: 150 };
    const pinched = pinchView(start, a0, b0, a1, b1);
    expect(pinched.k).toBeCloseTo(2, 9);
    const between = clientToCanvas(150, 100, { left: 0, top: 0 }, start);
    expect(canvasToScreen(between, pinched)).toEqual({ x: 180, y: 150 });
    // Fingers that only move together pan and do not zoom.
    const moved = pinchView(start, a0, b0, { x: 130, y: 90 }, { x: 230, y: 90 });
    expect(moved).toEqual({ x: 40, y: 10, k: 1 });
    // Two fingers on the same spot cannot say anything about the zoom.
    expect(pinchView(start, a0, a0, a1, b1).k).toBe(1);
  });

  it('writes the viewport as an SVG transform', () => {
    expect(viewTransform(IDENTITY_VIEW)).toBe('translate(0 0) scale(1)');
    expect(viewTransform({ x: 12.34, y: -5.06, k: 1.234567 })).toBe('translate(12.3 -5.1) scale(1.2346)');
  });
});

// ---------------------------------------------------------------------------
// Terminals
// ---------------------------------------------------------------------------

describe('terminal positions', () => {
  it('places a terminal at the part position plus its offset', () => {
    expect(terminalPosition({ x: 100, y: -200 }, { x: 12, y: 90 })).toEqual({ x: 112, y: -110 });
  });

  it('lists every terminal of a part on the canvas', () => {
    const placed = terminalPositions(part('p', 'widget', 100, -200), lookup);
    expect(placed.map((t) => t.def.id)).toEqual(['vcc', 'sig', 'gnd']);
    // Three terminals 18 px apart, centred under a 60 px body, on the tip of their 10 px pins.
    expect(placed.map((t) => t.x)).toEqual([112, 130, 148]);
    expect(placed.every((t) => t.y === -200 + WIDGET_SIZE.h + TERMINAL_STUB)).toBe(true);
  });

  it('gives an unknown part type a plain square and no terminals', () => {
    const mystery = part('m', 'mystery', 0, 0);
    expect(partSize(mystery, lookup)).toEqual(UNKNOWN_PART_SIZE);
    expect(partTerminals(mystery, lookup)).toEqual([]);
    expect(terminalPositions(mystery, lookup)).toEqual([]);
  });

  it('survives a module whose terminals cannot be listed', () => {
    const broken = fakeModule('broken', WIDGET_SIZE, []);
    broken.def.terminals = () => {
      throw new Error('boom');
    };
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => errors.push(args);
    try {
      expect(partTerminals(part('b', 'broken', 0, 0), () => broken)).toEqual([]);
    } finally {
      console.error = original;
    }
    expect(errors).toHaveLength(1);
  });

  it('starts the wire of a terminal it does not know under the middle of the body', () => {
    expect(wireStart(part('p', 'widget', 100, -200), 'sig', lookup)).toEqual({ x: 130, y: -110 });
    expect(wireStart(part('p', 'widget', 100, -200), 'gone', lookup)).toEqual({ x: 130, y: -110 });
    expect(wireStart(part('m', 'mystery', 40, -120), 'sig', lookup)).toEqual({
      x: 40 + UNKNOWN_PART_SIZE.w / 2,
      y: -120 + UNKNOWN_PART_SIZE.h + TERMINAL_STUB,
    });
  });
});

// ---------------------------------------------------------------------------
// Wires
// ---------------------------------------------------------------------------

describe('wire paths', () => {
  const above = { x: 130, y: -110 };

  it('leaves the terminal straight down and arrives at a top-header hole from above', () => {
    const to = holePosition(hole('D13'));
    expect(to.y).toBe(TOP_HEADER_Y);
    const { c1, c2 } = wireControls(above, to);
    expect(c1.x).toBe(above.x);
    expect(c1.y).toBeGreaterThan(above.y);
    expect(c2.x).toBe(to.x);
    expect(c2.y).toBeLessThan(to.y);
  });

  it('arrives at a bottom-header hole from above too when the part sits above the board', () => {
    const to = holePosition(hole('A0'));
    expect(to.y).toBe(BOTTOM_HEADER_Y);
    const { c1, c2 } = wireControls(above, to);
    expect(c1).toEqual({ x: above.x, y: above.y + 150 });
    expect(c2).toEqual({ x: to.x, y: to.y - 150 });
  });

  it('comes up from below, in a U, when the part sits lower than the hole', () => {
    const below = { x: 200, y: 420 };
    for (const id of ['A0', 'D13']) {
      const to = holePosition(hole(id));
      const { c1, c2 } = wireControls(below, to);
      // Still leaves downwards…
      expect(c1.x).toBe(below.x);
      expect(c1.y).toBeGreaterThan(below.y);
      // …and arrives vertically, from underneath.
      expect(c2.x).toBe(to.x);
      expect(c2.y).toBeGreaterThan(to.y);
    }
  });

  it('never leaves at an angle, however close the ends are', () => {
    const from = { x: 100, y: 10 };
    const to = { x: 300, y: 12 };
    const { c1, c2 } = wireControls(from, to);
    expect(c1.x).toBe(from.x);
    expect(c1.y - from.y).toBeGreaterThanOrEqual(28);
    expect(c2.x).toBe(to.x);
    expect(to.y - c2.y).toBeGreaterThanOrEqual(28);
  });

  it('writes one cubic curve from the terminal to the hole', () => {
    const to = holePosition(hole('D13'));
    const d = wirePath(above, to);
    expect(d).toMatch(/^M-?[\d.]+ -?[\d.]+ C(-?[\d.]+ ){5}-?[\d.]+$/);
    const [fx, fy, c1x, c1y, c2x, c2y, tx, ty] = pathNumbers(d);
    expect([fx, fy]).toEqual([above.x, above.y]);
    expect([tx, ty]).toEqual([to.x, to.y]);
    expect(c1x).toBe(fx);
    expect(c1y).toBeGreaterThan(fy);
    expect(c2x).toBe(tx);
    expect(c2y).toBeLessThan(ty);
    // The same ends always give the same path.
    expect(wirePath({ ...above }, { ...to })).toBe(d);
  });
});

describe('wire colours', () => {
  it('uses the fixed colours for the power nets', () => {
    expect(netColor('5V')).toBe('#E11D48');
    expect(netColor('3V3')).toBe('#F97316');
    expect(netColor('GND')).toBe('#111827');
    expect(netColor('VIN')).toBe('#7C2D12');
  });

  it('gives every I/O net a colour from the palette, always the same one', () => {
    for (const net of IO_NETS) {
      expect(IO_WIRE_COLORS).toContain(netColor(net));
      expect(netColor(net)).toBe(netColor(net));
    }
    // Neighbouring pins are told apart, and the whole palette is used.
    expect(netColor('D2')).not.toBe(netColor('D3'));
    expect(new Set(IO_NETS.map((net) => netColor(net))).size).toBe(IO_WIRE_COLORS.length);
  });

  it('colours a wire by the net of its hole, whichever hole of that net it is on', () => {
    expect(wireColor({ pin: 'GND.1' })).toBe('#111827');
    expect(wireColor({ pin: 'GND.3' })).toBe('#111827');
    expect(wireColor({ pin: 'SDA' })).toBe(wireColor({ pin: 'A4' }));
    expect(wireColor({ pin: 'D7' })).toBe(netColor('D7'));
  });

  it('lets the colour the student chose win, and stays calm about a hole it does not know', () => {
    expect(wireColor({ pin: 'D7', color: '#123456' })).toBe('#123456');
    expect(wireColor({ pin: 'AREF' })).toBe(netColor(null));
    expect(wireColor({ pin: 'nowhere' })).toBe(netColor(null));
  });
});

describe('routing the wires of a circuit', () => {
  const circuit: Circuit = {
    board: 'uno',
    parts: [part('p', 'widget', 100, -200), part('m', 'mystery', 300, -150)],
    wires: [
      wire('w1', 'p', 'sig', 'A0'),
      wire('w2', 'p', 'gnd', 'GND.1'),
      wire('w3', 'm', 'x', 'D7', '#ABCDEF'),
      wire('w4', 'ghost', 'sig', 'D2'),
      wire('w5', 'p', 'vcc', 'nowhere'),
    ],
  };

  it('routes each wire from its terminal to its hole', () => {
    const routed = routeWires(circuit, null, lookup);
    expect(routed.map((r) => r.wire.id)).toEqual(['w1', 'w2', 'w3']);
    const [w1, , w3] = routed;
    expect(w1.from).toEqual({ x: 130, y: -110 });
    expect(w1.to).toEqual(holePosition(hole('A0')));
    expect(w1.d).toBe(wirePath(w1.from, w1.to));
    expect(w1.color).toBe(netColor('A0'));
    // The wire of a part of an unknown type hangs from the middle of its box.
    expect(w3.from).toEqual({ x: 330, y: -80 });
    expect(w3.color).toBe('#ABCDEF');
  });

  it('leaves out a wire whose part or hole does not exist', () => {
    const routed = routeWires(circuit, null, lookup);
    expect(routed.some((r) => r.wire.id === 'w4' || r.wire.id === 'w5')).toBe(false);
  });

  it('moves the wires of the part being dragged, and only those', () => {
    const still = routeWires(circuit, null, lookup);
    const dragged = routeWires(circuit, { id: 'p', dx: 25, dy: -10 }, lookup);
    expect(dragged[0].from).toEqual({ x: 155, y: -120 });
    expect(dragged[0].to).toEqual(still[0].to);
    expect(dragged[2].d).toBe(still[2].d);
    // The circuit itself is not touched.
    expect(circuit.parts[0].x).toBe(100);
  });
});

// ---------------------------------------------------------------------------
// Holes
// ---------------------------------------------------------------------------

describe('holes that suit a terminal', () => {
  const NUMBERED = [
    'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13',
    'A0', 'A1', 'A2', 'A3', 'A4', 'A5',
  ].sort();

  it('analog: A0 to A5', () => {
    expect(ids(suitableHoles('analog'))).toEqual(['A0', 'A1', 'A2', 'A3', 'A4', 'A5']);
  });

  it('power: 5V only; ground: the three GNDs', () => {
    expect(ids(suitableHoles('power'))).toEqual(['5V']);
    expect(ids(suitableHoles('ground'))).toEqual(['GND.1', 'GND.2', 'GND.3']);
  });

  it('sda: A4 and SDA; scl: A5 and SCL', () => {
    expect(ids(suitableHoles('sda'))).toEqual(['A4', 'SDA']);
    expect(ids(suitableHoles('scl'))).toEqual(['A5', 'SCL']);
  });

  it('digital and pwm: every numbered pin, and nothing else', () => {
    expect(ids(suitableHoles('digital'))).toEqual(NUMBERED);
    expect(ids(suitableHoles('pwm'))).toEqual(NUMBERED);
  });

  it('never suggests a hole that cannot take a wire', () => {
    const needs: TerminalNeed[] = ['digital', 'analog', 'pwm', 'sda', 'scl', 'power', 'ground'];
    for (const need of needs) {
      for (const id of ['AREF', 'IOREF', 'RESET', 'NC']) expect(holeSuits(need, hole(id))).toBe(false);
      expect(suitableHoles(need).length).toBeGreaterThan(0);
    }
  });
});

describe('hit-testing holes', () => {
  it('finds the hole under the point', () => {
    const d13 = hole('D13');
    expect(nearestHole({ x: d13.x, y: d13.y })?.id).toBe('D13');
    expect(nearestHole({ x: d13.x + 5, y: d13.y - 6 })?.id).toBe('D13');
  });

  it('picks the nearer of two neighbours', () => {
    const d13 = hole('D13');
    const d12 = hole('D12');
    const between = (d13.x + d12.x) / 2;
    expect(nearestHole({ x: between - 1, y: d13.y })?.id).toBe('D13');
    expect(nearestHole({ x: between + 1, y: d13.y })?.id).toBe('D12');
  });

  it('finds nothing beyond the radius', () => {
    const a0 = hole('A0');
    expect(nearestHole({ x: a0.x, y: a0.y - HOLE_SNAP_RADIUS })?.id).toBe('A0');
    expect(nearestHole({ x: a0.x, y: a0.y - HOLE_SNAP_RADIUS - 0.5 })).toBeNull();
    expect(nearestHole({ x: UNO_SIZE.w / 2, y: UNO_SIZE.h / 2 })).toBeNull();
    expect(nearestHole({ x: a0.x, y: a0.y - 20 }, 25)?.id).toBe('A0');
  });

  it('only offers holes that can take a wire', () => {
    const aref = hole('AREF');
    expect(nearestHole({ x: aref.x, y: aref.y })).toBeNull();
    expect(nearestHole({ x: aref.x, y: aref.y }, HOLE_SNAP_RADIUS, UNO_HEADER_PINS)?.id).toBe('AREF');
    for (const pin of WIRABLE_PINS) expect(nearestHole({ x: pin.x, y: pin.y })?.id).toBe(pin.id);
  });

  it('names every hole for its tooltip', () => {
    expect(holeTitle(hole('D13'))).toBe('Pin 13');
    expect(holeTitle(hole('D11'))).toContain('~');
    expect(holeTitle(hole('A0'))).toBe('Pin A0 (analog)');
    expect(holeTitle(hole('GND.2'))).toBe('GND (ground)');
    expect(holeTitle(hole('SDA'))).toContain('A4');
    expect(holeTitle(hole('AREF'))).toContain('cannot');
    for (const pin of UNO_HEADER_PINS) expect(holeTitle(pin).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Bounds and fit
// ---------------------------------------------------------------------------

describe('bounds and fit', () => {
  it('bounds the bare board, with the connectors that stick out on the left', () => {
    const box = boardBounds();
    expect(box.x).toBeLessThan(0);
    expect(box.x + box.w).toBe(UNO_SIZE.w);
    expect(box).toMatchObject({ y: 0, h: UNO_SIZE.h });
    expect(circuitBounds({ parts: [] }, lookup)).toEqual(box);
  });

  it('bounds a part with its pins, its name and its sliders', () => {
    const box = partBounds(part('p', 'widget', 100, -200), lookup);
    // One slider, wider than the body, centred on it.
    expect(box.x).toBe(100 + (WIDGET_SIZE.w - SLIDER_WIDTH) / 2);
    expect(box.w).toBe(SLIDER_WIDTH);
    expect(box.y).toBe(-200 - LABEL_ROOM - SLIDER_HEIGHT);
    expect(box.y + box.h).toBe(-200 + WIDGET_SIZE.h + TERMINAL_STUB);
    // A part of an unknown type: just the box, its name and no pins to speak of.
    const unknown = partBounds(part('m', 'mystery', 0, 0), lookup);
    expect(unknown).toEqual({
      x: 0,
      y: -LABEL_ROOM,
      w: UNKNOWN_PART_SIZE.w,
      h: LABEL_ROOM + UNKNOWN_PART_SIZE.h + TERMINAL_STUB,
    });
  });

  it('grows the circuit bounds to hold every part', () => {
    const board = boardBounds();
    const box = circuitBounds(
      { parts: [part('p', 'widget', 100, -200), part('q', 'widget', 700, 100), part('bad', 'widget', Number.NaN, 0)] },
      lookup,
    );
    expect(box.x).toBe(board.x);
    expect(box.y).toBe(-200 - LABEL_ROOM - SLIDER_HEIGHT);
    expect(box.x + box.w).toBe(700 + (WIDGET_SIZE.w + SLIDER_WIDTH) / 2);
    expect(box.y + box.h).toBe(UNO_SIZE.h);
    expect(unionRect({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: -5, w: 10, h: 10 })).toEqual({ x: 0, y: -5, w: 15, h: 15 });
  });

  it('fits the bounds whole and centred in the viewport', () => {
    const bounds = { x: -14, y: -250, w: 800, h: 570 };
    for (const [w, h] of [[900, 600], [400, 700], [1600, 500]]) {
      const view = fitViewport(bounds, w, h);
      const topLeft = canvasToScreen({ x: bounds.x, y: bounds.y }, view);
      const bottomRight = canvasToScreen({ x: bounds.x + bounds.w, y: bounds.y + bounds.h }, view);
      expect(topLeft.x).toBeGreaterThanOrEqual(0);
      expect(topLeft.y).toBeGreaterThanOrEqual(0);
      expect(bottomRight.x).toBeLessThanOrEqual(w);
      expect(bottomRight.y).toBeLessThanOrEqual(h);
      // Centred: the same room on both sides.
      expect(topLeft.x).toBeCloseTo(w - bottomRight.x, 6);
      expect(topLeft.y).toBeCloseTo(h - bottomRight.y, 6);
    }
  });

  it('touches the padding on the tight side', () => {
    const view = fitViewport({ x: 0, y: 0, w: 1000, h: 100 }, 600, 600, 50);
    expect(view.k).toBeCloseTo(0.5, 9);
    expect(canvasToScreen({ x: 0, y: 0 }, view).x).toBeCloseTo(50, 9);
  });

  it('does not blow a small circuit up, nor shrink a huge one out of sight', () => {
    expect(fitViewport(boardBounds(), 4000, 3000).k).toBe(FIT_MAX_ZOOM);
    expect(fitViewport({ x: 0, y: 0, w: 100000, h: 100000 }, 800, 600).k).toBe(MIN_ZOOM);
  });

  it('has nothing to fit to before the canvas has a size', () => {
    expect(fitViewport(boardBounds(), 0, 0)).toEqual(IDENTITY_VIEW);
    expect(fitViewport(boardBounds(), 800, 0)).toEqual(IDENTITY_VIEW);
    expect(fitViewport({ x: 0, y: 0, w: 0, h: 0 }, 800, 600)).toEqual(IDENTITY_VIEW);
  });

  it('wraps a long name onto a few short lines', () => {
    expect(wrapLabel('Servo motor', 12)).toEqual(['Servo motor']);
    expect(wrapLabel('Temperature & humidity sensor', 12)).toEqual(['Temperature', '& humidity', 'sensor']);
    expect(wrapLabel('supercalifragilistic', 8, 2)).toEqual(['supercal', 'ifragil…']);
    expect(wrapLabel('one two three four five six', 5, 2)).toEqual(['one', 'two…']);
    expect(wrapLabel('', 10)).toEqual([]);
    for (const line of wrapLabel('Temperature & humidity sensor', 9)) expect(line.length).toBeLessThanOrEqual(9);
  });
});

// ---------------------------------------------------------------------------
// Interaction decisions
// ---------------------------------------------------------------------------

/** A stand-in for a DOM element: answers `closest('[data-hit]')` with an element carrying these attributes. */
function target(attributes: Record<string, string> | null) {
  return {
    closest: (selector: string) =>
      selector === '[data-hit]' && attributes
        ? { getAttribute: (name: string) => attributes[name] ?? null }
        : null,
  };
}

describe('what a press means', () => {
  it('reads what was pressed from the nearest data-hit ancestor', () => {
    expect(hitOf(target({ 'data-hit': 'ui' }))).toEqual({ kind: 'ui' });
    expect(hitOf(target({ 'data-hit': 'part', 'data-part': 'p1' }))).toEqual({ kind: 'part', partId: 'p1' });
    expect(hitOf(target({ 'data-hit': 'terminal', 'data-part': 'p1', 'data-terminal': 'sig' }))).toEqual({
      kind: 'terminal',
      partId: 'p1',
      terminal: 'sig',
    });
    expect(hitOf(target({ 'data-hit': 'wire', 'data-wire': 'w1' }))).toEqual({ kind: 'wire', wireId: 'w1' });
  });

  it('treats everything else as the background', () => {
    expect(hitOf(target(null))).toEqual({ kind: 'background' });
    expect(hitOf(null)).toEqual({ kind: 'background' });
    expect(hitOf('text')).toEqual({ kind: 'background' });
    expect(hitOf({})).toEqual({ kind: 'background' });
    expect(hitOf(target({ 'data-hit': 'part' }))).toEqual({ kind: 'background' });
    expect(hitOf(target({ 'data-hit': 'something-new' }))).toEqual({ kind: 'background' });
  });

  it('while editing: terminals start wires, parts move, the rest pans', () => {
    expect(pressAction({ kind: 'terminal', partId: 'p', terminal: 't' }, false)).toBe('wire');
    expect(pressAction({ kind: 'part', partId: 'p' }, false)).toBe('move');
    expect(pressAction({ kind: 'wire', wireId: 'w' }, false)).toBe('pan');
    expect(pressAction({ kind: 'background' }, false)).toBe('pan');
    expect(pressAction({ kind: 'ui' }, false)).toBe('none');
  });

  it('while running: the circuit is locked, and a press on a part is the part’s own', () => {
    expect(pressAction({ kind: 'terminal', partId: 'p', terminal: 't' }, true)).toBe('none');
    expect(pressAction({ kind: 'part', partId: 'p' }, true)).toBe('none');
    expect(pressAction({ kind: 'wire', wireId: 'w' }, true)).toBe('pan');
    expect(pressAction({ kind: 'background' }, true)).toBe('pan');
    expect(pressAction({ kind: 'ui' }, true)).toBe('none');
  });

  it('does not mistake a click for a drag', () => {
    expect(exceedsDragThreshold(0, 0)).toBe(false);
    expect(exceedsDragThreshold(3, 2)).toBe(false);
    expect(exceedsDragThreshold(4, 0)).toBe(false);
    expect(exceedsDragThreshold(4, 1)).toBe(true);
    expect(exceedsDragThreshold(-5, 0)).toBe(true);
    expect(exceedsDragThreshold(5, 5, 8)).toBe(false);
    expect(exceedsDragThreshold(6, 6, 8)).toBe(true);
  });

  it('leaves the keyboard alone while something is being typed', () => {
    expect(isTypingTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isTypingTarget({ tagName: 'textarea' })).toBe(true);
    expect(isTypingTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    // A node inside the code editor's editable area.
    expect(isTypingTarget({ tagName: 'SPAN', isContentEditable: false, closest: () => ({}) })).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: false, closest: () => null })).toBe(false);
    expect(isTypingTarget({ tagName: 'BUTTON' })).toBe(false);
    expect(isTypingTarget({ tagName: 'svg' })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
    expect(isTypingTarget(undefined)).toBe(false);
  });

  it('shows slider values with the decimals their step needs', () => {
    expect(formatControlValue(512)).toBe('512');
    expect(formatControlValue(24, 0.5)).toBe('24.0');
    expect(formatControlValue(24.5, 0.5)).toBe('24.5');
    expect(formatControlValue(3.14159, 0.01)).toBe('3.14');
    expect(formatControlValue(Number.NaN)).toBe('0');
  });

  it('keeps a slider on a usable position', () => {
    const control = { min: 2, max: 400, default: 50 };
    expect(rangePosition(control, 120)).toBe(120);
    expect(rangePosition(control, undefined)).toBe(50);
    expect(rangePosition(control, true)).toBe(50);
    expect(rangePosition(control, Number.NaN)).toBe(50);
    expect(rangePosition(control, 9999)).toBe(400);
    expect(rangePosition(control, -5)).toBe(2);
  });

  it('ticks a frame clock that tells its listeners, until they leave', () => {
    const clock = createFrameClock();
    expect(clock.frame()).toBe(0);
    let calls = 0;
    const off = clock.subscribe(() => calls++);
    clock.tick();
    clock.tick();
    expect(clock.frame()).toBe(2);
    expect(calls).toBe(2);
    off();
    clock.tick();
    expect(calls).toBe(2);
    expect(clock.frame()).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// The component, as static markup
// ---------------------------------------------------------------------------

describe('CircuitCanvas markup', () => {
  /** A part of a type no version knows, with one wire: enough to exercise the board, a wire and a frame. */
  const circuit: Circuit = {
    board: 'uno',
    parts: [{ id: 'p1', type: 'mystery-part', label: 'Mystery 1', x: 40, y: -120, props: {} }],
    wires: [wire('w1', 'p1', 'sig', 'D7')],
  };

  it('draws every hole of the UNO, once', () => {
    const html = render(circuit);
    expect(count(html, 'data-pin="')).toBe(UNO_HEADER_PINS.length);
    for (const pin of UNO_HEADER_PINS) {
      expect(count(html, `data-pin="${pin.id}"`)).toBe(1);
      expect(html).toContain(`cx="${pin.x}" cy="${pin.y}"`);
    }
    // The landmarks a student looks for.
    for (const text of ['UNO', 'ATMEGA328P', 'RESET', '>ON<', '>TX<', '>RX<', '~11', 'A0', 'GND', '3.3V']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('#00878F');
  });

  it('draws the wire along the path from the part to its hole', () => {
    const html = render(circuit);
    const from = { x: 40 + UNKNOWN_PART_SIZE.w / 2, y: -120 + UNKNOWN_PART_SIZE.h + TERMINAL_STUB };
    const d = wirePath(from, holePosition(hole('D7')));
    expect(html).toContain('data-hit="wire"');
    expect(html).toContain('data-wire="w1"');
    expect(html).toContain(`data-wire-path="w1" d="${d}"`);
    // Underlay, the wire itself and its press target share the path.
    expect(count(html, `d="${d}"`)).toBe(3);
    expect(html).toContain(`stroke="${netColor('D7')}"`);
  });

  it('draws a part of an unknown type as a plain box with its label, where the part is', () => {
    const html = render(circuit);
    expect(html).toContain('data-hit="part"');
    expect(html).toContain('data-part="p1"');
    expect(html).toContain('data-part-type="mystery-part"');
    expect(html).toContain('transform="translate(40 -120)"');
    expect(html).toContain('Mystery 1');
    expect(html).toContain(`width="${UNKNOWN_PART_SIZE.w}" height="${UNKNOWN_PART_SIZE.h}"`);
    // No terminals are invented for it.
    expect(html).not.toContain('data-hit="terminal"');
    expect(html).not.toContain('data-selected');
    expect(html).not.toContain('data-badge');
  });

  it('puts the board under the wires and the wires under the parts', () => {
    const html = render(circuit);
    const board = html.indexOf('data-pin="D7"');
    const wires = html.indexOf('data-wire="w1"');
    const parts = html.indexOf('data-part="p1"');
    expect(board).toBeGreaterThan(-1);
    expect(wires).toBeGreaterThan(board);
    expect(parts).toBeGreaterThan(wires);
  });

  it('outlines the selected part and thickens the selected wire', () => {
    const plain = render(circuit);
    const withPart = render(circuit, { selection: { kind: 'part', id: 'p1' } });
    expect(withPart).toContain('data-selected="true"');
    const withWire = render(circuit, { selection: { kind: 'wire', id: 'w1' } });
    expect(withWire).not.toContain('data-selected');
    // The halo is one more stroke along the same path.
    const d = wirePath(wireStart(circuit.parts[0], 'sig'), holePosition(hole('D7')));
    expect(count(withWire, `d="${d}"`)).toBe(count(plain, `d="${d}"`) + 1);
  });

  it('badges a part that has issues, with the messages as its tooltip', () => {
    const html = render(circuit, {
      issues: [
        { severity: 'warning', message: 'Mystery 1: something to know.', partId: 'p1' },
        { severity: 'error', message: 'Mystery 1: this kind of part is not supported here.', partId: 'p1' },
      ],
    });
    expect(html).toContain('data-badge="error"');
    expect(html).toContain('this kind of part is not supported here.');
    expect(html).toContain('something to know.');
    const warning = render(circuit, {
      issues: [{ severity: 'warning', message: 'Mystery 1: something to know.', partId: 'p1' }],
    });
    expect(warning).toContain('data-badge="warning"');
  });

  it('has labelled buttons for zooming and fitting, and says when the circuit is locked', () => {
    const html = render(circuit);
    for (const label of ['Zoom in', 'Zoom out', 'Show the whole circuit', 'Show the power wires in full']) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    expect(count(html, '<button')).toBe(4);
    expect(html).not.toContain('Stop the simulation');
    const running = render(circuit, { running: true });
    expect(running).toContain('Stop the simulation');
  });

  it('survives a circuit that makes no sense', () => {
    const odd: Circuit = {
      board: 'uno',
      parts: [circuit.parts[0], { id: 'p2', type: '', label: '', x: 0, y: 0, props: {} }],
      wires: [wire('w1', 'p1', 'sig', 'D7'), wire('w2', 'nobody', 'sig', 'D2'), wire('w3', 'p2', 'x', 'not-a-hole')],
    };
    const html = render(odd, { selection: { kind: 'wire', id: 'gone' }, values: { p2: { level: 3 } } });
    expect(html).toContain('data-part="p2"');
    expect(html).not.toContain('data-wire="w2"');
    expect(html).not.toContain('data-wire="w3"');
  });

  // The rest needs real parts: skipped while the catalogue is still empty.
  describe.skipIf(PART_MODULES.length === 0)('with the parts of the catalogue', () => {
    /** One part of every type in a row above the board, each terminal wired to a hole that suits it. */
    function catalogueCircuit(): Circuit {
      const parts: Part[] = [];
      const wires: Wire[] = [];
      let x = 0;
      /** Next numbered pin to hand out, so that no two signal terminals share one. */
      const free = { digital: 2, analog: 0 };
      PART_MODULES.forEach((module, i) => {
        const p: Part = { id: `part${i}`, type: module.def.type, label: `${module.def.labelPrefix} 1`, x, y: -260, props: {} };
        parts.push(p);
        x += module.def.size.w + 40;
        for (const t of partTerminals(p)) {
          let pin: string;
          if (t.need === 'power') pin = '5V';
          else if (t.need === 'ground') pin = 'GND.1';
          else if (t.need === 'sda') pin = 'A4';
          else if (t.need === 'scl') pin = 'A5';
          else if (t.need === 'analog') pin = `A${free.analog++ % 4}`;
          else pin = `D${2 + (free.digital++ - 2) % 12}`;
          wires.push(wire(`${p.id}-${t.id}`, p.id, t.id, pin));
        }
      });
      return { board: 'uno', parts, wires };
    }

    it('PREVIEW (temporary)', async () => {
      const out = process.env.CANVAS_PREVIEW;
      if (!out) return;
      const fs = await import('node:fs');
      const all = catalogueCircuit();
      const built = buildCircuit(all, new VirtualClock());
      const W = 1500;
      const H = 760;
      const fitT = viewTransform(fitViewport(circuitBounds(all), W, H));
      const scene = (html: string) =>
        `<div style="position:relative;width:${W}px;height:${H}px;margin:8px;border:1px solid #999">${html
          .split('translate(0 0) scale(1)')
          .join(fitT)}</div>`;
      const css =
        '.absolute{position:absolute}.inset-0{inset:0}.relative{position:relative}.h-full{height:100%}.w-full{width:100%}.block{display:block}.overflow-hidden{overflow:hidden}.fill-transparent{fill:transparent}.opacity-0{opacity:0}.flex{display:flex}.justify-between{justify-content:space-between}.left-3{left:12px}.top-3{top:12px}.bottom-3{bottom:12px}.bg-white{background:#fff}.border{border:1px solid #cbd5e1}.rounded-md{border-radius:6px}.box-border{box-sizing:border-box}.px-1\\.5{padding:0 6px}.pt-1{padding-top:4px}.h-3\\.5{height:14px}.m-0{margin:0}.font-semibold{font-weight:600}';
      const a = render(all, {
        selection: { kind: 'part', id: all.parts[Math.min(8, all.parts.length - 1)].id },
        issues: built.issues,
      });
      const b = render(all, { running: true, built, issues: built.issues });
      const { default: UnoBoard } = await import('@/components/arduino-lab/canvas/UnoBoard');
      const { default: WiringOverlay } = await import('@/components/arduino-lab/canvas/WiringOverlay');
      const clock = createFrameClock();
      const c = renderToStaticMarkup(
        <svg width={1100} height={520} viewBox="-60 -90 550 260" style={{ background: '#EEF2F8' }}>
          <UnoBoard running={false} built={null} clock={clock} onResetBoard={noop} />
          <WiringOverlay from={{ x: 60, y: -70 }} to={{ x: 0, y: 0 }} need="digital" hover="D7" />
        </svg>,
      );
      const d = renderToStaticMarkup(
        <svg width={1100} height={520} viewBox="-60 90 550 260" style={{ background: '#EEF2F8' }}>
          <UnoBoard running built={null} clock={clock} onResetBoard={noop} />
          <WiringOverlay from={{ x: 60, y: 100 }} to={{ x: 250, y: 200 }} need="analog" hover={null} />
        </svg>,
      );
      fs.writeFileSync(out, `<!doctype html><meta charset="utf-8"><style>${css}</style><body style="font-family:sans-serif">${scene(a)}${scene(b)}<div>${c}</div><div>${d}</div></body>`);
    });

    it('draws every part type with its terminals, ready to be wired', () => {
      const all = catalogueCircuit();
      const html = render(all);
      for (const p of all.parts) {
        expect(html).toContain(`data-part="${p.id}"`);
        for (const t of partTerminals(p)) {
          expect(html).toContain(`data-hit="terminal" data-part="${p.id}" data-terminal="${t.id}"`);
        }
      }
      expect(count(html, 'data-hit="terminal"')).toBe(all.wires.length);
      // Every wire is drawn: the ones to numbered pins in full, the power wires as tidy tagged stubs.
      expect(count(html, 'data-wire="')).toBe(all.wires.length);
      const powerWires = all.wires.filter((w) => /^(5V|3V3|VIN|GND)/.test(w.pin)).length;
      expect(count(html, 'data-wire-path="')).toBe(all.wires.length - powerWires);
      // Nothing runs and nothing is selected: no sliders.
      expect(html).not.toContain('type="range"');
    });

    it('locks the circuit and shows the sliders while running', () => {
      const all = catalogueCircuit();
      const built = buildCircuit(all, new VirtualClock());
      const html = render(all, { running: true, built, issues: built.issues });
      for (const p of all.parts) expect(html).toContain(`data-part="${p.id}"`);
      // No terminal can be pressed while the simulation runs.
      expect(html).not.toContain('data-hit="terminal"');
      const sliders = PART_MODULES.reduce(
        (n, module) => n + module.def.controls.filter((c) => c.kind === 'range').length,
        0,
      );
      expect(count(html, 'type="range"')).toBe(sliders);
    });

    it('shows the sliders of the selected part while editing, where the student left them', () => {
      const all = catalogueCircuit();
      const index = PART_MODULES.findIndex((module) => module.def.controls.some((c) => c.kind === 'range'));
      if (index < 0) return;
      const control = PART_MODULES[index].def.controls.find((c) => c.kind === 'range');
      if (!control || control.kind !== 'range') return;
      const id = all.parts[index].id;
      const html = render(all, { selection: { kind: 'part', id }, values: { [id]: { [control.key]: control.max } } });
      const own = PART_MODULES[index].def.controls.filter((c) => c.kind === 'range').length;
      expect(count(html, 'type="range"')).toBe(own);
      expect(html).toContain(`value="${control.max}"`);
      expect(html).toContain(control.label);
    });

    it('dims a part that is not working while the simulation runs, and only that one', () => {
      const all = catalogueCircuit();
      // The first part alone, once wired and once with every wire taken off.
      const first = all.parts[0];
      if (partTerminals(first).every((t) => t.optional)) return;
      const wired: Circuit = { board: 'uno', parts: [first], wires: all.wires.filter((w) => w.part === first.id) };
      const unwired: Circuit = { board: 'uno', parts: [first], wires: [] };

      const good = buildCircuit(wired, new VirtualClock());
      expect(good.parts.get(first.id)?.working).toBe(true);
      const goodHtml = render(wired, { running: true, built: good, issues: good.issues });
      expect(goodHtml).not.toContain('data-dimmed');
      expect(goodHtml).not.toContain('data-badge="error"');

      const bad = buildCircuit(unwired, new VirtualClock());
      expect(bad.parts.get(first.id)?.working).toBe(false);
      const badHtml = render(unwired, { running: true, built: bad, issues: bad.issues });
      expect(count(badHtml, 'data-dimmed="true"')).toBe(1);
      expect(badHtml).toContain('opacity="0.55"');
      expect(badHtml).toContain('data-badge="error"');
      // While editing the same part is not faded: it is only missing its wires.
      expect(render(unwired, { issues: bad.issues })).not.toContain('data-dimmed');
    });
  });
});
