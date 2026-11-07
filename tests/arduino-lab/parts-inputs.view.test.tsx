/**
 * Smoke tests for the drawings of the "inputs" part family
 * (docs/ARDUINO_LAB.md §6): every view is rendered to static markup inside
 * an <svg>, once idle and once pressed / flipped / moved, and the two must
 * differ in the way a student would see. The states come from real runtimes
 * (`buildCircuit()` + `setControl()`), so the tests also show that a view
 * draws what its part reports. The pointer handlers are found by walking the
 * element tree a view returns and are called with stand-in pointer events.
 */
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AnalogSensorView,
  ButtonView,
  DigitalSensorView,
  INPUT_VIEWS,
  JoystickView,
  LdrView,
  PotentiometerView,
  SlideSwitchView,
} from '@/components/arduino-lab/parts/inputs';
import type { PartView, PartViewProps } from '@/components/arduino-lab/parts/types';
import { buildCircuit } from '@/lib/arduino-lab/circuit/build';
import { defaultProps, defaultValues, partModule } from '@/lib/arduino-lab/circuit/catalog';
import { TERMINAL_LABEL_BAND } from '@/lib/arduino-lab/circuit/layout';
import {
  ANALOG_SENSOR_KINDS,
  BUTTON_COLORS,
  DIGITAL_SENSOR_KINDS,
  INPUT_PARTS,
} from '@/lib/arduino-lab/circuit/parts/inputs';
import type { Circuit, Part, PartModule, PartProps, PartValues } from '@/lib/arduino-lab/circuit/types';
import { VirtualClock } from '@/lib/arduino-lab/engine/runtime/clock';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A correct wiring of each part type: terminal id -> header hole. */
const WIRING: Record<string, Record<string, string>> = {
  button: { vcc: '5V', sig: 'D2', gnd: 'GND.1' },
  'slide-switch': { vcc: '5V', sig: 'D4', gnd: 'GND.2' },
  potentiometer: { vcc: '5V', sig: 'A0', gnd: 'GND.1' },
  ldr: { vcc: '5V', sig: 'A1', gnd: 'GND.1' },
  'digital-sensor': { vcc: '5V', gnd: 'GND.1', out: 'D7' },
  'analog-sensor': { vcc: '5V', gnd: 'GND.1', out: 'A2' },
  joystick: { gnd: 'GND.1', vcc: '5V', vrx: 'A0', vry: 'A1', sw: 'D2' },
};

function moduleOf(type: string): PartModule {
  const mod = partModule(type);
  if (!mod) throw new Error(`unknown part type ${type}`);
  return mod;
}

function viewOf(type: string): PartView {
  const view = INPUT_VIEWS[type];
  if (!view) throw new Error(`part type ${type} has no drawing`);
  return view;
}

interface Scene {
  /** Settings of the part, on top of the defaults of its type. */
  props?: PartProps;
  /** Control positions, on top of the defaults of its type. */
  controls?: PartValues;
  /** The simulation is running (default false: the circuit is being edited). */
  running?: boolean;
  /** The part is wired correctly (default true). */
  working?: boolean;
  id?: string;
  onControl?: (key: string, value: number | boolean) => void;
}

/**
 * What the canvas hands a view. Running and working, the state is the live
 * state of a real runtime after the controls were moved; otherwise it is the
 * module's idle state, exactly as the canvas does it.
 */
function viewProps(type: string, scene: Scene = {}): PartViewProps {
  const mod = moduleOf(type);
  const { def } = mod;
  const props = { ...defaultProps(def), ...(scene.props ?? {}) };
  const values = { ...defaultValues(def), ...(scene.controls ?? {}) };
  const part: Part = { id: scene.id ?? 'p1', type, label: `${def.labelPrefix} 1`, x: 0, y: 0, props: scene.props ?? {} };
  const running = scene.running ?? false;
  const working = scene.working ?? true;

  let state: unknown = mod.idle(props, values);
  if (running && working) {
    const wires = Object.entries(WIRING[type])
      .filter(([terminal]) => def.terminals(props).some((t) => t.id === terminal))
      .map(([terminal, pin]) => ({ id: `${part.id}:${terminal}`, part: part.id, terminal, pin }));
    const circuit: Circuit = { board: 'uno', parts: [part], wires };
    const built = buildCircuit(circuit, new VirtualClock());
    const runtime = built.parts.get(part.id)?.runtime;
    if (!runtime) throw new Error(`${type} was not built: ${built.issues.map((i) => i.message).join(' | ')}`);
    for (const [key, value] of Object.entries(scene.controls ?? {})) runtime.setControl(key, value);
    state = runtime.state();
  }
  return { part, def, props, state, values, running, working, onControl: scene.onControl ?? (() => {}) };
}

/** The markup of a part's body, drawn the way the canvas draws it: inside an <svg>. */
function draw(type: string, scene: Scene = {}): string {
  const View = viewOf(type);
  return renderToStaticMarkup(
    <svg>
      <View {...viewProps(type, scene)} />
    </svg>,
  );
}

type Host = ReactElement<Record<string, unknown>>;

/** Every SVG element a view draws, with the components in between called (views are plain functions). */
function hostElements(node: ReactNode, out: Host[] = []): Host[] {
  if (Array.isArray(node)) {
    for (const child of node) hostElements(child, out);
    return out;
  }
  if (!isValidElement(node)) return out;
  const element = node as Host;
  if (typeof element.type === 'function') {
    return hostElements((element.type as (props: unknown) => ReactNode)(element.props), out);
  }
  out.push(element);
  return hostElements(element.props.children as ReactNode, out);
}

/** The elements of a view that react to the pointer. */
function operable(type: string, scene: Scene): Host[] {
  return hostElements(viewOf(type)(viewProps(type, scene))).filter((el) => typeof el.props.onPointerDown === 'function');
}

/**
 * A stand-in for the pointer event React would deliver. `captured` says
 * whether the element it is delivered to holds the capture of the pointer.
 */
function pointer(init: { button?: number; buttons?: number; captured?: boolean } = {}) {
  return {
    button: init.button ?? 0,
    buttons: init.buttons ?? 1,
    pointerId: 7,
    stopPropagation: vi.fn(),
    currentTarget: { setPointerCapture: vi.fn(), hasPointerCapture: vi.fn(() => init.captured ?? false) },
  };
}

type PointerHandler = (event: ReturnType<typeof pointer>) => void;
const handler = (element: Host, name: string): PointerHandler => element.props[name] as PointerHandler;

interface TextRun {
  x: number;
  y: number;
  size: number;
  text: string;
}

/** Every piece of text in a drawing, with where and how big it is printed. */
function textRuns(markup: string): TextRun[] {
  const runs: TextRun[] = [];
  for (const match of markup.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)) {
    const attr = (name: string): number => Number(new RegExp(`(?:^| )${name}="([^"]*)"`).exec(match[1])?.[1]);
    const text = match[2].replace(/&[a-z]+;|&#x?[0-9a-f]+;/gi, 'x');
    runs.push({ x: attr('x'), y: attr('y'), size: attr('font-size'), text });
  }
  return runs;
}

/** The `id`s a drawing defines and the ones it points at with `url(#…)`. */
function idsOf(markup: string): { defined: string[]; used: string[] } {
  return {
    defined: [...markup.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]),
    used: [...markup.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]),
  };
}

/**
 * Scenes that between them show every picture, every wording and the widest
 * numbers each view can print.
 */
const SCENES: Array<{ name: string; type: string; scene: Scene }> = [
  ...BUTTON_COLORS.map((color) => ({ name: `button, ${color}`, type: 'button', scene: { props: { color } } })),
  { name: 'button, pull-up, held', type: 'button', scene: { props: { wiring: 'pullup' }, controls: { pressed: true }, running: true } },
  { name: 'button, no resistor', type: 'button', scene: { props: { wiring: 'none' } } },
  { name: 'slide switch, off', type: 'slide-switch', scene: {} },
  { name: 'slide switch, no resistor, on', type: 'slide-switch', scene: { props: { wiring: 'none' }, controls: { on: true }, running: true } },
  { name: 'potentiometer, 0', type: 'potentiometer', scene: { controls: { position: 0 } } },
  { name: 'potentiometer, 1023', type: 'potentiometer', scene: { controls: { position: 1023 }, running: true } },
  { name: 'light sensor, dark', type: 'ldr', scene: { controls: { light: 0 } } },
  { name: 'light sensor, bright', type: 'ldr', scene: { controls: { light: 100 }, running: true } },
  ...DIGITAL_SENSOR_KINDS.flatMap(({ kind }) => [
    { name: `digital sensor, ${kind}, idle`, type: 'digital-sensor', scene: { props: { kind } } },
    { name: `digital sensor, ${kind}, active`, type: 'digital-sensor', scene: { props: { kind }, controls: { active: true }, running: true } },
  ]),
  ...ANALOG_SENSOR_KINDS.flatMap(({ kind }) => [
    { name: `analog sensor, ${kind}, 0`, type: 'analog-sensor', scene: { props: { kind }, controls: { level: 0 } } },
    { name: `analog sensor, ${kind}, 1023`, type: 'analog-sensor', scene: { props: { kind }, controls: { level: 1023 }, running: true } },
  ]),
  { name: 'joystick, at rest', type: 'joystick', scene: {} },
  { name: 'joystick, in a corner, pushed', type: 'joystick', scene: { controls: { x: 1023, y: 1023, pressed: true }, running: true } },
];

// ---------------------------------------------------------------------------
// Every view
// ---------------------------------------------------------------------------

describe('inputs family: drawings', () => {
  it('has a drawing for every part type of the family, and for nothing else', () => {
    expect(Object.keys(INPUT_VIEWS)).toEqual(INPUT_PARTS.map((m) => m.def.type));
    expect(INPUT_VIEWS).toEqual({
      button: ButtonView,
      'slide-switch': SlideSwitchView,
      potentiometer: PotentiometerView,
      ldr: LdrView,
      'digital-sensor': DigitalSensorView,
      'analog-sensor': AnalogSensorView,
      joystick: JoystickView,
    });
  });

  for (const { name, type, scene } of SCENES) {
    describe(name, () => {
      const { w, h } = moduleOf(type).def.size;

      it('starts with the module board, drawn at the size of the part', () => {
        expect(draw(type, scene).startsWith(`<svg><g><g><rect x="0" y="0" width="${w}" height="${h}" rx="6"`)).toBe(true);
      });

      it('prints text that is big enough, fits on the board and stays out of the label strip', () => {
        const runs = textRuns(draw(type, scene));
        expect(runs.length).toBeGreaterThan(0);
        for (const run of runs) {
          expect(run.text.trim().length).toBeGreaterThan(0);
          expect(run.size).toBeGreaterThanOrEqual(7);
          // Centred text; a bold sans-serif letter is at most about 0.62 of its size wide on average.
          const halfWidth = (run.text.length * run.size * 0.62) / 2;
          expect(run.x - halfWidth).toBeGreaterThanOrEqual(0);
          expect(run.x + halfWidth).toBeLessThanOrEqual(w);
          expect(run.y - run.size).toBeGreaterThanOrEqual(0);
          expect(run.y).toBeLessThanOrEqual(h - TERMINAL_LABEL_BAND - 2);
        }
      });

      it('draws nothing that is not a number', () => {
        expect(draw(type, scene)).not.toMatch(/NaN|undefined|Infinity|null/);
      });

      it('gives the same markup for the same props', () => {
        expect(draw(type, scene)).toBe(draw(type, scene));
      });

      it('names what it defines after the part, so two parts never share a gradient', () => {
        const one = idsOf(draw(type, { ...scene, id: 'part-a' }));
        const two = idsOf(draw(type, { ...scene, id: 'part-b' }));
        for (const id of one.defined) expect(id.startsWith('part-a-')).toBe(true);
        for (const id of two.defined) expect(id.startsWith('part-b-')).toBe(true);
        expect(new Set(one.defined).size).toBe(one.defined.length);
        for (const id of one.used) expect(one.defined).toContain(id);
        for (const id of two.used) expect(two.defined).toContain(id);
      });

      it('cannot be operated while the circuit is being edited', () => {
        const editing = { ...scene, running: false };
        expect(draw(type, editing)).not.toContain('cursor');
        const handlers = hostElements(viewOf(type)(viewProps(type, editing))).flatMap((el) =>
          Object.keys(el.props).filter((key) => /^on[A-Z]/.test(key)),
        );
        expect(handlers).toEqual([]);
      });
    });
  }

  it('offers the pointer exactly on the parts that are pressed or flipped on the body', () => {
    const offers = Object.fromEntries(
      INPUT_PARTS.map((m) => [m.def.type, draw(m.def.type, { running: true }).includes('cursor:pointer')]),
    );
    const onTheBody = Object.fromEntries(
      INPUT_PARTS.map((m) => [m.def.type, m.def.controls.some((c) => c.kind === 'momentary' || c.kind === 'toggle')]),
    );
    expect(offers).toEqual(onTheBody);
    expect(offers).toMatchObject({ button: true, potentiometer: false, ldr: false, 'analog-sensor': false });
  });

  it('draws no sliders: range controls belong to the canvas', () => {
    for (const { type, scene } of SCENES) expect(draw(type, scene)).not.toMatch(/<input|foreignObject/);
  });
});

// ---------------------------------------------------------------------------
// Push button
// ---------------------------------------------------------------------------

describe('button drawing', () => {
  it('sinks and darkens the cap while it is held', () => {
    const up = draw('button', { running: true });
    const held = draw('button', { running: true, controls: { pressed: true } });
    expect(up).not.toBe(held);
    expect(up).toContain('r="12" fill="#EF4444"');
    expect(held).toContain('r="10.5" fill="#B91C1C"');
    expect(held).not.toContain('#EF4444');
  });

  it('draws a stored press when nothing runs', () => {
    expect(draw('button', { controls: { pressed: true } })).toContain('r="10.5" fill="#B91C1C"');
  });

  it('gives each colour a cap of its own', () => {
    const caps = BUTTON_COLORS.map((color) => /r="12" fill="(#[0-9A-F]{6})"/.exec(draw('button', { props: { color } }))?.[1]);
    expect(caps.every((fill) => typeof fill === 'string')).toBe(true);
    expect(new Set(caps).size).toBe(BUTTON_COLORS.length);
  });

  it('prints the resistor the module carries', () => {
    expect(draw('button')).toContain('PULL-DOWN');
    expect(draw('button', { props: { wiring: 'pullup' } })).toContain('PULL-UP');
    expect(draw('button', { props: { wiring: 'none' } })).toContain('NO RESISTOR');
  });

  it('is pressed for as long as the pointer is down on the cap', () => {
    const onControl = vi.fn();
    const [cap, ...others] = operable('button', { running: true, onControl });
    expect(others).toEqual([]);

    const down = pointer();
    handler(cap, 'onPointerDown')(down);
    expect(onControl.mock.calls).toEqual([['pressed', true]]);
    expect(down.stopPropagation).toHaveBeenCalled();
    expect(down.currentTarget.setPointerCapture).toHaveBeenCalledWith(7);

    // The browser sends the pointer going up, then takes the capture back: one release, not two.
    handler(cap, 'onPointerUp')(pointer({ buttons: 0, captured: true }));
    handler(cap, 'onLostPointerCapture')(pointer({ buttons: 0 }));
    expect(onControl.mock.calls).toEqual([
      ['pressed', true],
      ['pressed', false],
    ]);
  });

  it('lets go when a captured press is cancelled', () => {
    const onControl = vi.fn();
    const [cap] = operable('button', { running: true, controls: { pressed: true }, onControl });
    handler(cap, 'onPointerCancel')(pointer({ buttons: 0, captured: true }));
    handler(cap, 'onLostPointerCapture')(pointer({ buttons: 0 }));
    expect(onControl.mock.calls).toEqual([['pressed', false]]);
  });

  it('still presses and lets go when the pointer cannot be captured', () => {
    for (const name of ['onPointerUp', 'onPointerCancel']) {
      const onControl = vi.fn();
      const [cap] = operable('button', { running: true, onControl });
      const down = pointer();
      down.currentTarget.setPointerCapture.mockImplementation(() => {
        throw new Error('no such pointer');
      });
      handler(cap, 'onPointerDown')(down);
      handler(cap, name)(pointer({ buttons: 0 }));
      expect(onControl.mock.calls).toEqual([
        ['pressed', true],
        ['pressed', false],
      ]);
    }
  });

  it('without a capture, lets go when the pointer slides off while down, but not when it only hovers past', () => {
    const onControl = vi.fn();
    const [cap] = operable('button', { running: true, onControl });
    handler(cap, 'onPointerLeave')(pointer({ buttons: 0 }));
    handler(cap, 'onPointerLeave')(pointer({ buttons: 1, captured: true }));
    expect(onControl).not.toHaveBeenCalled();
    handler(cap, 'onPointerLeave')(pointer({ buttons: 1 }));
    expect(onControl.mock.calls).toEqual([['pressed', false]]);
  });

  it('ignores the right mouse button, going down and coming up', () => {
    const onControl = vi.fn();
    const [cap] = operable('button', { running: true, onControl });
    const down = pointer({ button: 2, buttons: 2 });
    handler(cap, 'onPointerDown')(down);
    handler(cap, 'onPointerUp')(pointer({ button: 2, buttons: 0 }));
    expect(onControl).not.toHaveBeenCalled();
    // Not ours: the press is left for the canvas to deal with.
    expect(down.stopPropagation).not.toHaveBeenCalled();
    expect(down.currentTarget.setPointerCapture).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Slide switch
// ---------------------------------------------------------------------------

describe('slide switch drawing', () => {
  it('moves the lever to the other side when it is on', () => {
    const off = draw('slide-switch', { running: true });
    const on = draw('slide-switch', { running: true, controls: { on: true } });
    expect(off).toContain('transform="translate(0 0)"');
    expect(on).toContain('transform="translate(20 0)"');
    expect(off).toContain('OFF');
    expect(off).toContain('ON');
  });

  it('keeps the lever where it was left when nothing runs', () => {
    expect(draw('slide-switch', { controls: { on: true } })).toContain('transform="translate(20 0)"');
  });

  it('flips with a press: on when it is off, off when it is on', () => {
    const onControl = vi.fn();
    const [lever, ...others] = operable('slide-switch', { running: true, onControl });
    expect(others).toEqual([]);
    handler(lever, 'onPointerDown')(pointer());
    expect(onControl.mock.calls).toEqual([['on', true]]);

    onControl.mockClear();
    const [leverOn] = operable('slide-switch', { running: true, controls: { on: true }, onControl });
    handler(leverOn, 'onPointerDown')(pointer());
    handler(leverOn, 'onPointerDown')(pointer({ button: 2 }));
    expect(onControl.mock.calls).toEqual([['on', false]]);
  });
});

// ---------------------------------------------------------------------------
// Potentiometer and light sensor
// ---------------------------------------------------------------------------

describe('potentiometer drawing', () => {
  it('turns the knob with the value: lower left at 0, lower right at 1023', () => {
    const low = draw('potentiometer', { running: true, controls: { position: 0 } });
    const high = draw('potentiometer', { running: true, controls: { position: 1023 } });
    expect(low).toContain('transform="rotate(-135 32 32)"');
    expect(high).toContain('transform="rotate(135 32 32)"');
  });

  it('points straight up in the middle and prints the value the sketch reads', () => {
    const middle = draw('potentiometer');
    expect(middle).toContain('transform="rotate(0.13 32 32)"');
    expect(textRuns(middle).map((run) => run.text)).toEqual(['512']);
    expect(textRuns(draw('potentiometer', { running: true, controls: { position: 77 } })).map((run) => run.text)).toEqual(['77']);
  });

  it('keeps the knob where it was left when nothing runs', () => {
    expect(draw('potentiometer', { controls: { position: 1023 } })).toContain('transform="rotate(135 32 32)"');
  });
});

describe('light sensor drawing', () => {
  /** Opacity of the halo: the circle filled with the part's glow gradient. */
  const halo = (markup: string): number => Number(/fill="url\(#p1-glow\)" opacity="([^"]+)"/.exec(markup)?.[1]);

  it('makes the halo stronger with more light', () => {
    expect(halo(draw('ldr', { running: true, controls: { light: 0 } }))).toBe(0);
    expect(halo(draw('ldr', { running: true }))).toBe(0.6);
    expect(halo(draw('ldr', { running: true, controls: { light: 100 } }))).toBe(1);
  });

  it('prints the number the sketch reads, in either direction', () => {
    const reading = (scene: Scene): string[] => textRuns(draw('ldr', scene)).map((run) => run.text);
    expect(reading({ running: true })).toEqual(['580']);
    expect(reading({ running: true, props: { direction: 'brighter-lower' } })).toEqual(['400']);
    expect(reading({ controls: { light: 100 } })).toEqual(['940']);
  });
});

// ---------------------------------------------------------------------------
// Digital sensor
// ---------------------------------------------------------------------------

describe('digital sensor drawing', () => {
  for (const info of DIGITAL_SENSOR_KINDS) {
    it(`${info.kind}: the picture and the words change while it senses something`, () => {
      const idle = draw('digital-sensor', { props: { kind: info.kind }, running: true });
      const active = draw('digital-sensor', { props: { kind: info.kind }, running: true, controls: { active: true } });
      expect(textRuns(idle).map((run) => run.text)).toContain(info.idle);
      expect(textRuns(active).map((run) => run.text)).toContain(info.active);
      expect(idle).not.toContain(info.active);

      // More than the words and the indicator LED: the picture itself is different.
      const picture = (markup: string): string =>
        markup.slice(markup.indexOf('fill="transparent"'), markup.lastIndexOf('<text'));
      expect(picture(idle).length).toBeGreaterThan(100);
      expect(picture(active)).not.toBe(picture(idle));
    });
  }

  it('has a picture of its own for every kind', () => {
    const pictures = DIGITAL_SENSOR_KINDS.map(({ kind }) => {
      const markup = draw('digital-sensor', { props: { kind } });
      return markup.slice(markup.indexOf('fill="transparent"'), markup.lastIndexOf('<text'));
    });
    expect(new Set(pictures).size).toBe(DIGITAL_SENSOR_KINDS.length);
  });

  it('draws an unknown kind as the default one', () => {
    expect(draw('digital-sensor', { props: { kind: 'laser' } })).toBe(draw('digital-sensor', { props: { kind: 'pir' } }));
  });

  it('lights its indicator LED only while it runs, works and senses something', () => {
    const lit = 'fill="#FF3B30" stroke';
    const dark = 'fill="#7A2A26" stroke';
    expect(draw('digital-sensor', { running: true, controls: { active: true } })).toContain(lit);
    expect(draw('digital-sensor', { running: true })).toContain(dark);
    expect(draw('digital-sensor', { controls: { active: true } })).toContain(dark);
    expect(draw('digital-sensor', { running: true, working: false, controls: { active: true } })).toContain(dark);
  });

  it('shows the same picture whichever level the output takes', () => {
    const high = draw('digital-sensor', { running: true, controls: { active: true } });
    const low = draw('digital-sensor', { running: true, controls: { active: true }, props: { activeLevel: 'low' } });
    expect(low).toBe(high);
  });

  it('switches with a press anywhere on the body', () => {
    const onControl = vi.fn();
    const [body, ...others] = operable('digital-sensor', { running: true, onControl });
    expect(others).toEqual([]);
    handler(body, 'onPointerDown')(pointer());
    expect(onControl.mock.calls).toEqual([['active', true]]);

    onControl.mockClear();
    const [sensing] = operable('digital-sensor', { running: true, controls: { active: true }, onControl });
    handler(sensing, 'onPointerDown')(pointer());
    expect(onControl.mock.calls).toEqual([['active', false]]);
  });

  it('can still be switched while it is mis-wired, so the control is where the student left it', () => {
    const onControl = vi.fn();
    const [body] = operable('digital-sensor', { running: true, working: false, onControl });
    handler(body, 'onPointerDown')(pointer());
    expect(onControl.mock.calls).toEqual([['active', true]]);
  });
});

// ---------------------------------------------------------------------------
// Analog sensor
// ---------------------------------------------------------------------------

describe('analog sensor drawing', () => {
  /** Height of the coloured column in the gauge (the tube itself is 34 high, 32 inside). */
  const column = (markup: string): number => Number(/width="8" height="([^"]+)" rx="2"/.exec(markup)?.[1]);

  it('fills the gauge with the level', () => {
    expect(column(draw('analog-sensor', { running: true, controls: { level: 0 } }))).toBe(0);
    expect(column(draw('analog-sensor', { running: true }))).toBeCloseTo(16, 0);
    expect(column(draw('analog-sensor', { running: true, controls: { level: 1023 } }))).toBe(32);
  });

  it('prints the number the sketch reads', () => {
    const texts = (scene: Scene): string[] => textRuns(draw('analog-sensor', scene)).map((run) => run.text);
    expect(texts({ running: true })).toEqual(['ANALOG', '512']);
    expect(texts({ running: true, controls: { level: 800 }, props: { kind: 'gas' } })).toEqual(['GAS', '800']);
    expect(texts({ controls: { level: 3 } })).toEqual(['ANALOG', '3']);
  });

  it('a temperature sensor also prints degrees C: 10 mV per degree against 5 V', () => {
    const texts = (level: number): string[] =>
      textRuns(draw('analog-sensor', { running: true, props: { kind: 'temperature' }, controls: { level } })).map((run) => run.text);
    expect(texts(51)).toEqual(['24.9 °C', '51']);
    expect(texts(205)).toEqual(['100.1 °C', '205']);
    expect(texts(0)).toEqual(['0.0 °C', '0']);
  });

  it('only a temperature sensor talks about degrees', () => {
    for (const { kind } of ANALOG_SENSOR_KINDS) {
      const markup = draw('analog-sensor', { props: { kind } });
      expect(markup.includes('°C')).toBe(kind === 'temperature');
    }
  });

  it('has a picture and a gauge colour of its own for every kind', () => {
    const drawings = ANALOG_SENSOR_KINDS.map(({ kind }) => draw('analog-sensor', { props: { kind } }));
    // Everything drawn before the gauge's tube is the picture of the sensor.
    const pictures = drawings.map((markup) => markup.slice(0, markup.indexOf('rx="3" fill="#0B1626"')));
    const colours = drawings.map((markup) => /width="8" height="[^"]+" rx="2" fill="([^"]+)"/.exec(markup)?.[1]);
    expect(new Set(pictures).size).toBe(ANALOG_SENSOR_KINDS.length);
    expect(new Set(colours).size).toBe(ANALOG_SENSOR_KINDS.length);
  });

  it('draws an unknown kind as the plain module', () => {
    expect(draw('analog-sensor', { props: { kind: 'plasma' } })).toBe(draw('analog-sensor', { props: { kind: 'generic' } }));
  });
});

// ---------------------------------------------------------------------------
// Joystick
// ---------------------------------------------------------------------------

describe('joystick drawing', () => {
  /** Where the cap sits relative to the middle of the well. */
  const capAt = (scene: Scene): string | undefined => /transform="translate\(([^)]+)\)"/.exec(draw('joystick', scene))?.[1];

  it('rests in the middle', () => {
    expect(capAt({ running: true })).toBe('0 0');
    expect(capAt({})).toBe('0 0');
  });

  it('moves the cap right with a higher X and up with a higher Y', () => {
    expect(capAt({ running: true, controls: { x: 1023 } })).toBe('8.98 0');
    expect(capAt({ running: true, controls: { x: 0 } })).toBe('-9 0');
    expect(capAt({ running: true, controls: { y: 1023 } })).toBe('0 -8.98');
    expect(capAt({ running: true, controls: { y: 0 } })).toBe('0 9');
    expect(capAt({ controls: { x: 0, y: 1023 } })).toBe('-9 -8.98');
  });

  it('keeps the cap on the module however far the stick goes', () => {
    // From the centre the well reaches 24 and the housing 28; the cap is 13 wide and travels 9.
    const [dx, dy] = (capAt({ running: true, controls: { x: 1023, y: 0 } }) ?? '').split(' ').map(Number);
    expect(Math.abs(dx) + 13).toBeLessThanOrEqual(24);
    expect(Math.abs(dy) + 13).toBeLessThanOrEqual(24);
    expect(Math.hypot(dx, dy) + 13).toBeLessThanOrEqual(28);
  });

  it('prints both readings', () => {
    const markup = draw('joystick', { running: true, controls: { x: 100, y: 900 } });
    expect(textRuns(markup).map((run) => run.text)).toEqual(['X 100', 'Y 900']);
  });

  it('sinks the cap while the stick is pushed down', () => {
    const up = draw('joystick', { running: true });
    const pushed = draw('joystick', { running: true, controls: { pressed: true } });
    expect(up).toContain('r="13" fill="url(#p1-cap)"');
    expect(pushed).toContain('r="11.5" fill="#1F2937"');
    expect(pushed).not.toBe(up);
  });

  it('clicks for as long as the pointer is down on the cap', () => {
    const onControl = vi.fn();
    const [cap, ...others] = operable('joystick', { running: true, onControl });
    expect(others).toEqual([]);
    handler(cap, 'onPointerDown')(pointer());
    handler(cap, 'onPointerUp')(pointer({ buttons: 0, captured: true }));
    handler(cap, 'onLostPointerCapture')(pointer({ buttons: 0 }));
    expect(onControl.mock.calls).toEqual([
      ['pressed', true],
      ['pressed', false],
    ]);
  });
});
