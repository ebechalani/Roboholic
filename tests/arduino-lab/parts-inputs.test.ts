/**
 * Behaviour tests for the "inputs" part family (docs/ARDUINO_LAB.md §5):
 * push button, slide switch, potentiometer, light sensor, the digital and
 * analog sensor modules and the joystick.
 *
 * Small circuits are built with `buildCircuit()` on a virtual clock, their
 * controls are moved with `setControl()`, and the tests assert on what a
 * sketch sees (`digitalRead` / `analogRead`, directly on the board or through
 * a real sketch) and on what `checkCircuit()` says about the wiring.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_LED_ID, buildCircuit, checkCircuit } from '@/lib/arduino-lab/circuit/build';
import { PART_MODULES, defaultProps, defaultValues, partModule } from '@/lib/arduino-lab/circuit/catalog';
import { TERMINAL_PITCH, TERMINAL_STUB } from '@/lib/arduino-lab/circuit/layout';
import {
  ANALOG_SENSOR_KINDS,
  DIGITAL_SENSOR_KINDS,
  INPUT_PARTS,
  activeLevelOf,
  analogSensorKind,
  analogSensorPart,
  buttonPart,
  digitalSensorKind,
  digitalSensorPart,
  joystickPart,
  ldrPart,
  lm35Celsius,
  potentiometerPart,
  slideSwitchPart,
  wiringOf,
} from '@/lib/arduino-lab/circuit/parts/inputs';
import type {
  Circuit,
  CircuitIssue,
  Part,
  PartProps,
  PartRuntime,
  PartValues,
  PropDef,
  Wire,
} from '@/lib/arduino-lab/circuit/types';
import { AnalogSensorPeripheral } from '@/lib/arduino-lab/engine/peripherals/analog-sensor';
import { ButtonPeripheral } from '@/lib/arduino-lab/engine/peripherals/button';
import { DigitalSensorPeripheral } from '@/lib/arduino-lab/engine/peripherals/digital-sensor';
import { JoystickPeripheral } from '@/lib/arduino-lab/engine/peripherals/joystick';
import { PotLdrPeripheral, ldrDividerAdc } from '@/lib/arduino-lab/engine/peripherals/potldr';
import { Board } from '@/lib/arduino-lab/engine/runtime/board';
import { VirtualClock } from '@/lib/arduino-lab/engine/runtime/clock';
import { Executor } from '@/lib/arduino-lab/engine/runtime/executor';
import { transpile } from '@/lib/arduino-lab/engine/transpiler';
import type { ConsoleMessage, ExecutorStatus, LedPeripheral } from '@/lib/arduino-lab/engine/types';
import { A, PERIPHERAL_IDS } from '@/lib/arduino-lab/engine/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Auto-label of each part type, as the palette would give it. */
const LABELS: Record<string, string> = {
  button: 'Button 1',
  'slide-switch': 'Switch 1',
  potentiometer: 'Pot 1',
  ldr: 'Light sensor 1',
  'digital-sensor': 'Sensor 1',
  'analog-sensor': 'Sensor 1',
  joystick: 'Joystick 1',
};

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

/** A button or switch without a resistor has no '+' pin. */
const BARE_CONTACT = { sig: 'D2', gnd: 'GND.1' };

function makePart(type: string, props: PartProps = {}, id = 'p1', label = LABELS[type] ?? type): Part {
  return { id, type, label, x: 0, y: 0, props };
}

/** A circuit of parts, each with its wires given as terminal id -> header hole. */
function circuitOf(...entries: Array<[part: Part, wires: Record<string, string>]>): Circuit {
  const wires: Wire[] = [];
  for (const [part, map] of entries) {
    for (const [terminal, pin] of Object.entries(map)) {
      wires.push({ id: `${part.id}:${terminal}`, part: part.id, terminal, pin });
    }
  }
  return { board: 'uno', parts: entries.map(([part]) => part), wires };
}

/** One correctly wired part of a type (id 'p1'). */
function wired(type: string, props: PartProps = {}, wires: Record<string, string> = WIRING[type]): Circuit {
  return circuitOf([makePart(type, props), wires]);
}

/** Build a circuit for a run and hand back its board and the runtime of part 'p1'. */
function start(circuit: Circuit, values: Record<string, PartValues> = {}) {
  const clock = new VirtualClock({ yieldCostMs: 0.02 });
  const built = buildCircuit(circuit, clock, values);
  const runtimeOf = (id: string): PartRuntime => {
    const runtime = built.parts.get(id)?.runtime;
    if (!runtime) throw new Error(`part '${id}' was not built: ${built.issues.map((i) => i.message).join(' | ')}`);
    return runtime;
  };
  const first = circuit.parts[0];
  return {
    built,
    board: built.board,
    clock,
    runtimeOf,
    /** Runtime of the first part of the circuit. */
    get runtime(): PartRuntime {
      return runtimeOf(first.id);
    },
  };
}

interface SketchRun {
  serial: string;
  /** The serial output split into trimmed, non-empty lines. */
  lines: string[];
  console: ConsoleMessage[];
  status: ExecutorStatus;
}

/** Transpile a sketch and run setup() and `loops` passes of loop() on an already built board. */
async function runSketch(board: Board, source: string, loops = 3): Promise<SketchRun> {
  const result = transpile(source);
  if (!result.ok) {
    throw new Error(`transpile failed: ${result.errors.map((e) => `${e.line}:${e.column} ${e.message}`).join('; ')}`);
  }
  let serial = '';
  const unsubscribe = board.serial.onTx((text) => {
    serial += text;
  });
  const messages: ConsoleMessage[] = [];
  const executor = new Executor({ board, maxLoops: loops, onConsole: (m) => messages.push(m), lineMap: result.lineMap });
  await executor.run(result.js);
  unsubscribe();
  const lines = serial
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return { serial, lines, console: messages, status: executor.status };
}

const errorsOf = (issues: readonly CircuitIssue[]): CircuitIssue[] => issues.filter((i) => i.severity === 'error');
const warningsOf = (issues: readonly CircuitIssue[]): CircuitIssue[] => issues.filter((i) => i.severity === 'warning');

/** The values a 'select' setting offers. */
function optionsOf(props: readonly PropDef[], key: string): string[] {
  const prop = props.find((p) => p.key === key);
  if (!prop || prop.kind !== 'select') throw new Error(`no select setting '${key}'`);
  return prop.options.map((o) => o.value);
}

/** The built-in LED on pin 13, which the sketches below use as their output. */
function builtinLed(board: Board): LedPeripheral {
  const led = board.getPeripheral<LedPeripheral>(BUILTIN_LED_ID);
  if (!led) throw new Error('the board has no built-in LED');
  return led;
}

// ---------------------------------------------------------------------------
// The family as the catalogue sees it
// ---------------------------------------------------------------------------

describe('inputs family: catalogue', () => {
  it('lists the seven part types in palette order', () => {
    expect(INPUT_PARTS.map((m) => m.def.type)).toEqual([
      'button',
      'slide-switch',
      'potentiometer',
      'ldr',
      'digital-sensor',
      'analog-sensor',
      'joystick',
    ]);
    expect(INPUT_PARTS).toEqual([
      buttonPart,
      slideSwitchPart,
      potentiometerPart,
      ldrPart,
      digitalSensorPart,
      analogSensorPart,
      joystickPart,
    ]);
  });

  it('is part of the catalogue, in the same order', () => {
    const types = PART_MODULES.map((m) => m.def.type);
    const from = types.indexOf('button');
    expect(from).toBeGreaterThanOrEqual(0);
    expect(types.slice(from, from + INPUT_PARTS.length)).toEqual(INPUT_PARTS.map((m) => m.def.type));
    for (const mod of INPUT_PARTS) expect(partModule(mod.def.type)).toBe(mod);
  });

  it('names every part and its auto-label as the contract says', () => {
    const names = INPUT_PARTS.map((m) => [m.def.type, m.def.name, m.def.labelPrefix, m.def.category]);
    expect(names).toEqual([
      ['button', 'Push button', 'Button', 'input'],
      ['slide-switch', 'Slide switch', 'Switch', 'input'],
      ['potentiometer', 'Potentiometer', 'Pot', 'input'],
      ['ldr', 'Light sensor', 'Light sensor', 'sensor'],
      ['digital-sensor', 'Digital sensor', 'Sensor', 'sensor'],
      ['analog-sensor', 'Analog sensor', 'Sensor', 'sensor'],
      ['joystick', 'Joystick', 'Joystick', 'input'],
    ]);
  });

  it('describes every part and every palette tile in one plain sentence', () => {
    const texts = INPUT_PARTS.flatMap((m) => [m.def.description, ...(m.def.variants ?? []).map((v) => v.description)]);
    expect(texts.length).toBe(7 + 9 + 6);
    for (const text of texts) {
      expect(text.length).toBeGreaterThan(20);
      expect(text.length).toBeLessThan(120);
      expect(text.endsWith('.')).toBe(true);
      expect(text).not.toContain('!');
    }
  });

  it('starts every part with the settings and control positions of the contract', () => {
    const defaults = Object.fromEntries(
      INPUT_PARTS.map((m) => [m.def.type, { props: defaultProps(m.def), values: defaultValues(m.def) }]),
    );
    expect(defaults).toEqual({
      button: { props: { wiring: 'pulldown', color: 'red' }, values: { pressed: false } },
      'slide-switch': { props: { wiring: 'pulldown' }, values: { on: false } },
      potentiometer: { props: {}, values: { position: 512 } },
      ldr: { props: { direction: 'brighter-higher' }, values: { light: 60 } },
      'digital-sensor': { props: { kind: 'pir', activeLevel: 'high' }, values: { active: false } },
      'analog-sensor': { props: { kind: 'generic' }, values: { level: 512 } },
      joystick: { props: {}, values: { x: 512, y: 512, pressed: false } },
    });
  });

  it('offers exactly the setting values of the contract', () => {
    expect(optionsOf(buttonPart.def.props, 'wiring')).toEqual(['pulldown', 'pullup', 'none']);
    expect(optionsOf(buttonPart.def.props, 'color')).toEqual(['red', 'blue', 'green', 'yellow', 'black']);
    expect(optionsOf(slideSwitchPart.def.props, 'wiring')).toEqual(['pulldown', 'pullup', 'none']);
    expect(optionsOf(ldrPart.def.props, 'direction')).toEqual(['brighter-higher', 'brighter-lower']);
    expect(optionsOf(digitalSensorPart.def.props, 'kind')).toEqual([
      'pir',
      'tilt',
      'obstacle',
      'touch',
      'hall',
      'flame',
      'sound',
      'vibration',
      'line',
    ]);
    expect(optionsOf(digitalSensorPart.def.props, 'activeLevel')).toEqual(['high', 'low']);
    expect(optionsOf(analogSensorPart.def.props, 'kind')).toEqual([
      'generic',
      'temperature',
      'sound',
      'gas',
      'soil',
      'water',
      'flame',
    ]);
    expect(potentiometerPart.def.props).toEqual([]);
    expect(joystickPart.def.props).toEqual([]);
  });

  it('gives every control the kind and range of the contract', () => {
    const controls = Object.fromEntries(
      INPUT_PARTS.map((m) => [
        m.def.type,
        m.def.controls.map((c) => (c.kind === 'range' ? [c.key, c.kind, c.min, c.max, c.unit ?? ''] : [c.key, c.kind])),
      ]),
    );
    expect(controls).toEqual({
      button: [['pressed', 'momentary']],
      'slide-switch': [['on', 'toggle']],
      potentiometer: [['position', 'range', 0, 1023, '']],
      ldr: [['light', 'range', 0, 100, '%']],
      'digital-sensor': [['active', 'toggle']],
      'analog-sensor': [['level', 'range', 0, 1023, '']],
      joystick: [
        ['x', 'range', 0, 1023, ''],
        ['y', 'range', 0, 1023, ''],
        ['pressed', 'momentary'],
      ],
    });
  });

  it('has the terminals of the contract, in order, with the outputs marked as driving', () => {
    const describeTerminals = (type: string, props: PartProps = {}): string[] => {
      const mod = partModule(type);
      if (!mod) throw new Error(`unknown part type ${type}`);
      return mod.def
        .terminals({ ...defaultProps(mod.def), ...props })
        .map((t) => `${t.id}:${t.label}:${t.need}${t.drives ? ':drives' : ''}${t.optional ? ':optional' : ''}`);
    };
    const contact = ['vcc:+:power', 'sig:S:digital:drives', 'gnd:−:ground'];
    const bare = ['sig:S:digital:drives', 'gnd:−:ground'];
    const analog = ['vcc:+:power', 'sig:S:analog:drives', 'gnd:−:ground'];

    expect(describeTerminals('button')).toEqual(contact);
    expect(describeTerminals('button', { wiring: 'pullup' })).toEqual(contact);
    expect(describeTerminals('button', { wiring: 'none' })).toEqual(bare);
    expect(describeTerminals('slide-switch')).toEqual(contact);
    expect(describeTerminals('slide-switch', { wiring: 'pullup' })).toEqual(contact);
    expect(describeTerminals('slide-switch', { wiring: 'none' })).toEqual(bare);
    expect(describeTerminals('potentiometer')).toEqual(analog);
    expect(describeTerminals('ldr')).toEqual(analog);
    expect(describeTerminals('digital-sensor')).toEqual(['vcc:+:power', 'gnd:−:ground', 'out:OUT:digital:drives']);
    expect(describeTerminals('analog-sensor')).toEqual(['vcc:+:power', 'gnd:−:ground', 'out:AO:analog:drives']);
    expect(describeTerminals('joystick')).toEqual([
      'gnd:−:ground',
      'vcc:+:power',
      'vrx:VRx:analog:drives',
      'vry:VRy:analog:drives',
      'sw:SW:digital:drives:optional',
    ]);
  });

  it('lays the terminals out in one centred row under the body', () => {
    for (const mod of INPUT_PARTS) {
      const { size } = mod.def;
      const variants: PartProps[] = [defaultProps(mod.def), { ...defaultProps(mod.def), wiring: 'none' }];
      for (const props of variants) {
        const terminals = mod.def.terminals(props);
        expect(new Set(terminals.map((t) => t.id)).size).toBe(terminals.length);
        for (const t of terminals) expect(t.y).toBe(size.h + TERMINAL_STUB);
        for (let i = 1; i < terminals.length; i++) expect(terminals[i].x - terminals[i - 1].x).toBe(TERMINAL_PITCH);
        expect(terminals[0].x + terminals[terminals.length - 1].x).toBe(size.w);
        // Room for half a pitch on each side, so neighbouring labels stay on the body.
        expect(terminals[0].x).toBeGreaterThanOrEqual(TERMINAL_PITCH / 2);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Push button
// ---------------------------------------------------------------------------

describe('button', () => {
  it('pull-down wiring: reads LOW, and HIGH while pressed', () => {
    const { board, runtime } = start(wired('button'));
    expect(board.digitalRead(2)).toBe(0);
    expect(runtime.state()).toEqual({ pressed: false });

    runtime.setControl('pressed', true);
    expect(board.digitalRead(2)).toBe(1);
    expect(runtime.state()).toEqual({ pressed: true });

    runtime.setControl('pressed', false);
    expect(board.digitalRead(2)).toBe(0);
    expect(runtime.state()).toEqual({ pressed: false });
  });

  it('pull-up wiring: reads HIGH, and LOW while pressed', () => {
    const { board, runtime } = start(wired('button', { wiring: 'pullup' }));
    expect(board.digitalRead(2)).toBe(1);
    runtime.setControl('pressed', true);
    expect(board.digitalRead(2)).toBe(0);
    runtime.setControl('pressed', false);
    expect(board.digitalRead(2)).toBe(1);
  });

  it('no resistor: the released pin floats, INPUT_PULLUP makes it HIGH, a press pulls it LOW', () => {
    const { board, runtime } = start(wired('button', { wiring: 'none' }, BARE_CONTACT));
    expect(board.pins[2].inputLevel).toBeNull();
    board.pinMode(2, 'INPUT_PULLUP');
    expect(board.digitalRead(2)).toBe(1);

    runtime.setControl('pressed', true);
    expect(board.pins[2].inputLevel).toBe(0);
    expect(board.digitalRead(2)).toBe(0);

    runtime.setControl('pressed', false);
    expect(board.pins[2].inputLevel).toBeNull();
    expect(board.digitalRead(2)).toBe(1);
  });

  it('returns the same live state object on every frame', () => {
    const { runtime } = start(wired('button'));
    const state = runtime.state();
    runtime.setControl('pressed', true);
    expect(runtime.state()).toBe(state);
    expect(state).toEqual({ pressed: true });
  });

  it('starts a run with the control where it was left', () => {
    const held = start(wired('button'), { p1: { pressed: true } });
    expect(held.board.digitalRead(2)).toBe(1);
    expect(held.runtime.state()).toEqual({ pressed: true });
  });

  it('keeps being held through a board reset', () => {
    const { board, runtime } = start(wired('button'));
    runtime.setControl('pressed', true);
    board.reset();
    expect(board.digitalRead(2)).toBe(1);
    expect(runtime.state()).toEqual({ pressed: true });
  });

  it('ignores controls it does not have and the colour setting', () => {
    const { board, runtime } = start(wired('button', { color: 'blue' }));
    runtime.setControl('on', true);
    runtime.setControl('position', 900);
    expect(board.digitalRead(2)).toBe(0);
    runtime.setControl('pressed', true);
    expect(board.digitalRead(2)).toBe(1);
  });

  it('uses its part id as the peripheral id, so several buttons can share a board', () => {
    const circuit = circuitOf(
      [makePart('button', {}, 'left', 'Button 1'), { vcc: '5V', sig: 'D2', gnd: 'GND.1' }],
      [makePart('button', { wiring: 'pullup' }, 'right', 'Button 2'), { vcc: '5V', sig: 'D3', gnd: 'GND.2' }],
    );
    const { built, board, runtimeOf } = start(circuit);
    expect(built.issues).toEqual([]);
    expect(board.getPeripheral('left')).toBeInstanceOf(ButtonPeripheral);
    expect(board.getPeripheral('right')).toBeInstanceOf(ButtonPeripheral);

    runtimeOf('left').setControl('pressed', true);
    expect(board.digitalRead(2)).toBe(1);
    expect(board.digitalRead(3)).toBe(1); // the other one: pull-up, released
    runtimeOf('right').setControl('pressed', true);
    expect(board.digitalRead(3)).toBe(0);
    expect(runtimeOf('left').state()).not.toBe(runtimeOf('right').state());
  });

  it('a sketch lights the built-in LED while the button is held', async () => {
    const sketch = `
      const int BUTTON = 2;
      void setup() {
        pinMode(BUTTON, INPUT);
        pinMode(LED_BUILTIN, OUTPUT);
      }
      void loop() {
        digitalWrite(LED_BUILTIN, digitalRead(BUTTON));
      }
    `;
    const { board, runtime } = start(wired('button'));
    const first = await runSketch(board, sketch);
    expect(first.status).toBe('stopped');
    expect(first.console).toEqual([]);
    expect(builtinLed(board).state.on).toBe(false);

    runtime.setControl('pressed', true);
    await runSketch(board, sketch);
    expect(builtinLed(board).state.on).toBe(true);

    runtime.setControl('pressed', false);
    await runSketch(board, sketch);
    expect(builtinLed(board).state.on).toBe(false);
  });

  it('a sketch with INPUT_PULLUP reads a button that has no resistor', async () => {
    const sketch = `
      void setup() {
        Serial.begin(9600);
        pinMode(2, INPUT_PULLUP);
      }
      void loop() {
        Serial.println(digitalRead(2));
      }
    `;
    const { board, runtime } = start(wired('button', { wiring: 'none' }, BARE_CONTACT));
    expect((await runSketch(board, sketch)).lines).toEqual(['1', '1', '1']);
    runtime.setControl('pressed', true);
    expect((await runSketch(board, sketch)).lines).toEqual(['0', '0', '0']);
  });

  it('draws the stored position when nothing runs', () => {
    expect(buttonPart.idle({ wiring: 'pulldown', color: 'red' }, { pressed: false })).toEqual({ pressed: false });
    expect(buttonPart.idle({ wiring: 'pulldown', color: 'red' }, { pressed: true })).toEqual({ pressed: true });
    expect(buttonPart.idle({}, {})).toEqual({ pressed: false });
  });

  it('reads an unknown wiring setting as the default pull-down', () => {
    expect(wiringOf({ wiring: 'pullup' })).toBe('pullup');
    expect(wiringOf({ wiring: 'none' })).toBe('none');
    expect(wiringOf({ wiring: 'sideways' })).toBe('pulldown');
    expect(wiringOf({})).toBe('pulldown');
  });
});

// ---------------------------------------------------------------------------
// Slide switch
// ---------------------------------------------------------------------------

describe('slide-switch', () => {
  it('pull-down wiring: stays HIGH for as long as it is on', () => {
    const { board, runtime, clock } = start(wired('slide-switch'));
    expect(board.digitalRead(4)).toBe(0);
    expect(runtime.state()).toEqual({ on: false });

    runtime.setControl('on', true);
    clock.advance(5000);
    expect(board.digitalRead(4)).toBe(1);
    expect(runtime.state()).toEqual({ on: true });

    runtime.setControl('on', false);
    expect(board.digitalRead(4)).toBe(0);
    expect(runtime.state()).toEqual({ on: false });
  });

  it('pull-up wiring: on reads LOW', () => {
    const { board, runtime } = start(wired('slide-switch', { wiring: 'pullup' }));
    expect(board.digitalRead(4)).toBe(1);
    runtime.setControl('on', true);
    expect(board.digitalRead(4)).toBe(0);
  });

  it('no resistor: off floats, on pulls the pin LOW', () => {
    const { board, runtime } = start(wired('slide-switch', { wiring: 'none' }, BARE_CONTACT));
    expect(board.pins[2].inputLevel).toBeNull();
    board.pinMode(2, 'INPUT_PULLUP');
    expect(board.digitalRead(2)).toBe(1);
    runtime.setControl('on', true);
    expect(board.digitalRead(2)).toBe(0);
    runtime.setControl('on', false);
    expect(board.pins[2].inputLevel).toBeNull();
  });

  it('starts a run in the position it was left in, and keeps it through a board reset', () => {
    const { board, runtime } = start(wired('slide-switch'), { p1: { on: true } });
    expect(board.digitalRead(4)).toBe(1);
    expect(runtime.state()).toEqual({ on: true });
    board.reset();
    expect(board.digitalRead(4)).toBe(1);
    expect(runtime.state()).toEqual({ on: true });
  });

  it('returns the same live state object on every frame', () => {
    const { runtime } = start(wired('slide-switch'));
    const state = runtime.state();
    runtime.setControl('on', true);
    expect(runtime.state()).toBe(state);
  });

  it('a sketch follows the switch', async () => {
    const sketch = `
      void setup() {
        pinMode(4, INPUT);
        pinMode(13, OUTPUT);
      }
      void loop() {
        if (digitalRead(4) == HIGH) {
          digitalWrite(13, HIGH);
        } else {
          digitalWrite(13, LOW);
        }
      }
    `;
    const { board, runtime } = start(wired('slide-switch'));
    await runSketch(board, sketch);
    expect(builtinLed(board).state.on).toBe(false);
    runtime.setControl('on', true);
    await runSketch(board, sketch);
    expect(builtinLed(board).state.on).toBe(true);
  });

  it('draws the stored position when nothing runs', () => {
    expect(slideSwitchPart.idle({ wiring: 'pulldown' }, { on: true })).toEqual({ on: true });
    expect(slideSwitchPart.idle({ wiring: 'pulldown' }, { on: false })).toEqual({ on: false });
    expect(slideSwitchPart.idle({}, {})).toEqual({ on: false });
  });
});

// ---------------------------------------------------------------------------
// Potentiometer
// ---------------------------------------------------------------------------

describe('potentiometer', () => {
  it('starts in the middle and presents the knob position to analogRead', () => {
    const { board, runtime } = start(wired('potentiometer'));
    expect(board.analogRead(A.A0)).toBe(512);
    expect(runtime.state()).toEqual({ value: 512 });

    runtime.setControl('position', 0);
    expect(board.analogRead(A.A0)).toBe(0);
    runtime.setControl('position', 1023);
    expect(board.analogRead(0)).toBe(1023);
    expect(runtime.state()).toEqual({ value: 1023 });
  });

  it('rounds the position and keeps it within 0..1023', () => {
    const { board, runtime } = start(wired('potentiometer'));
    runtime.setControl('position', 300.6);
    expect(board.analogRead(A.A0)).toBe(301);
    runtime.setControl('position', 5000);
    expect(runtime.state()).toEqual({ value: 1023 });
    runtime.setControl('position', -20);
    expect(runtime.state()).toEqual({ value: 0 });
    expect(board.analogRead(A.A0)).toBe(0);
  });

  it('ignores values that are not numbers and controls it does not have', () => {
    const { board, runtime } = start(wired('potentiometer'));
    runtime.setControl('position', 700);
    runtime.setControl('position', Number.NaN);
    runtime.setControl('position', true);
    runtime.setControl('light', 10);
    expect(board.analogRead(A.A0)).toBe(700);
    expect(runtime.state()).toEqual({ value: 700 });
  });

  it('starts a run with the knob where it was left, and keeps it through a board reset', () => {
    const { board, runtime } = start(wired('potentiometer'), { p1: { position: 850 } });
    expect(board.analogRead(A.A0)).toBe(850);
    expect(runtime.state()).toEqual({ value: 850 });
    board.reset();
    expect(board.analogRead(A.A0)).toBe(850);
  });

  it('returns the same live state object on every frame', () => {
    const { runtime } = start(wired('potentiometer'));
    const state = runtime.state();
    runtime.setControl('position', 33);
    expect(runtime.state()).toBe(state);
    expect(state).toEqual({ value: 33 });
  });

  it('a sketch reads the knob with analogRead', async () => {
    const sketch = `
      void setup() {
        Serial.begin(9600);
      }
      void loop() {
        int knob = analogRead(A0);
        Serial.println(knob);
        delay(10);
      }
    `;
    const { board, runtime } = start(wired('potentiometer'));
    expect((await runSketch(board, sketch, 2)).lines).toEqual(['512', '512']);
    runtime.setControl('position', 1000);
    expect((await runSketch(board, sketch, 2)).lines).toEqual(['1000', '1000']);
  });

  it('draws the knob where it was left when nothing runs', () => {
    expect(potentiometerPart.idle({}, { position: 77 })).toEqual({ value: 77 });
    expect(potentiometerPart.idle({}, { position: 4000 })).toEqual({ value: 1023 });
    expect(potentiometerPart.idle({}, {})).toEqual({ value: 512 });
  });
});

// ---------------------------------------------------------------------------
// Light sensor
// ---------------------------------------------------------------------------

describe('ldr', () => {
  it('brighter-higher: more light gives a higher reading, 40..940', () => {
    const { board, runtime } = start(wired('ldr'));
    expect(board.analogRead(A.A1)).toBe(580); // 60 % light: 40 + 0.6 * 900
    expect(runtime.state()).toEqual({ light: 60, adc: 580 });

    runtime.setControl('light', 0);
    expect(board.analogRead(A.A1)).toBe(40);
    runtime.setControl('light', 100);
    expect(board.analogRead(A.A1)).toBe(940);
    expect(runtime.state()).toEqual({ light: 100, adc: 940 });
  });

  it('brighter-lower: more light gives a lower reading, 940..40', () => {
    const { board, runtime } = start(wired('ldr', { direction: 'brighter-lower' }));
    expect(board.analogRead(A.A1)).toBe(400); // 60 % light: 940 - 0.6 * 900
    runtime.setControl('light', 0);
    expect(board.analogRead(A.A1)).toBe(940);
    runtime.setControl('light', 100);
    expect(board.analogRead(A.A1)).toBe(40);
    expect(runtime.state()).toEqual({ light: 100, adc: 40 });
  });

  it('keeps the light within 0..100 % and ignores values that are not numbers', () => {
    const { board, runtime } = start(wired('ldr'));
    runtime.setControl('light', 250);
    expect(runtime.state()).toEqual({ light: 100, adc: 940 });
    runtime.setControl('light', -5);
    expect(runtime.state()).toEqual({ light: 0, adc: 40 });
    runtime.setControl('light', Number.NaN);
    runtime.setControl('light', false);
    runtime.setControl('position', 900);
    expect(runtime.state()).toEqual({ light: 0, adc: 40 });
    expect(board.analogRead(A.A1)).toBe(40);
  });

  it('starts a run with the light where it was left, and keeps it through a board reset', () => {
    const { board, runtime } = start(wired('ldr'), { p1: { light: 10 } });
    expect(board.analogRead(A.A1)).toBe(130);
    expect(runtime.state()).toEqual({ light: 10, adc: 130 });
    board.reset();
    expect(board.analogRead(A.A1)).toBe(130);
  });

  it('returns the same live state object on every frame', () => {
    const { runtime } = start(wired('ldr'));
    const state = runtime.state();
    runtime.setControl('light', 100);
    expect(runtime.state()).toBe(state);
  });

  it('two light sensors on one board can face opposite ways', () => {
    const circuit = circuitOf(
      [makePart('ldr', {}, 'up', 'Light sensor 1'), { vcc: '5V', sig: 'A0', gnd: 'GND.1' }],
      [makePart('ldr', { direction: 'brighter-lower' }, 'down', 'Light sensor 2'), { vcc: '5V', sig: 'A1', gnd: 'GND.1' }],
    );
    const { built, board, runtimeOf } = start(circuit);
    expect(built.issues).toEqual([]);
    runtimeOf('up').setControl('light', 100);
    runtimeOf('down').setControl('light', 100);
    expect(board.analogRead(A.A0)).toBe(940);
    expect(board.analogRead(A.A1)).toBe(40);
  });

  it('a night-light sketch switches the LED on in the dark', async () => {
    const sketch = `
      void setup() {
        pinMode(LED_BUILTIN, OUTPUT);
      }
      void loop() {
        int light = analogRead(A1);
        digitalWrite(LED_BUILTIN, light < 300 ? HIGH : LOW);
      }
    `;
    const { board, runtime } = start(wired('ldr'));
    await runSketch(board, sketch);
    expect(builtinLed(board).state.on).toBe(false);
    runtime.setControl('light', 5);
    await runSketch(board, sketch);
    expect(builtinLed(board).state.on).toBe(true);
  });

  it('draws the stored light, with the reading it would give, when nothing runs', () => {
    expect(ldrPart.idle({ direction: 'brighter-higher' }, { light: 60 })).toEqual({ light: 60, adc: 580 });
    expect(ldrPart.idle({ direction: 'brighter-lower' }, { light: 60 })).toEqual({ light: 60, adc: 400 });
    expect(ldrPart.idle({ direction: 'brighter-higher' }, { light: 300 })).toEqual({ light: 100, adc: 940 });
    expect(ldrPart.idle({}, {})).toEqual({ light: 60, adc: 580 });
  });
});

// ---------------------------------------------------------------------------
// Digital sensor
// ---------------------------------------------------------------------------

describe('digital-sensor', () => {
  it('active HIGH: rests LOW and goes HIGH while it senses something', () => {
    const { board, runtime } = start(wired('digital-sensor'));
    expect(board.digitalRead(7)).toBe(0);
    expect(runtime.state()).toEqual({ active: false });

    runtime.setControl('active', true);
    expect(board.digitalRead(7)).toBe(1);
    expect(runtime.state()).toEqual({ active: true });

    runtime.setControl('active', false);
    expect(board.digitalRead(7)).toBe(0);
  });

  it('active LOW: rests HIGH and goes LOW while it senses something', () => {
    const { board, runtime } = start(wired('digital-sensor', { activeLevel: 'low' }));
    expect(board.digitalRead(7)).toBe(1);
    runtime.setControl('active', true);
    expect(board.digitalRead(7)).toBe(0);
    expect(runtime.state()).toEqual({ active: true });
    runtime.setControl('active', false);
    expect(board.digitalRead(7)).toBe(1);
  });

  it('always drives its output, so the pin never floats', () => {
    for (const activeLevel of ['high', 'low']) {
      const { board, runtime } = start(wired('digital-sensor', { activeLevel }));
      expect(board.pins[7].inputLevel).not.toBeNull();
      runtime.setControl('active', true);
      expect(board.pins[7].inputLevel).not.toBeNull();
    }
  });

  it('starts a run with the control where it was left, and keeps it through a board reset', () => {
    const { board, runtime } = start(wired('digital-sensor'), { p1: { active: true } });
    expect(board.digitalRead(7)).toBe(1);
    expect(runtime.state()).toEqual({ active: true });
    board.reset();
    expect(board.digitalRead(7)).toBe(1);
  });

  it('has one palette tile per kind, named as the contract says', () => {
    const variants = digitalSensorPart.def.variants ?? [];
    expect(variants.map((v) => v.name)).toEqual([
      'Motion sensor (PIR)',
      'Tilt switch',
      'Obstacle sensor (IR)',
      'Touch sensor',
      'Magnet sensor (Hall)',
      'Flame sensor',
      'Sound sensor',
      'Vibration sensor',
      'Line tracker',
    ]);
    expect(variants.map((v) => v.props.kind)).toEqual(optionsOf(digitalSensorPart.def.props, 'kind'));
    for (const variant of variants) {
      expect(variant.labelPrefix.length).toBeGreaterThan(0);
      expect(variant.labelPrefix).not.toBe('Sensor');
      expect(Object.keys(variant.props).sort()).toEqual(['activeLevel', 'kind']);
    }
  });

  it('presets each tile with the level the real module gives', () => {
    const levels = Object.fromEntries(
      (digitalSensorPart.def.variants ?? []).map((v) => [String(v.props.kind), v.props.activeLevel]),
    );
    expect(levels).toEqual({
      pir: 'high',
      tilt: 'high',
      obstacle: 'low',
      touch: 'high',
      hall: 'low',
      flame: 'low',
      sound: 'low',
      vibration: 'high',
      line: 'high',
    });
  });

  it('every tile builds a working part whose output follows its preset level', () => {
    for (const variant of digitalSensorPart.def.variants ?? []) {
      const circuit = circuitOf([makePart('digital-sensor', variant.props, 'p1', `${variant.labelPrefix} 1`), WIRING['digital-sensor']]);
      const { built, board, runtime } = start(circuit);
      expect(built.issues).toEqual([]);
      const sensing = variant.props.activeLevel === 'high' ? 1 : 0;
      expect(board.digitalRead(7)).toBe(1 - sensing);
      runtime.setControl('active', true);
      expect(board.digitalRead(7)).toBe(sensing);
    }
  });

  it('the kind changes the words, never the signal', () => {
    for (const kind of optionsOf(digitalSensorPart.def.props, 'kind')) {
      const { board, runtime } = start(wired('digital-sensor', { kind }));
      expect(board.digitalRead(7)).toBe(0);
      runtime.setControl('active', true);
      expect(board.digitalRead(7)).toBe(1);
    }
  });

  it('words the control for each kind', () => {
    expect(digitalSensorKind({ kind: 'pir' })).toMatchObject({ active: 'Motion detected', idle: 'No motion' });
    expect(digitalSensorKind({ kind: 'tilt' })).toMatchObject({ active: 'Tilted', idle: 'Upright' });
    const wordings = DIGITAL_SENSOR_KINDS.flatMap((k) => [k.active, k.idle]);
    expect(new Set(wordings).size).toBe(18);
    // Short enough to be printed on the body of the part.
    for (const words of wordings) expect(words.length).toBeLessThanOrEqual(15);
  });

  it('reads unknown settings as the defaults', () => {
    expect(digitalSensorKind({ kind: 'laser' }).kind).toBe('pir');
    expect(digitalSensorKind({}).kind).toBe('pir');
    expect(activeLevelOf({ activeLevel: 'low' })).toBe('low');
    expect(activeLevelOf({ activeLevel: 'sideways' })).toBe('high');
    expect(activeLevelOf({})).toBe('high');
  });

  it('a sketch lights the LED while a motion sensor sees motion', async () => {
    const sketch = `
      const int PIR = 7;
      void setup() {
        pinMode(PIR, INPUT);
        pinMode(LED_BUILTIN, OUTPUT);
      }
      void loop() {
        digitalWrite(LED_BUILTIN, digitalRead(PIR));
      }
    `;
    const { board, runtime } = start(wired('digital-sensor', { kind: 'pir', activeLevel: 'high' }));
    await runSketch(board, sketch);
    expect(builtinLed(board).state.on).toBe(false);
    runtime.setControl('active', true);
    await runSketch(board, sketch);
    expect(builtinLed(board).state.on).toBe(true);
  });

  it('a sketch has to look for LOW with an obstacle sensor', async () => {
    const sketch = `
      void setup() {
        Serial.begin(9600);
        pinMode(7, INPUT);
      }
      void loop() {
        if (digitalRead(7) == LOW) {
          Serial.println("obstacle");
        } else {
          Serial.println("clear");
        }
      }
    `;
    const { board, runtime } = start(wired('digital-sensor', { kind: 'obstacle', activeLevel: 'low' }));
    expect((await runSketch(board, sketch, 2)).lines).toEqual(['clear', 'clear']);
    runtime.setControl('active', true);
    expect((await runSketch(board, sketch, 2)).lines).toEqual(['obstacle', 'obstacle']);
  });

  it('draws the stored position when nothing runs', () => {
    expect(digitalSensorPart.idle({ kind: 'pir', activeLevel: 'high' }, { active: true })).toEqual({ active: true });
    expect(digitalSensorPart.idle({ kind: 'pir', activeLevel: 'low' }, { active: false })).toEqual({ active: false });
    expect(digitalSensorPart.idle({}, {})).toEqual({ active: false });
  });
});

// ---------------------------------------------------------------------------
// Analog sensor
// ---------------------------------------------------------------------------

describe('analog-sensor', () => {
  it('starts mid-scale and presents the level to analogRead', () => {
    const { board, runtime } = start(wired('analog-sensor'));
    expect(board.analogRead(A.A2)).toBe(512);
    expect(runtime.state()).toEqual({ value: 512 });

    runtime.setControl('level', 0);
    expect(board.analogRead(A.A2)).toBe(0);
    runtime.setControl('level', 1023);
    expect(board.analogRead(2)).toBe(1023);
    expect(runtime.state()).toEqual({ value: 1023 });
  });

  it('rounds the level, keeps it within 0..1023 and ignores values that are not numbers', () => {
    const { board, runtime } = start(wired('analog-sensor'));
    runtime.setControl('level', 99.5);
    expect(runtime.state()).toEqual({ value: 100 });
    runtime.setControl('level', 99999);
    expect(runtime.state()).toEqual({ value: 1023 });
    runtime.setControl('level', -1);
    expect(runtime.state()).toEqual({ value: 0 });
    runtime.setControl('level', 640);
    runtime.setControl('level', Number.POSITIVE_INFINITY);
    runtime.setControl('level', true);
    runtime.setControl('active', true);
    expect(runtime.state()).toEqual({ value: 640 });
    expect(board.analogRead(A.A2)).toBe(640);
  });

  it('starts a run with the level where it was left, and keeps it through a board reset', () => {
    const { board, runtime } = start(wired('analog-sensor'), { p1: { level: 123 } });
    expect(board.analogRead(A.A2)).toBe(123);
    expect(runtime.state()).toEqual({ value: 123 });
    board.reset();
    expect(board.analogRead(A.A2)).toBe(123);
  });

  it('has one palette tile per kind, named as the contract says', () => {
    const variants = analogSensorPart.def.variants ?? [];
    expect(variants.map((v) => v.name)).toEqual([
      'Temperature sensor (LM35)',
      'Sound sensor (analog)',
      'Gas sensor',
      'Soil moisture sensor',
      'Water level sensor',
      'Flame sensor (analog)',
    ]);
    expect(variants.map((v) => v.props)).toEqual([
      { kind: 'temperature' },
      { kind: 'sound' },
      { kind: 'gas' },
      { kind: 'soil' },
      { kind: 'water' },
      { kind: 'flame' },
    ]);
    for (const variant of variants) expect(variant.labelPrefix).not.toBe('Sensor');
  });

  it('gives every tile of the two sensor types an auto-label of its own', () => {
    const prefixes = [...(digitalSensorPart.def.variants ?? []), ...(analogSensorPart.def.variants ?? [])].map(
      (v) => v.labelPrefix,
    );
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  it('the kind changes the name, never the signal', () => {
    for (const kind of optionsOf(analogSensorPart.def.props, 'kind')) {
      const { built, board, runtime } = start(wired('analog-sensor', { kind }));
      expect(built.issues).toEqual([]);
      expect(board.analogRead(A.A2)).toBe(512);
      runtime.setControl('level', 800);
      expect(board.analogRead(A.A2)).toBe(800);
    }
    expect(ANALOG_SENSOR_KINDS.map((k) => k.kind)).toEqual(optionsOf(analogSensorPart.def.props, 'kind'));
    expect(analogSensorKind({ kind: 'gas' }).name).toBe('Gas sensor');
    expect(analogSensorKind({ kind: 'plasma' }).kind).toBe('generic');
    expect(analogSensorKind({}).kind).toBe('generic');
  });

  it('converts an LM35 reading to degrees: 10 mV per degree against 5 V', () => {
    expect(lm35Celsius(0)).toBe(0);
    expect(lm35Celsius(1024)).toBe(500);
    expect(lm35Celsius(512)).toBe(250);
    expect(lm35Celsius(51)).toBeCloseTo(24.9, 1); // 51 steps = 249 mV
    expect(lm35Celsius(205)).toBeCloseTo(100.1, 1); // boiling water: about 1 V
  });

  it('a thermometer sketch prints the temperature the part shows', async () => {
    const sketch = `
      void setup() {
        Serial.begin(9600);
      }
      void loop() {
        int reading = analogRead(A2);
        float celsius = reading * 5.0 / 1024.0 * 100.0;
        Serial.println(celsius, 1);
        delay(500);
      }
    `;
    const { board, runtime } = start(wired('analog-sensor', { kind: 'temperature' }));
    runtime.setControl('level', 51);
    expect((await runSketch(board, sketch, 1)).lines).toEqual([lm35Celsius(51).toFixed(1)]);
    runtime.setControl('level', 205);
    expect((await runSketch(board, sketch, 1)).lines).toEqual(['100.1']);
  });

  it('draws the stored level when nothing runs', () => {
    expect(analogSensorPart.idle({ kind: 'generic' }, { level: 900 })).toEqual({ value: 900 });
    expect(analogSensorPart.idle({ kind: 'gas' }, { level: -3 })).toEqual({ value: 0 });
    expect(analogSensorPart.idle({}, {})).toEqual({ value: 512 });
  });
});

// ---------------------------------------------------------------------------
// Joystick
// ---------------------------------------------------------------------------

describe('joystick', () => {
  it('rests in the middle with the button released and SW floating', () => {
    const { board, runtime } = start(wired('joystick'));
    expect(board.analogRead(A.A0)).toBe(512);
    expect(board.analogRead(A.A1)).toBe(512);
    expect(board.pins[2].inputLevel).toBeNull();
    expect(runtime.state()).toEqual({ x: 512, y: 512, pressed: false });
  });

  it('presents each axis on its own pin', () => {
    const { board, runtime } = start(wired('joystick'));
    runtime.setControl('x', 0);
    expect(board.analogRead(A.A0)).toBe(0);
    expect(board.analogRead(A.A1)).toBe(512);

    runtime.setControl('y', 1023);
    expect(board.analogRead(A.A0)).toBe(0);
    expect(board.analogRead(A.A1)).toBe(1023);
    expect(runtime.state()).toEqual({ x: 0, y: 1023, pressed: false });
  });

  it('rounds the axes, keeps them within 0..1023 and ignores values that are not numbers', () => {
    const { board, runtime } = start(wired('joystick'));
    runtime.setControl('x', 2000);
    runtime.setControl('y', -2000);
    expect(runtime.state()).toEqual({ x: 1023, y: 0, pressed: false });
    runtime.setControl('x', 100.4);
    runtime.setControl('y', Number.NaN);
    runtime.setControl('y', true);
    expect(runtime.state()).toEqual({ x: 100, y: 0, pressed: false });
    expect(board.analogRead(A.A0)).toBe(100);
    expect(board.analogRead(A.A1)).toBe(0);
  });

  it('pulls SW to GND while pressed and lets it float otherwise', () => {
    const { board, runtime } = start(wired('joystick'));
    board.pinMode(2, 'INPUT_PULLUP');
    expect(board.digitalRead(2)).toBe(1);

    runtime.setControl('pressed', true);
    expect(board.pins[2].inputLevel).toBe(0);
    expect(board.digitalRead(2)).toBe(0);
    expect(runtime.state()).toEqual({ x: 512, y: 512, pressed: true });

    runtime.setControl('pressed', false);
    expect(board.pins[2].inputLevel).toBeNull();
    expect(board.digitalRead(2)).toBe(1);
  });

  it('works without the SW wire: the axes are read, the click is only drawn', () => {
    const circuit = wired('joystick', {}, { gnd: 'GND.1', vcc: '5V', vrx: 'A2', vry: 'A3' });
    expect(checkCircuit(circuit)).toEqual([]);
    const { board, runtime } = start(circuit);
    const before = board.pins.map((p) => p.inputLevel);

    runtime.setControl('pressed', true);
    expect(runtime.state()).toEqual({ x: 512, y: 512, pressed: true });
    expect(board.pins.map((p) => p.inputLevel)).toEqual(before);

    runtime.setControl('x', 10);
    runtime.setControl('y', 20);
    expect(board.analogRead(A.A2)).toBe(10);
    expect(board.analogRead(A.A3)).toBe(20);
  });

  it('starts a run with the stick where it was left, and keeps it through a board reset', () => {
    const { board, runtime } = start(wired('joystick'), { p1: { x: 100, y: 900, pressed: true } });
    expect(runtime.state()).toEqual({ x: 100, y: 900, pressed: true });
    expect(board.analogRead(A.A0)).toBe(100);
    expect(board.analogRead(A.A1)).toBe(900);
    expect(board.pins[2].inputLevel).toBe(0);

    board.reset();
    expect(board.analogRead(A.A0)).toBe(100);
    expect(board.analogRead(A.A1)).toBe(900);
    expect(board.pins[2].inputLevel).toBe(0);
  });

  it('returns the same live state object on every frame', () => {
    const { runtime } = start(wired('joystick'));
    const state = runtime.state();
    runtime.setControl('x', 1);
    runtime.setControl('pressed', true);
    expect(runtime.state()).toBe(state);
  });

  it('a sketch reads both axes and the click', async () => {
    const sketch = `
      const int SW = 2;
      void setup() {
        Serial.begin(9600);
        pinMode(SW, INPUT_PULLUP);
      }
      void loop() {
        Serial.print(analogRead(A0));
        Serial.print(",");
        Serial.print(analogRead(A1));
        Serial.print(",");
        Serial.println(digitalRead(SW) == LOW ? "click" : "-");
      }
    `;
    const { board, runtime } = start(wired('joystick'));
    expect((await runSketch(board, sketch, 1)).lines).toEqual(['512,512,-']);
    runtime.setControl('x', 1023);
    runtime.setControl('y', 0);
    runtime.setControl('pressed', true);
    expect((await runSketch(board, sketch, 1)).lines).toEqual(['1023,0,click']);
  });

  it('draws the stored position when nothing runs', () => {
    expect(joystickPart.idle({}, { x: 0, y: 1023, pressed: false })).toEqual({ x: 0, y: 1023, pressed: false });
    expect(joystickPart.idle({}, { x: 9999, y: -1, pressed: true })).toEqual({ x: 1023, y: 0, pressed: true });
    expect(joystickPart.idle({}, {})).toEqual({ x: 512, y: 512, pressed: false });
  });
});

// ---------------------------------------------------------------------------
// Wiring checks
// ---------------------------------------------------------------------------

/** A wrong place for a terminal of each kind, and what the student is told about it. */
const MISPLACED: Record<string, { pin: string; says: RegExp }> = {
  power: { pin: 'GND.1', says: /must go to 5V, not GND\.$/ },
  ground: { pin: '5V', says: /must go to GND, not 5V\.$/ },
  digital: { pin: '5V', says: /must go to a numbered pin, not 5V\.$/ },
  analog: { pin: 'D7', says: /needs an analog pin \(A0–A5\), not pin 7\.$/ },
};

/** What a missing wire of each kind is answered with. */
const MISSING: Record<string, RegExp> = {
  power: /is not connected\. Wire it to 5V\.$/,
  ground: /is not connected\. Wire it to GND\.$/,
  digital: /is not connected\. Wire it to a numbered pin\.$/,
  analog: /is not connected\. Wire it to an analog pin \(A0–A5\)\.$/,
};

/** Every part type in every wiring that changes its terminals. */
const CASES: Array<{ name: string; type: string; props: PartProps; wires: Record<string, string> }> = [
  { name: 'button (pull-down)', type: 'button', props: {}, wires: WIRING.button },
  { name: 'button (pull-up)', type: 'button', props: { wiring: 'pullup' }, wires: WIRING.button },
  { name: 'button (no resistor)', type: 'button', props: { wiring: 'none' }, wires: BARE_CONTACT },
  { name: 'slide switch (pull-down)', type: 'slide-switch', props: {}, wires: WIRING['slide-switch'] },
  { name: 'slide switch (no resistor)', type: 'slide-switch', props: { wiring: 'none' }, wires: BARE_CONTACT },
  { name: 'potentiometer', type: 'potentiometer', props: {}, wires: WIRING.potentiometer },
  { name: 'light sensor', type: 'ldr', props: {}, wires: WIRING.ldr },
  { name: 'digital sensor', type: 'digital-sensor', props: {}, wires: WIRING['digital-sensor'] },
  { name: 'analog sensor', type: 'analog-sensor', props: {}, wires: WIRING['analog-sensor'] },
  { name: 'joystick', type: 'joystick', props: {}, wires: WIRING.joystick },
];

describe('inputs family: wiring checks', () => {
  for (const { name, type, props, wires } of CASES) {
    const mod = partModule(type);
    if (!mod) throw new Error(`unknown part type ${type}`);
    const terminals = mod.def.terminals({ ...defaultProps(mod.def), ...props });
    const label = LABELS[type];

    describe(name, () => {
      it('has nothing to report when it is wired correctly, and works', () => {
        const circuit = wired(type, props, wires);
        expect(checkCircuit(circuit)).toEqual([]);
        const { built } = start(circuit);
        expect(built.issues).toEqual([]);
        expect(built.parts.get('p1')).toMatchObject({ working: true });
        expect(built.board.getPeripheral('p1')).toBeDefined();
      });

      for (const terminal of terminals.filter((t) => !t.optional)) {
        it(`reports the missing ${terminal.id} wire, and the part stays dead`, () => {
          const { [terminal.id]: _removed, ...rest } = wires;
          const circuit = wired(type, props, rest);
          const issues = checkCircuit(circuit);
          expect(issues).toHaveLength(1);
          expect(issues[0]).toMatchObject({ severity: 'error', partId: 'p1', terminal: terminal.id });
          expect(issues[0].message.startsWith(`${label}: ${terminal.label} `)).toBe(true);
          expect(issues[0].message).toMatch(MISSING[terminal.need]);

          const { built } = start(circuit);
          expect(built.parts.get('p1')).toMatchObject({ working: false, runtime: null });
          expect(built.board.getPeripheral('p1')).toBeUndefined();
          expect(built.board.pins.every((p) => p.inputLevel === null && p.analogInput === null)).toBe(true);
        });
      }

      for (const terminal of terminals) {
        it(`reports the ${terminal.id} wire when it is in the wrong place`, () => {
          const wrong = MISPLACED[terminal.need];
          const circuit = wired(type, props, { ...wires, [terminal.id]: wrong.pin });
          const errors = errorsOf(checkCircuit(circuit));
          expect(errors).toHaveLength(1);
          expect(errors[0]).toMatchObject({ partId: 'p1', terminal: terminal.id, pin: wrong.pin });
          expect(errors[0].message.startsWith(`${label}: ${terminal.label} `)).toBe(true);
          expect(errors[0].message).toMatch(wrong.says);
          expect(start(circuit).built.parts.get('p1')).toMatchObject({ working: false, runtime: null });
        });
      }

      it('gives each of its outputs a pin of its own', () => {
        // A second, identical part on exactly the same pins: every output now has a rival.
        const outputs = terminals.filter((t) => t.drives);
        expect(outputs.length).toBeGreaterThan(0);
        const circuit = circuitOf([makePart(type, props, 'p1', label), wires], [makePart(type, props, 'p2', `${label} twin`), wires]);
        const errors = errorsOf(checkCircuit(circuit));
        expect(errors.map((e) => `${e.partId}:${e.terminal}`).sort()).toEqual(outputs.map((t) => `p2:${t.id}`).sort());
        for (const error of errors) expect(error.message).toMatch(/Each of them needs a pin of its own\.$/);

        const { built } = start(circuit);
        expect(built.parts.get('p1')).toMatchObject({ working: true });
        expect(built.parts.get('p2')).toMatchObject({ working: false });
      });
    });
  }

  it('a button without a resistor does not ask for 5V, even with a stray wire on +', () => {
    const circuit = wired('button', { wiring: 'none' }, { vcc: 'D9', sig: 'D2', gnd: 'GND.1' });
    expect(checkCircuit(circuit)).toEqual([]);
  });

  it('3.3V on the supply pin is only a warning: the part still works', () => {
    const circuit = wired('potentiometer', {}, { vcc: '3V3', sig: 'A0', gnd: 'GND.1' });
    const issues = checkCircuit(circuit);
    expect(errorsOf(issues)).toEqual([]);
    expect(warningsOf(issues)).toHaveLength(1);
    expect(warningsOf(issues)[0]).toMatchObject({ partId: 'p1', terminal: 'vcc' });
    const { board, runtime } = start(circuit);
    runtime.setControl('position', 222);
    expect(board.analogRead(A.A0)).toBe(222);
  });

  it('a digital output may use an analog pin as a digital one', () => {
    const circuit = wired('digital-sensor', {}, { vcc: '5V', gnd: 'GND.1', out: 'A3' });
    expect(checkCircuit(circuit)).toEqual([]);
    const { board, runtime } = start(circuit);
    runtime.setControl('active', true);
    expect(board.digitalRead(A.A3)).toBe(1);
  });

  it('the two axes of a joystick cannot share a pin', () => {
    const circuit = wired('joystick', {}, { gnd: 'GND.1', vcc: '5V', vrx: 'A0', vry: 'A0' });
    const errors = errorsOf(checkCircuit(circuit));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ partId: 'p1', terminal: 'vry' });
    expect(start(circuit).built.parts.get('p1')).toMatchObject({ working: false });
  });

  it('a button and a sensor on the same pin: the first keeps it, the second is told to move', () => {
    const circuit = circuitOf(
      [makePart('button', {}, 'btn', 'Button 1'), { vcc: '5V', sig: 'D2', gnd: 'GND.1' }],
      [makePart('digital-sensor', { kind: 'tilt' }, 'tilt', 'Tilt switch 1'), { vcc: '5V', gnd: 'GND.2', out: 'D2' }],
    );
    const { built, board, runtimeOf } = start(circuit);
    const errors = errorsOf(built.issues);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ partId: 'tilt', terminal: 'out' });
    expect(errors[0].message).toBe(
      'Button 1 and Tilt switch 1 are all connected to pin 2. Each of them needs a pin of its own.',
    );
    expect(built.parts.get('tilt')).toMatchObject({ working: false, runtime: null });

    runtimeOf('btn').setControl('pressed', true);
    expect(board.digitalRead(2)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Engine parts: the options added for the lab, and the three new models
// ---------------------------------------------------------------------------

describe('engine parts behind the inputs family', () => {
  const makeBoard = (config?: ConstructorParameters<typeof Board>[1]): Board => new Board(new VirtualClock(), config);

  describe('ButtonPeripheral', () => {
    it('follows the board-wide wiring when it has none of its own', () => {
      const board = makeBoard({ buttonWiring: 'pullup' });
      const button = new ButtonPeripheral('b', 6);
      board.addPeripheral(button);
      expect(board.pins[6].inputLevel).toBe(1);
      button.press();
      expect(board.pins[6].inputLevel).toBe(0);

      board.config.buttonWiring = 'pulldown';
      button.refresh();
      expect(board.pins[6].inputLevel).toBe(1);
    });

    it('keeps its own wiring whatever the board says', () => {
      const board = makeBoard({ buttonWiring: 'pullup' });
      const pulldown = new ButtonPeripheral('down', 6, { wiring: 'pulldown' });
      const bare = new ButtonPeripheral('bare', 7, { wiring: 'none' });
      board.addPeripheral(pulldown);
      board.addPeripheral(bare);
      expect(board.pins[6].inputLevel).toBe(0);
      expect(board.pins[7].inputLevel).toBeNull();

      pulldown.press();
      bare.press();
      expect(board.pins[6].inputLevel).toBe(1);
      expect(board.pins[7].inputLevel).toBe(0);

      board.config.buttonWiring = 'none';
      pulldown.refresh();
      expect(board.pins[6].inputLevel).toBe(1);
    });
  });

  describe('PotLdrPeripheral', () => {
    it('is the ZERO1 part unless told otherwise', () => {
      const board = makeBoard({ ldrDirection: 'brighter-lower' });
      const part = new PotLdrPeripheral(A.A3);
      board.addPeripheral(part);
      expect(part.id).toBe(PERIPHERAL_IDS.POT_LDR);
      expect(part.state).toEqual({ source: 'pot', pot: 512, light: 60, adc: 512 });
      part.setSource('ldr');
      expect(board.analogRead(A.A3)).toBe(400); // follows config.ldrDirection
    });

    it('takes an id, a starting source and a direction of its own', () => {
      const board = makeBoard({ ldrDirection: 'brighter-lower' });
      const part = new PotLdrPeripheral(A.A0, { id: 'ldr-1', source: 'ldr', ldrDirection: 'brighter-higher' });
      expect(part.id).toBe('ldr-1');
      expect(part.state).toEqual({ source: 'ldr', pot: 512, light: 60, adc: 580 });

      board.addPeripheral(part);
      expect(board.getPeripheral('ldr-1')).toBe(part);
      expect(board.analogRead(A.A0)).toBe(580);
      part.setLight(100);
      expect(board.analogRead(A.A0)).toBe(940);
    });

    it('maps light through the divider in either direction', () => {
      expect(ldrDividerAdc(0, 'brighter-higher')).toBe(40);
      expect(ldrDividerAdc(100, 'brighter-higher')).toBe(940);
      expect(ldrDividerAdc(50, 'brighter-higher')).toBe(490);
      expect(ldrDividerAdc(0, 'brighter-lower')).toBe(940);
      expect(ldrDividerAdc(100, 'brighter-lower')).toBe(40);
      expect(ldrDividerAdc(50, 'brighter-lower')).toBe(490);
    });
  });

  describe('DigitalSensorPeripheral', () => {
    it('is active HIGH by default and drives its pin from the moment it is attached', () => {
      const board = makeBoard();
      const sensor = new DigitalSensorPeripheral('s', 8);
      expect(sensor.activeLevel).toBe('high');
      expect(board.pins[8].inputLevel).toBeNull();
      board.addPeripheral(sensor);
      expect(board.pins[8].inputLevel).toBe(0);
      sensor.setActive(true);
      expect(board.pins[8].inputLevel).toBe(1);
      expect(sensor.state).toEqual({ active: true });
    });

    it('active LOW turns both levels around', () => {
      const board = makeBoard();
      const sensor = new DigitalSensorPeripheral('s', 8, { activeLevel: 'low' });
      board.addPeripheral(sensor);
      expect(board.pins[8].inputLevel).toBe(1);
      sensor.setActive(true);
      expect(board.pins[8].inputLevel).toBe(0);
    });

    it('applies a state set before it was attached, and again after a board reset', () => {
      const board = makeBoard();
      const sensor = new DigitalSensorPeripheral('s', 8);
      sensor.setActive(true);
      board.addPeripheral(sensor);
      expect(board.pins[8].inputLevel).toBe(1);
      board.reset();
      expect(board.pins[8].inputLevel).toBe(1);
      expect(sensor.state).toEqual({ active: true });
    });
  });

  describe('AnalogSensorPeripheral', () => {
    it('presents its level, rounded and within 0..1023', () => {
      const board = makeBoard();
      const sensor = new AnalogSensorPeripheral('s', A.A5);
      board.addPeripheral(sensor);
      expect(sensor.state).toEqual({ value: 512 });
      expect(board.analogRead(5)).toBe(512);

      sensor.setLevel(12.4);
      expect(board.analogRead(A.A5)).toBe(12);
      sensor.setLevel(4096);
      expect(board.analogRead(A.A5)).toBe(1023);
      sensor.setLevel(-4096);
      expect(board.analogRead(A.A5)).toBe(0);
      sensor.setLevel(Number.NaN);
      expect(sensor.state).toEqual({ value: 0 });
    });

    it('presents the level again after a board reset', () => {
      const board = makeBoard();
      const sensor = new AnalogSensorPeripheral('s', A.A5);
      board.addPeripheral(sensor);
      sensor.setLevel(321);
      board.reset();
      expect(board.pins[A.A5].analogInput).toBe(321);
    });
  });

  describe('JoystickPeripheral', () => {
    it('presents two axes and a button that only ever pulls SW down', () => {
      const board = makeBoard();
      const stick = new JoystickPeripheral('j', A.A0, A.A1, 4);
      board.addPeripheral(stick);
      expect(stick.state).toEqual({ x: 512, y: 512, pressed: false });
      expect(board.pins[4].inputLevel).toBeNull();

      stick.setX(1);
      stick.setY(1022.6);
      stick.press();
      expect(board.analogRead(A.A0)).toBe(1);
      expect(board.analogRead(A.A1)).toBe(1023);
      expect(board.pins[4].inputLevel).toBe(0);

      stick.release();
      expect(board.pins[4].inputLevel).toBeNull();
    });

    it('leaves every digital pin alone when SW is not connected', () => {
      const board = makeBoard();
      const stick = new JoystickPeripheral('j', A.A0, A.A1);
      board.addPeripheral(stick);
      expect(stick.swPin).toBeNull();
      stick.press();
      expect(stick.state.pressed).toBe(true);
      expect(board.pins.every((p) => p.inputLevel === null)).toBe(true);
    });

    it('presents the stick again after a board reset', () => {
      const board = makeBoard();
      const stick = new JoystickPeripheral('j', A.A0, A.A1, 4);
      board.addPeripheral(stick);
      stick.setX(700);
      stick.setY(300);
      stick.press();
      board.reset();
      expect(board.pins[A.A0].analogInput).toBe(700);
      expect(board.pins[A.A1].analogInput).toBe(300);
      expect(board.pins[4].inputLevel).toBe(0);
    });
  });
});
