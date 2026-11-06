/**
 * Geometry and colour arithmetic shared by the drawings of the "lights"
 * family. Everything here is a pure function of a part's settings and state,
 * so the layouts can be unit-tested without rendering anything.
 */
import { TERMINAL_LABEL_BAND } from '@/lib/arduino-lab/circuit/layout';
import type { NeoPixelShape } from '@/lib/arduino-lab/circuit/parts/lights';

/**
 * A number on its way into SVG markup: two decimals are plenty for a drawing
 * in pixels, and keep the attributes short and steady from frame to frame.
 */
export const num = (value: number): number => Math.round(value * 100) / 100;

/** A brightness kept within 0..1; anything that is not a number counts as dark. */
export const clamp01 = (value: number): number => (value > 0 ? (value < 1 ? value : 1) : 0);

// ---------------------------------------------------------------------------
// Coloured light
// ---------------------------------------------------------------------------

/** What a light mixed from red, green and blue shows. */
export interface Light {
  /** How bright it is, 0 (dark) .. 1 (its brightest colour fully on). */
  level: number;
  /** Its colour at full brightness, `#rrggbb`. */
  hue: string;
}

const DARK: Light = { level: 0, hue: '#000000' };

/**
 * Split a colour (0..255 per channel) into how bright it is and which colour
 * that is. A dim red and a bright red are the same hue at different levels,
 * which is how the eye reads a dimmed LED; drawing the raw colour instead
 * would turn every dimmed light into a muddy dark one.
 */
export function lightOf(r: number, g: number, b: number): Light {
  const channels = [r, g, b].map((v) => Math.min(255, Math.max(0, Math.round(v) || 0)));
  const peak = Math.max(...channels);
  if (peak === 0) return DARK;
  const hue = channels.map((v) => Math.round((v / peak) * 255).toString(16).padStart(2, '0')).join('');
  return { level: peak / 255, hue: `#${hue}` };
}

/** `lightOf` for a colour packed 0xRRGGBB, as the NeoPixel state holds it. */
export function lightOfPacked(packed: number): Light {
  return lightOf((packed >> 16) & 0xff, (packed >> 8) & 0xff, packed & 0xff);
}

/**
 * How strongly a lens takes on its colour at a given light level. Lenses
 * look coloured long before they look bright, so this rises quickly from 0.
 */
export const tint = (level: number): number => Math.sqrt(clamp01(level));

// ---------------------------------------------------------------------------
// NeoPixel layouts
// ---------------------------------------------------------------------------

/** Most pixels in one row of a NeoPixel strip before it wraps to a second row. */
export const STRIP_ROW_MAX = 12;

/** Centre of one pixel, in part-local pixels. */
export interface PixelSpot {
  x: number;
  y: number;
}

/** Where a NeoPixel part's pixels go inside its body, and what they sit on. */
export interface NeoPixelLayout {
  shape: NeoPixelShape;
  /** One spot per pixel, first pixel first. */
  spots: PixelSpot[];
  /** Radius of a pixel (half the side of its square package on a strip). */
  r: number;
  /** Radius of the halo around a lit pixel. */
  halo: number;
  /** The ring's board, for shape 'ring': a circle drawn as a stroke of this width. */
  ring: { cx: number; cy: number; radius: number; width: number } | null;
  /** The strip's tape, for shape 'strip': one rectangle per row. */
  rows: { x: number; y: number; w: number; h: number }[];
}

/**
 * Lay out the pixels of a NeoPixel part inside a body of the given size,
 * above the terminal label strip.
 *  - 'single': one pixel in the middle;
 *  - 'ring':   the pixels on a circle, the first at the top, going clockwise;
 *  - 'strip':  a row from left to right, continued on a second row below
 *              when there are more than `STRIP_ROW_MAX`.
 * The pixels shrink as their number grows, so 24 of them still fit.
 */
export function neoPixelLayout(shape: NeoPixelShape, count: number, size: { w: number; h: number }): NeoPixelLayout {
  const n = Math.max(1, Math.trunc(count) || 1);
  const cx = size.w / 2;
  const cy = (size.h - TERMINAL_LABEL_BAND) / 2;

  if (shape === 'single') {
    return { shape, spots: [{ x: cx, y: cy - 4 }], r: 9, halo: 24, ring: null, rows: [] };
  }

  if (shape === 'ring') {
    const radius = 29;
    const width = 14;
    // Leave a little board between neighbours: half the arc between two centres, less a gap.
    const r = Math.min(5.5, (Math.PI * radius) / n - 0.7);
    const spots = Array.from({ length: n }, (_, i) => {
      const angle = (i / n) * 2 * Math.PI - Math.PI / 2;
      return { x: num(cx + radius * Math.cos(angle)), y: num(cy + radius * Math.sin(angle)) };
    });
    return { shape, spots, r: num(r), halo: num(r * 2.2), ring: { cx, cy, radius, width }, rows: [] };
  }

  const perRow = n <= STRIP_ROW_MAX ? n : Math.ceil(n / 2);
  const rowCount = n <= STRIP_ROW_MAX ? 1 : 2;
  const margin = 8;
  const pitch = Math.min(12, (size.w - 2 * margin) / perRow);
  const r = Math.min(4.5, pitch / 2 - 0.8);
  const tape = { w: perRow * pitch + 6, h: 14 };
  const rowY = rowCount === 1 ? [cy - 2] : [cy - 11, cy + 7];
  const x0 = cx - (perRow * pitch) / 2 + pitch / 2;
  const spots = Array.from({ length: n }, (_, i) => ({
    x: num(x0 + (i % perRow) * pitch),
    y: rowY[Math.floor(i / perRow)],
  }));
  const rows = rowY.map((y) => ({ x: num(cx - tape.w / 2), y: y - tape.h / 2, w: num(tape.w), h: tape.h }));
  return { shape, spots, r: num(r), halo: num(r * 2.2), ring: null, rows };
}
