/**
 * Smoke tests for the drawings of the "lights" part family
 * (docs/ARDUINO_LAB.md §6): every view is rendered to static markup inside an
 * <svg>, once idle and once lit, and the two must differ in the way a
 * student would see. The drawings cannot be looked at here, so the tests also
 * check what can be checked without eyes: everything stays inside the body,
 * nothing reaches into the terminal label strip, text fits, and <defs> ids
 * are unique per part.
 */
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PART_VIEWS } from '@/components/arduino-lab/parts';
import { LED_COLORS, PCB } from '@/components/arduino-lab/parts/kit';
import { LIGHT_VIEWS } from '@/components/arduino-lab/parts/lights';
import {
  STRIP_ROW_MAX,
  clamp01,
  lightOf,
  lightOfPacked,
  neoPixelLayout,
  tint,
} from '@/components/arduino-lab/parts/lights/geometry';
import type { PartViewProps } from '@/components/arduino-lab/parts/types';
import { defaultProps, partModule } from '@/lib/arduino-lab/circuit/catalog';
import { TERMINAL_LABEL_BAND } from '@/lib/arduino-lab/circuit/layout';
import { LIGHT_PARTS, neoPixelPart } from '@/lib/arduino-lab/circuit/parts/lights';
import type { Part, PartProps } from '@/lib/arduino-lab/circuit/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** What a view of `type` receives for the given settings and state (the idle state when none is given). */
function viewProps(type: string, props: PartProps = {}, state?: unknown, id = 'p1', running = true): PartViewProps {
  const light = partModule(type);
  if (!light) throw new Error(`no part type '${type}'`);
  const merged = { ...defaultProps(light.def), ...props };
  const part: Part = { id, type, label: `${light.def.labelPrefix} 1`, x: 0, y: 0, props };
  return {
    part,
    def: light.def,
    props: merged,
    state: state ?? light.idle(merged, {}),
    values: {},
    running,
    working: true,
    onControl: () => {
      throw new Error('the lights have no controls to report');
    },
  };
}

/** The markup of a part's body. */
function draw(type: string, props: PartProps = {}, state?: unknown, id = 'p1', running = true): string {
  const View = LIGHT_VIEWS[type];
  return renderToStaticMarkup(
    <svg>
      <View {...viewProps(type, props, state, id, running)} />
    </svg>,
  );
}

interface Tag {
  name: string;
  attrs: Record<string, string>;
  /** Text directly inside the element (for <text>). */
  text: string;
}

/** Every element of some markup with its attributes. */
function tagsOf(markup: string): Tag[] {
  const tags: Tag[] = [];
  for (const match of markup.matchAll(/<([a-zA-Z]+)((?:\s+[a-zA-Z-]+="[^"]*")*)\s*\/?>([^<]*)/g)) {
    const attrs: Record<string, string> = {};
    for (const attr of match[2].matchAll(/([a-zA-Z-]+)="([^"]*)"/g)) attrs[attr[1]] = attr[2];
    tags.push({ name: match[1], attrs, text: match[3] });
  }
  return tags;
}

interface Box {
  what: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Rough width of silkscreen text: bold capitals in a sans-serif are about 0.62 em wide. */
const textWidth = (text: string, size: number): number => text.length * size * 0.62;

/**
 * The boxes of everything a view drew on top of its board: circles,
 * rectangles, polygons, lines, path end points and text. The board itself
 * (the first rectangle and the label strip path of `<Pcb>`) is left out.
 */
function drawnBoxes(markup: string, size: { w: number; h: number }): Box[] {
  const boxes: Box[] = [];
  const n = (value: string | undefined): number => Number(value ?? 0);
  for (const { name, attrs, text } of tagsOf(markup)) {
    if (name === 'circle') {
      const [cx, cy, r] = [n(attrs.cx), n(attrs.cy), n(attrs.r)];
      boxes.push({ what: `circle ${cx},${cy} r${r}`, x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r });
    } else if (name === 'rect') {
      const [x, y, w, h] = [n(attrs.x), n(attrs.y), n(attrs.width), n(attrs.height)];
      if (x === 0 && y === 0 && w === size.w && h === size.h) continue;
      boxes.push({ what: `rect ${x},${y} ${w}x${h}`, x0: x, y0: y, x1: x + w, y1: y + h });
    } else if (name === 'polygon') {
      const points = attrs.points.split(/\s+/).map((p) => p.split(',').map(Number));
      const xs = points.map((p) => p[0]);
      const ys = points.map((p) => p[1]);
      boxes.push({ what: `polygon ${attrs.points}`, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
    } else if (name === 'line') {
      const [x1, y1, x2, y2] = [n(attrs.x1), n(attrs.y1), n(attrs.x2), n(attrs.y2)];
      boxes.push({ what: `line ${x1},${y1} ${x2},${y2}`, x0: Math.min(x1, x2), y0: Math.min(y1, y2), x1: Math.max(x1, x2), y1: Math.max(y1, y2) });
    } else if (name === 'path') {
      if (attrs.d.startsWith(`M0 ${size.h - TERMINAL_LABEL_BAND} `)) continue;
      // The sound arcs: "M x y A r r 0 0 f x y". Their bulge reaches r from the can's centre.
      const arc = /^M(\S+) (\S+) A(\S+) \S+ 0 0 ([01]) (\S+) (\S+)$/.exec(attrs.d);
      if (!arc) throw new Error(`unexpected path: ${attrs.d}`);
      const [x, y0, r, sweep, , y1] = arc.slice(1).map(Number);
      const half = (y1 - y0) / 2;
      const reach = r - Math.sqrt(r * r - half * half);
      const tip = sweep === 1 ? x + reach : x - reach;
      boxes.push({ what: `arc ${attrs.d}`, x0: Math.min(x, tip), y0, x1: Math.max(x, tip), y1 });
    } else if (name === 'text') {
      const size7 = n(attrs['font-size']);
      const width = textWidth(text, size7);
      const x = n(attrs.x);
      const x0 = attrs['text-anchor'] === 'middle' ? x - width / 2 : attrs['text-anchor'] === 'end' ? x - width : x;
      boxes.push({ what: `text "${text}"`, x0, y0: n(attrs.y) - size7 * 0.8, x1: x0 + width, y1: n(attrs.y) });
    }
  }
  return boxes;
}

/** Assert that a drawing stays inside its body and above the terminal label strip. */
function expectInsideBody(markup: string, type: string, label: string): void {
  const { size } = partModule(type)!.def;
  const boxes = drawnBoxes(markup, size);
  expect(boxes.length, label).toBeGreaterThan(2);
  for (const box of boxes) {
    expect(box.x0, `${label}: ${box.what} left`).toBeGreaterThanOrEqual(0);
    expect(box.y0, `${label}: ${box.what} top`).toBeGreaterThanOrEqual(0);
    expect(box.x1, `${label}: ${box.what} right`).toBeLessThanOrEqual(size.w);
    expect(box.y1, `${label}: ${box.what} bottom`).toBeLessThanOrEqual(size.h - TERMINAL_LABEL_BAND);
  }
}

/** Every event handler a view attaches, found by walking the element tree it returns. */
function handlersOf(node: ReactNode, found: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const child of node) handlersOf(child, found);
    return found;
  }
  if (!isValidElement(node)) return found;
  const element = node as ReactElement<Record<string, unknown>>;
  if (typeof element.type === 'function') {
    return handlersOf((element.type as (props: unknown) => ReactNode)(element.props), found);
  }
  for (const [key, value] of Object.entries(element.props)) {
    if (/^on[A-Z]/.test(key) && typeof value === 'function') found.push(key);
    if (key === 'style' && value && typeof value === 'object' && 'cursor' in value) found.push('cursor');
  }
  return handlersOf(element.props.children as ReactNode, found);
}

const ALL_SEGMENTS = [true, true, true, true, true, true, true, true];
const NO_SEGMENTS = new Array<boolean>(8).fill(false);
const RAINBOW = [0xff0000, 0xff8000, 0xffff00, 0x00ff00, 0x00ffff, 0x0000ff, 0x8000ff, 0xff00ff];
const pixels = (count: number, color: (i: number) => number = (i) => RAINBOW[i % RAINBOW.length]) => ({
  pixels: Array.from({ length: count }, (_, i) => color(i)),
});

/** A lit state of every part type, next to the settings it is drawn with. */
const LIT: Array<[type: string, props: PartProps, state: unknown]> = [
  ['led', {}, { on: true, brightness: 1 }],
  ['rgb-led', {}, { r: 255, g: 0, b: 255 }],
  ['neopixel', {}, pixels(8)],
  ['buzzer', {}, { freq: 440, level: 0 }],
  ['relay', {}, { on: true }],
  ['seven-seg', {}, { segments: ALL_SEGMENTS }],
];

// ---------------------------------------------------------------------------
// The family
// ---------------------------------------------------------------------------

describe('lights views: the family', () => {
  it('has a drawing for every part type of the family, and the lab knows them', () => {
    expect(Object.keys(LIGHT_VIEWS)).toEqual(LIGHT_PARTS.map((m) => m.def.type));
    for (const type of Object.keys(LIGHT_VIEWS)) expect(PART_VIEWS[type]).toBe(LIGHT_VIEWS[type]);
  });

  it('starts every body with the module board', () => {
    for (const { def } of LIGHT_PARTS) {
      const markup = draw(def.type);
      const board = `<svg><g><g><rect x="0" y="0" width="${def.size.w}" height="${def.size.h}" rx="6" fill="${PCB}"`;
      expect(markup.startsWith(board), def.type).toBe(true);
    }
  });

  it('draws every part differently when it is lit', () => {
    for (const [type, props, state] of LIT) {
      const idle = draw(type, props);
      const lit = draw(type, props, state);
      expect(lit, type).not.toBe(idle);
      // Pure functions of their props: the same state gives the same drawing.
      expect(draw(type, props, state), type).toBe(lit);
    }
  });

  it('keeps every drawing inside the body and out of the terminal label strip', () => {
    for (const [type, props, state] of LIT) {
      expectInsideBody(draw(type, props), type, `${type} idle`);
      expectInsideBody(draw(type, props, state), type, `${type} lit`);
    }
    expectInsideBody(draw('buzzer', { kind: 'passive' }), 'buzzer', 'passive buzzer');
    expectInsideBody(draw('buzzer', {}, { freq: 12345, level: 1 }), 'buzzer', 'buzzer at 12345 Hz');
    expectInsideBody(draw('rgb-led', { common: 'anode' }, { r: 1, g: 2, b: 3 }), 'rgb-led', 'anode rgb');
    for (const shape of ['single', 'ring', 'strip']) {
      for (let count = 1; count <= 24; count++) {
        const props = { shape, count };
        const lit = pixels(neoPixelPart.idle(props, {}).pixels.length, () => 0xffffff);
        expectInsideBody(draw('neopixel', props), 'neopixel', `${shape} of ${count} idle`);
        expectInsideBody(draw('neopixel', props, lit), 'neopixel', `${shape} of ${count} lit`);
      }
    }
  });

  it('prints silkscreen text no smaller than 7 px', () => {
    for (const [type, props, state] of LIT) {
      for (const markup of [draw(type, props), draw(type, props, state)]) {
        const texts = tagsOf(markup).filter((t) => t.name === 'text');
        expect(texts.length, type).toBeGreaterThan(0);
        for (const t of texts) expect(Number(t.attrs['font-size']), `${type} "${t.text}"`).toBeGreaterThanOrEqual(7);
      }
    }
  });

  it('prefixes every <defs> id with the part id, so two parts never share one', () => {
    for (const [type, props, state] of LIT) {
      const first = draw(type, props, state, 'part-a');
      const second = draw(type, props, state, 'part-b');
      const ids = (markup: string): string[] => [...markup.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
      const refs = (markup: string): string[] => [...markup.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]);
      for (const id of ids(first)) expect(id.startsWith('part-a-'), `${type} ${id}`).toBe(true);
      for (const id of ids(second)) expect(id.startsWith('part-b-'), `${type} ${id}`).toBe(true);
      expect(new Set(ids(first)).size, type).toBe(ids(first).length);
      // Everything that is referenced is defined, in the same part.
      for (const ref of refs(first)) expect(ids(first), `${type} url(#${ref})`).toContain(ref);
      expect(second, type).toBe(first.split('part-a-').join('part-b-'));
    }
  });

  it('attaches no pointer handlers: there is nothing to press on a light', () => {
    for (const [type, props, state] of LIT) {
      for (const running of [true, false]) {
        const View = LIGHT_VIEWS[type];
        expect(handlersOf(View(viewProps(type, props, state, 'p1', running))), `${type} running=${running}`).toEqual([]);
        expect(draw(type, props, state, 'p1', running)).toBe(draw(type, props, state, 'p1', !running));
      }
    }
  });
});

// ---------------------------------------------------------------------------
// LED
// ---------------------------------------------------------------------------

describe('LedView', () => {
  /** Fill of the dome: the circle of radius 10. */
  const dome = (markup: string): string => tagsOf(markup).find((t) => t.name === 'circle' && t.attrs.r === '10')!.attrs.fill;
  /** Opacity of the halo: the circle filled with the glow gradient. */
  const halo = (markup: string): number =>
    Number(tagsOf(markup).find((t) => t.name === 'circle' && t.attrs.fill?.startsWith('url('))!.attrs.opacity);

  it('fades its dome from the unlit tint to the full colour, and its halo with it', () => {
    const red = LED_COLORS.red;
    const idle = draw('led');
    const half = draw('led', {}, { on: true, brightness: 0.5 });
    const full = draw('led', {}, { on: true, brightness: 1 });
    expect(dome(idle).toLowerCase()).toBe(red.off.toLowerCase());
    expect(dome(full).toLowerCase()).toBe(red.on.toLowerCase());
    expect(dome(half)).not.toBe(dome(idle));
    expect(dome(half)).not.toBe(dome(full));
    expect(halo(idle)).toBe(0);
    expect(halo(half)).toBe(0.5);
    expect(halo(full)).toBe(1);
  });

  it('is drawn in the colour of its setting', () => {
    for (const [color, look] of Object.entries(LED_COLORS)) {
      const lit = draw('led', { color }, { on: true, brightness: 1 });
      expect(dome(lit).toLowerCase(), color).toBe(look.on.toLowerCase());
      expect(lit, color).toContain(`stop-color="${look.on}"`);
      expect(dome(draw('led', { color })).toLowerCase(), color).toBe(look.off.toLowerCase());
    }
    // A colour the lab does not know falls back to red instead of breaking the page.
    expect(dome(draw('led', { color: 'purple' }, { on: true, brightness: 1 })).toLowerCase()).toBe(
      LED_COLORS.red.on.toLowerCase(),
    );
  });

  it('is dark when the state says off, whatever brightness is left in it', () => {
    expect(draw('led', {}, { on: false, brightness: 1 })).toBe(draw('led'));
    expect(halo(draw('led', {}, { on: true, brightness: 7 }))).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// RGB LED
// ---------------------------------------------------------------------------

describe('RgbLedView', () => {
  const dome = (markup: string): string => tagsOf(markup).find((t) => t.name === 'circle' && t.attrs.r === '11')!.attrs.fill;

  it('takes the mix of its three colours', () => {
    expect(dome(draw('rgb-led', {}, { r: 255, g: 0, b: 0 }))).toBe('#ff0000');
    expect(dome(draw('rgb-led', {}, { r: 0, g: 255, b: 0 }))).toBe('#00ff00');
    expect(dome(draw('rgb-led', {}, { r: 255, g: 0, b: 255 }))).toBe('#ff00ff');
    expect(dome(draw('rgb-led', {}, { r: 255, g: 255, b: 255 }))).toBe('#ffffff');
  });

  it('has a halo in its colour only while it is lit', () => {
    const idle = draw('rgb-led');
    const lit = draw('rgb-led', {}, { r: 0, g: 0, b: 128 });
    expect(idle).not.toContain('radialGradient');
    expect(lit).toContain('stop-color="#0000ff"');
    const halo = tagsOf(lit).find((t) => t.name === 'circle' && t.attrs.fill?.startsWith('url('));
    expect(Number(halo?.attrs.opacity)).toBeCloseTo(128 / 255, 2);
    // Dimmer than full blue, but already clearly blue.
    expect(dome(lit)).not.toBe(dome(idle));
    expect(dome(lit)).not.toBe('#0000ff');
  });

  it('draws a common-anode LED like a common-cathode one: the state is light, not pin levels', () => {
    const state = { r: 10, g: 200, b: 30 };
    expect(draw('rgb-led', { common: 'anode' }, state)).toBe(draw('rgb-led', { common: 'cathode' }, state));
  });
});

// ---------------------------------------------------------------------------
// NeoPixel
// ---------------------------------------------------------------------------

describe('NeoPixelView', () => {
  /** Fills of the pixels, in drawing order: the elements with the thin package outline. */
  const fills = (markup: string): string[] =>
    tagsOf(markup)
      .filter((t) => t.attrs['stroke-width'] === '0.6')
      .map((t) => t.attrs.fill);

  it('draws one pixel per pixel of the part, in the colours of the state', () => {
    const ring = draw('neopixel', {}, pixels(8));
    expect(fills(ring)).toEqual(['#ff0000', '#ff8000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#8000ff', '#ff00ff']);
    const idle = fills(draw('neopixel'));
    expect(idle).toHaveLength(8);
    expect(new Set(idle).size).toBe(1);
    expect(idle[0]).not.toBe('#ff0000');
    expect(fills(draw('neopixel', { count: 24 }))).toHaveLength(24);
    expect(fills(draw('neopixel', { shape: 'strip', count: 5 }))).toHaveLength(5);
    expect(fills(draw('neopixel', { shape: 'single', count: 5 }))).toHaveLength(1);
  });

  it('gives each lit pixel a halo of its own colour and leaves dark pixels without one', () => {
    const markup = draw('neopixel', { count: 3 }, { pixels: [0xff0000, 0, 0x0000ff] }, 'ring');
    expect(markup).toContain('<radialGradient id="ring-px0-glow"');
    expect(markup).not.toContain('ring-px1-glow');
    expect(markup).toContain('<radialGradient id="ring-px2-glow"');
    expect(markup).toContain('fill="url(#ring-px0-glow)"');
    expect(markup).toContain('fill="url(#ring-px2-glow)"');
    expect(draw('neopixel')).not.toContain('radialGradient');
  });

  it('shows a dimmed pixel in its own colour, not as a muddy dark one', () => {
    const [dim] = fills(draw('neopixel', { shape: 'single' }, { pixels: [0x280000] }));
    const [off] = fills(draw('neopixel', { shape: 'single' }));
    const red = (hex: string): number => parseInt(hex.slice(1, 3), 16);
    expect(dim).not.toBe(off);
    expect(red(dim)).toBeGreaterThan(red(off) + 40);
    expect(parseInt(dim.slice(3, 5), 16)).toBeLessThan(parseInt(off.slice(3, 5), 16));
  });

  it('draws the three shapes differently', () => {
    const state = pixels(8);
    const ring = draw('neopixel', { shape: 'ring' }, state);
    const strip = draw('neopixel', { shape: 'strip' }, state);
    const single = draw('neopixel', { shape: 'single' }, state);
    expect(new Set([ring, strip, single]).size).toBe(3);
    // A ring has round pixels on a ring-shaped board; a strip has square ones on a tape.
    expect(tagsOf(ring).filter((t) => t.name === 'circle' && t.attrs['stroke-width'] === '0.6')).toHaveLength(8);
    expect(tagsOf(ring).some((t) => t.name === 'circle' && t.attrs.fill === 'none' && t.attrs['stroke-width'] === '14')).toBe(true);
    expect(tagsOf(strip).filter((t) => t.name === 'rect' && t.attrs['stroke-width'] === '0.6')).toHaveLength(8);
  });

  it('survives a state with fewer or more entries than it has pixels', () => {
    expect(fills(draw('neopixel', { count: 4 }, { pixels: [0xff0000] }))).toHaveLength(4);
    expect(fills(draw('neopixel', { count: 2 }, pixels(8)))).toEqual(['#ff0000', '#ff8000']);
  });
});

describe('neoPixelLayout', () => {
  const size = neoPixelPart.def.size;
  const bottom = size.h - TERMINAL_LABEL_BAND;

  it('fits 1 to 24 pixels of every shape inside the body, without overlap', () => {
    for (const shape of ['single', 'ring', 'strip'] as const) {
      for (let count = 1; count <= 24; count++) {
        const layout = neoPixelLayout(shape, count, size);
        const label = `${shape} of ${count}`;
        expect(layout.spots, label).toHaveLength(shape === 'single' ? 1 : count);
        expect(layout.r, label).toBeGreaterThanOrEqual(2.5);
        for (const spot of layout.spots) {
          expect(spot.x - layout.halo, label).toBeGreaterThanOrEqual(0);
          expect(spot.x + layout.halo, label).toBeLessThanOrEqual(size.w);
          expect(spot.y - layout.halo, label).toBeGreaterThanOrEqual(0);
          expect(spot.y + layout.halo, label).toBeLessThanOrEqual(bottom);
        }
        layout.spots.forEach((a, i) => {
          for (const b of layout.spots.slice(i + 1)) {
            expect(Math.hypot(a.x - b.x, a.y - b.y), label).toBeGreaterThanOrEqual(2 * layout.r);
          }
        });
      }
    }
  });

  it('puts the first pixel of a ring at the top and goes round clockwise', () => {
    const { spots, ring } = neoPixelLayout('ring', 4, size);
    expect(ring).not.toBeNull();
    const [top, right, down, left] = spots;
    expect(top).toEqual({ x: ring!.cx, y: ring!.cy - ring!.radius });
    expect(right).toEqual({ x: ring!.cx + ring!.radius, y: ring!.cy });
    expect(down).toEqual({ x: ring!.cx, y: ring!.cy + ring!.radius });
    expect(left).toEqual({ x: ring!.cx - ring!.radius, y: ring!.cy });
  });

  it('lays a strip out from left to right and wraps a long one to a second row', () => {
    const short = neoPixelLayout('strip', STRIP_ROW_MAX, size);
    expect(short.rows).toHaveLength(1);
    expect(new Set(short.spots.map((s) => s.y)).size).toBe(1);
    short.spots.forEach((spot, i) => {
      if (i > 0) expect(spot.x).toBeGreaterThan(short.spots[i - 1].x);
    });

    const long = neoPixelLayout('strip', STRIP_ROW_MAX + 1, size);
    expect(long.rows).toHaveLength(2);
    const firstRow = long.spots.filter((s) => s.y === long.spots[0].y);
    const secondRow = long.spots.filter((s) => s.y !== long.spots[0].y);
    expect(firstRow).toHaveLength(7);
    expect(secondRow).toHaveLength(6);
    expect(secondRow[0].y).toBeGreaterThan(firstRow[0].y);
    // The second row starts again at the left.
    expect(secondRow[0].x).toBe(firstRow[0].x);
    for (const row of long.rows) {
      expect(row.x).toBeGreaterThanOrEqual(0);
      expect(row.x + row.w).toBeLessThanOrEqual(size.w);
      expect(row.y + row.h).toBeLessThanOrEqual(bottom);
    }
  });

  it('treats a nonsense count as one pixel', () => {
    expect(neoPixelLayout('ring', 0, size).spots).toHaveLength(1);
    expect(neoPixelLayout('strip', Number.NaN, size).spots).toHaveLength(1);
  });
});

describe('light arithmetic', () => {
  it('splits a colour into its hue and how bright it is', () => {
    expect(lightOf(0, 0, 0)).toEqual({ level: 0, hue: '#000000' });
    expect(lightOf(255, 0, 0)).toEqual({ level: 1, hue: '#ff0000' });
    expect(lightOf(51, 0, 0)).toEqual({ level: 0.2, hue: '#ff0000' });
    expect(lightOf(100, 50, 0)).toEqual({ level: 100 / 255, hue: '#ff8000' });
    expect(lightOf(300, -5, Number.NaN)).toEqual({ level: 1, hue: '#ff0000' });
    expect(lightOfPacked(0x336699)).toEqual(lightOf(0x33, 0x66, 0x99));
  });

  it('keeps brightness within 0..1 and tints a lens early', () => {
    expect([clamp01(-1), clamp01(0.3), clamp01(2), clamp01(Number.NaN)]).toEqual([0, 0.3, 1, 0]);
    expect(tint(0)).toBe(0);
    expect(tint(1)).toBe(1);
    expect(tint(0.25)).toBe(0.5);
  });
});

// ---------------------------------------------------------------------------
// Buzzer
// ---------------------------------------------------------------------------

describe('BuzzerView', () => {
  const arcs = (markup: string): Tag[] => tagsOf(markup).filter((t) => t.name === 'path' && / A/.test(t.attrs.d));
  const label = (markup: string): string => tagsOf(markup).filter((t) => t.name === 'text').pop()!.text;

  it('shows sound arcs and the pitch while it sounds', () => {
    const silent = draw('buzzer');
    const sounding = draw('buzzer', {}, { freq: 440, level: 0 });
    expect(arcs(silent)).toHaveLength(0);
    expect(arcs(sounding)).toHaveLength(4);
    expect(label(sounding)).toBe('440 Hz');
    expect(label(draw('buzzer', {}, { freq: 2500, level: 1 }))).toBe('2500 Hz');
  });

  it('says which kind of buzzer it is while it is silent', () => {
    expect(label(draw('buzzer'))).toBe('ACTIVE');
    expect(label(draw('buzzer', { kind: 'passive' }))).toBe('PASSIVE');
    // A passive buzzer whose pin is HIGH makes no sound, and shows none.
    expect(draw('buzzer', { kind: 'passive' }, { freq: null, level: 1 })).toBe(draw('buzzer', { kind: 'passive' }));
  });

  it('draws the arcs on both sides of the can', () => {
    const { w } = partModule('buzzer')!.def.size;
    const xs = arcs(draw('buzzer', {}, { freq: 1000, level: 0 })).map((t) => Number(/^M(\S+)/.exec(t.attrs.d)![1]));
    expect(xs.filter((x) => x > w / 2)).toHaveLength(2);
    expect(xs.filter((x) => x < w / 2)).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Relay
// ---------------------------------------------------------------------------

describe('RelayView', () => {
  it('closes its switch and lights its lamp while the relay is on', () => {
    const off = draw('relay');
    const on = draw('relay', {}, { on: true });
    expect(off).toContain('transform="rotate(-30 21 27)"');
    expect(on).toContain('transform="rotate(0 21 27)"');
    expect(off).toContain(`fill="${LED_COLORS.red.off}"`);
    expect(on).toContain(`fill="${LED_COLORS.red.on}"`);
    expect(off).toContain('>OFF</text>');
    expect(on).toContain('>ON</text>');
    const lampGlow = (markup: string): string | undefined =>
      tagsOf(markup).find((t) => t.name === 'circle' && t.attrs.fill?.startsWith('url('))?.attrs.opacity;
    expect(lampGlow(off)).toBe('0');
    expect(lampGlow(on)).toBe('1');
  });

  it('looks the same for both trigger settings: the state already says on or off', () => {
    expect(draw('relay', { trigger: 'low' }, { on: true })).toBe(draw('relay', { trigger: 'high' }, { on: true }));
  });
});

// ---------------------------------------------------------------------------
// 7-segment display
// ---------------------------------------------------------------------------

describe('SevenSegView', () => {
  const ON = '#FF3B30';
  /** Fills of the seven bars and the dot, in state order (the crisp shapes, not their glow). */
  const segmentFills = (markup: string): string[] =>
    tagsOf(markup)
      .filter((t) => (t.name === 'polygon' || (t.name === 'circle' && t.attrs.r === '3')) && t.attrs.fill !== undefined)
      .map((t) => t.attrs.fill);

  it('draws seven bars and a dot, all dark while idle', () => {
    const idle = segmentFills(draw('seven-seg'));
    expect(idle).toHaveLength(8);
    expect(new Set(idle).size).toBe(1);
    expect(idle[0]).not.toBe(ON);
  });

  it('lights exactly the segments of the state', () => {
    for (let i = 0; i < 8; i++) {
      const segments = NO_SEGMENTS.map((_, s) => s === i);
      const fills = segmentFills(draw('seven-seg', {}, { segments }));
      expect(fills.map((fill) => fill === ON), `segment ${i}`).toEqual(segments);
    }
    expect(segmentFills(draw('seven-seg', {}, { segments: ALL_SEGMENTS })).every((fill) => fill === ON)).toBe(true);
  });

  it('makes lit segments glow', () => {
    const glowing = (markup: string): number => {
      const group = /<g filter="url\(#p1-seg-blur\)"[^>]*>(.*?)<\/g>/.exec(markup);
      return group ? tagsOf(group[1]).length : -1;
    };
    expect(draw('seven-seg')).toContain('<filter id="p1-seg-blur"');
    expect(glowing(draw('seven-seg'))).toBe(0);
    expect(glowing(draw('seven-seg', {}, { segments: [false, true, true, false, false, false, false, false] }))).toBe(2);
    expect(glowing(draw('seven-seg', {}, { segments: ALL_SEGMENTS }))).toBe(8);
  });

  it('puts the bars where a digit has them', () => {
    const boxes = tagsOf(draw('seven-seg'))
      .filter((t) => t.name === 'polygon')
      .map((t) => {
        const points = t.attrs.points.split(' ').map((p) => p.split(',').map(Number));
        const xs = points.map((p) => p[0]);
        const ys = points.map((p) => p[1]);
        return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
      });
    const [a, b, c, d, e, f, g] = boxes;
    // a on top, g in the middle, d at the bottom, all on the digit's centre line.
    expect(a.y).toBeLessThan(g.y);
    expect(g.y).toBeLessThan(d.y);
    expect(a.x).toBe(g.x);
    expect(d.x).toBe(g.x);
    // b and c on the right (b above c), f and e on the left (f above e).
    expect(b.x).toBeGreaterThan(g.x);
    expect(c.x).toBe(b.x);
    expect(b.y).toBeLessThan(c.y);
    expect(f.x).toBeLessThan(g.x);
    expect(e.x).toBe(f.x);
    expect(f.y).toBeLessThan(e.y);
    expect(b.y).toBe(f.y);
    expect(c.y).toBe(e.y);
  });

  it('survives a state with too few entries', () => {
    expect(segmentFills(draw('seven-seg', {}, { segments: [true] })).map((fill) => fill === ON)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});
