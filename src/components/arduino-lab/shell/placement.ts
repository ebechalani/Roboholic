/**
 * Where a new part goes on the canvas: in rows above the board, filled from
 * the left, never on top of something that is already there.
 *
 * Canvas coordinates: the UNO's top-left corner is (0, 0) and y grows
 * downwards, so "above the board" means a negative y.
 */
import { partModule } from '@/lib/arduino-lab/circuit/catalog';
import { TERMINAL_STUB } from '@/lib/arduino-lab/circuit/layout';
import { UNO_LANDMARKS, UNO_SIZE } from '@/lib/arduino-lab/circuit/uno';
import type { Circuit, Part, PartDef } from '@/lib/arduino-lab/circuit/types';

/** An axis-aligned box on the canvas. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Body size assumed for a part whose type this version does not know. */
const UNKNOWN_SIZE = { w: 60, h: 60 } as const;
/** Room kept free above a body for the part's name. */
const NAME_ROOM = 18;
/** Average width of one character of that name (11 px text). */
const NAME_CHAR_WIDTH = 6.4;
/** Room kept free above the name for each slider the canvas shows while the simulation runs. */
const SLIDER_ROOM = 30;
/** Width kept free for those sliders, which can be wider than a small body. */
const SLIDER_WIDTH = 120;
/** Free space between neighbours in a row, and between rows. */
const GAP_X = 20;
const GAP_Y = 22;

/** How far above the board the pins of the first row end: room for the wires to bend. */
export const ROW_CLEARANCE = 64;
/** Left and right end of a row. The board itself spans 0..460. */
export const ROW_LEFT = 0;
export const ROW_RIGHT = 640;

/** The board with its USB socket and barrel jack, which stick out on the left. */
export const BOARD_RECT: Rect = {
  x: Math.min(0, UNO_LANDMARKS.usb.x, UNO_LANDMARKS.jack.x),
  y: 0,
  w: UNO_SIZE.w - Math.min(0, UNO_LANDMARKS.usb.x, UNO_LANDMARKS.jack.x),
  h: UNO_SIZE.h,
};

/** True when two boxes overlap, or come closer to each other than the given gaps. */
export function overlaps(a: Rect, b: Rect, gapX = 0, gapY = 0): boolean {
  return a.x < b.x + b.w + gapX && b.x < a.x + a.w + gapX && a.y < b.y + b.h + gapY && b.y < a.y + a.h + gapY;
}

/**
 * The space a part of this type takes when its body's top-left corner is at
 * (x, y): the body, the pins under it, its name above it and the sliders the
 * canvas stacks above the name while the simulation runs.
 */
export function footprint(def: PartDef | undefined, x: number, y: number, label: string): Rect {
  const size = def?.size ?? UNKNOWN_SIZE;
  const sliders = def ? def.controls.filter((c) => c.kind === 'range').length : 0;
  const widest = Math.max(size.w, label.length * NAME_CHAR_WIDTH, sliders > 0 ? SLIDER_WIDTH : 0);
  const above = NAME_ROOM + sliders * SLIDER_ROOM;
  return { x: x - (widest - size.w) / 2, y: y - above, w: widest, h: above + size.h + TERMINAL_STUB };
}

/** The space a placed part takes on the canvas. */
export function partFootprint(part: Part): Rect {
  return footprint(partModule(part.type)?.def, part.x, part.y, part.label);
}

/**
 * A free spot for a new part: the first gap in the row nearest the board,
 * reading from the left; when a row is full, a new row above everything that
 * stands in it. The parts of one row line their pins up, so their wires leave
 * at the same height.
 */
export function findFreeSpot(circuit: Circuit, def: PartDef, label: string): { x: number; y: number } {
  const obstacles = circuit.parts.map(partFootprint);
  // The new part's footprint relative to its own corner.
  const probe = footprint(def, 0, 0, label);
  const overhang = -probe.x;
  const start = ROW_LEFT + overhang;
  const pinsBelow = def.size.h + TERMINAL_STUB;

  /** Canvas y where the pins of the row being tried end. */
  let rowBottom = -ROW_CLEARANCE;
  // Every row that turns out to be full hides at least one obstacle from the rows above it.
  for (let row = 0; row <= obstacles.length; row++) {
    const y = rowBottom - pinsBelow;
    const top = y + probe.y;
    let x = start;
    for (;;) {
      const rect: Rect = { x: x + probe.x, y: top, w: probe.w, h: probe.h };
      // The first spot of a row is tried even when the part is wider than the row.
      if (x > start && rect.x + rect.w > ROW_RIGHT) break;
      const hit = obstacles.find((o) => overlaps(rect, o, GAP_X, GAP_Y));
      if (!hit) return { x: Math.ceil(x), y: Math.round(y) };
      x = Math.ceil(hit.x + hit.w + GAP_X + overhang);
    }
    const band: Rect = { x: ROW_LEFT, y: top, w: ROW_RIGHT - ROW_LEFT, h: probe.h };
    const inRow = obstacles.filter((o) => overlaps(band, o, GAP_X, GAP_Y));
    const highest = inRow.reduce((min, o) => Math.min(min, o.y), top);
    rowBottom = Math.floor(highest) - GAP_Y;
  }
  // Not reachable (the loop above ends above every obstacle); kept so the function always answers.
  const ceiling = obstacles.reduce((min, o) => Math.min(min, o.y), -ROW_CLEARANCE);
  return { x: Math.ceil(start), y: Math.floor(ceiling) - GAP_Y - pinsBelow };
}
