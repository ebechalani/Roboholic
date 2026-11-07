/**
 * Behaviour tests for the "modules" part family (docs/ARDUINO_LAB.md §5):
 * servo, DC motor, ultrasonic sensor, DHT temperature and humidity sensor
 * and the I2C LCD.
 *
 * Small circuits are built with `buildCircuit()` on a virtual clock. The
 * tests drive the pins (directly on the board, or with a real sketch through
 * the transpiler and the executor) and assert on `runtime.state()`; they move
 * every control with `setControl()` and assert on what a sketch then reads;
 * and they check what `checkCircuit()` says about missing and misplaced wires.
 */
import { describe, expect, it } from 'vitest';
import { buildCircuit, checkCircuit } from '@/lib/arduino-lab/circuit/build';
import { PART_MODULES, defaultProps, defaultValues, partModule } from '@/lib/arduino-lab/circuit/catalog';
import { TERMINAL_LABEL_BAND, TERMINAL_PITCH, TERMINAL_STUB } from '@/lib/arduino-lab/circuit/layout';
import {
  MODULE_PARTS,
  dcMotorPart,
  dhtPart,
  lcdAddress,
  lcdAddressName,
  lcdI2cPart,
  servoPart,
  ultrasonicPart,
  type DhtPartState,
  type MotorPartState,
  type ServoPartState,
  type UltrasonicPartState,
} from '@/lib/arduino-lab/circuit/parts/modules';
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
import { DhtPeripheral } from '@/lib/arduino-lab/engine/peripherals/dht';
import { LcdPeripheral } from '@/lib/arduino-lab/engine/peripherals/lcd';
import { MotorPeripheral } from '@/lib/arduino-lab/engine/peripherals/motor';
import { ServoPeripheral } from '@/lib/arduino-lab/engine/peripherals/servo';
import { UltrasonicPeripheral } from '@/lib/arduino-lab/engine/peripherals/ultrasonic';
import { Board } from '@/lib/arduino-lab/engine/runtime/board';
import { VirtualClock } from '@/lib/arduino-lab/engine/runtime/clock';
import { Executor } from '@/lib/arduino-lab/engine/runtime/executor';
import { transpile } from '@/lib/arduino-lab/engine/transpiler';
import type { ConsoleMessage, LcdState } from '@/lib/arduino-lab/engine/types';
import { PERIPHERAL_IDS } from '@/lib/arduino-lab/engine/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Auto-label of each part type, as the palette would give it. */
const LABELS: Record<string, string> = {
  servo: 'Servo 1',
  'dc-motor': 'Motor 1',
  ultrasonic: 'Ultrasonic 1',
  dht: 'DHT 1',
  'lcd-i2c': 'LCD 1',
};

/** A correct wiring of each part type: terminal id -> header hole. */
const WIRING: Record<string, Record<string, string>> = {
  servo: { sig: 'D9', vcc: '5V', gnd: 'GND.1' },
  'dc-motor': { sig: 'D5', vcc: '5V', gnd: 'GND.1' },
  ultrasonic: { vcc: '5V', trig: 'D3', echo: 'D2', gnd: 'GND.1' },
  dht: { vcc: '5V', data: 'D7', gnd: 'GND.1' },
  'lcd-i2c': { gnd: 'GND.1', vcc: '5V', sda: 'A4', scl: 'A5' },
};

const TYPES = Object.keys(WIRING);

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

/** One correctly wired part of a type (id 'p1'), with some of its wires moved (or removed with null). */
function wired(type: string, props: PartProps = {}, changes: Record<string, string | null> = {}): Circuit {
  const wires: Record<string, string> = { ...WIRING[type] };
  for (const [terminal, pin] of Object.entries(changes)) {
    if (pin === null) delete wires[terminal];
    else wires[terminal] = pin;
  }
  return circuitOf([makePart(type, props), wires]);
}

/** Build a circuit for a run and hand back its board, its clock and the runtimes of its parts. */
function start(circuit: Circuit, values: Record<string, PartValues> = {}) {
  const clock = new VirtualClock({ yieldCostMs: 0.02 });
  const built = buildCircuit(circuit, clock, values);
  const runtimeOf = (id: string): PartRuntime => {
    const runtime = built.parts.get(id)?.runtime;
    if (!runtime) throw new Error(`part '${id}' was not built: ${built.issues.map((i) => i.message).join(' | ')}`);
    return runtime;
  };
  return {
    built,
    board: built.board,
    clock,
    runtimeOf,
    /** Live state of a part (the first one by default). */
    state<S>(id = circuit.parts[0].id): S {
      return runtimeOf(id).state() as S;
    },
    /** Move a control of a part (the first one by default). */
    setControl(key: string, value: number | boolean, id = circuit.parts[0].id): void {
      runtimeOf(id).setControl(key, value);
    },
    /** Let `ms` of virtual time pass, with an animation frame before and after. */
    pass(ms: number): void {
      built.board.tick(clock.now());
      clock.advance(ms);
      built.board.tick(clock.now());
    },
  };
}

interface SketchRun {
  /** The serial output split into trimmed, non-empty lines. */
  lines: string[];
  console: ConsoleMessage[];
}

interface SketchOptions {
  /** Passes of loop() to run (default 1). */
  loops?: number;
  /** Called after each complete line the sketch printed, with the number of lines so far. */
  onLine?: (count: number) => void;
}

/**
 * Transpile a sketch and run setup() and a few passes of loop() on an already
 * built board. Throws when the sketch does not transpile or ends in an error.
 */
async function runSketch(board: Board, source: string, options: SketchOptions = {}): Promise<SketchRun> {
  const result = transpile(source);
  if (!result.ok) {
    throw new Error(`transpile failed: ${result.errors.map((e) => `${e.line}:${e.column} ${e.message}`).join('; ')}`);
  }
  let serial = '';
  let seen = 0;
  const unsubscribe = board.serial.onTx((text) => {
    serial += text;
    const count = serial.split('\n').length - 1;
    for (; seen < count; seen++) options.onLine?.(seen + 1);
  });
  const messages: ConsoleMessage[] = [];
  const executor = new Executor({
    board,
    maxLoops: options.loops ?? 1,
    onConsole: (m) => messages.push(m),
    lineMap: result.lineMap,
  });
  await executor.run(result.js);
  unsubscribe();
  if (executor.status === 'error') {
    throw new Error(`the sketch stopped with an error: ${messages.map((m) => m.text).join(' | ')}`);
  }
  const lines = serial
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return { lines, console: messages };
}

const errorsOf = (issues: readonly CircuitIssue[]): CircuitIssue[] => issues.filter((i) => i.severity === 'error');
const warningsOf = (issues: readonly CircuitIssue[]): CircuitIssue[] => issues.filter((i) => i.severity === 'warning');
const messagesOf = (issues: readonly CircuitIssue[]): string[] => issues.map((i) => i.message);

/** The values a 'select' setting offers. */
function optionsOf(props: readonly PropDef[], key: string): string[] {
  const prop = props.find((p) => p.key === key);
  if (!prop || prop.kind !== 'select') throw new Error(`no select setting '${key}'`);
  return prop.options.map((o) => o.value);
}

/** One row of an LCD as the text a student would read on it. */
const lcdRow = (state: LcdState, row: number): string => String.fromCharCode(...state.chars[row]);

/** What `NewPing.ping_cm()` answers for a distance: the sensor gives 58 µs per cm, the library divides by 57. */
const newPingCm = (cm: number): number => Math.trunc((cm * 58) / 57);

// ---------------------------------------------------------------------------
// The family as the catalogue sees it
// ---------------------------------------------------------------------------

describe('modules family: catalogue', () => {
  it('lists the five part types in palette order', () => {
    expect(MODULE_PARTS.map((m) => m.def.type)).toEqual(['servo', 'dc-motor', 'ultrasonic', 'dht', 'lcd-i2c']);
    expect(MODULE_PARTS).toEqual([servoPart, dcMotorPart, ultrasonicPart, dhtPart, lcdI2cPart]);
  });

  it('is part of the catalogue, in the same order', () => {
    const types = PART_MODULES.map((m) => m.def.type);
    const from = types.indexOf('servo');
    expect(from).toBeGreaterThanOrEqual(0);
    expect(types.slice(from, from + MODULE_PARTS.length)).toEqual(MODULE_PARTS.map((m) => m.def.type));
    for (const mod of MODULE_PARTS) expect(partModule(mod.def.type)).toBe(mod);
  });

  it('names every part, its auto-label and its libraries as the contract says', () => {
    const names = MODULE_PARTS.map((m) => [m.def.type, m.def.name, m.def.labelPrefix, m.def.libraries ?? []]);
    expect(names).toEqual([
      ['servo', 'Servo motor', 'Servo', ['Servo.h']],
      ['dc-motor', 'DC motor', 'Motor', []],
      ['ultrasonic', 'Ultrasonic sensor', 'Ultrasonic', []],
      ['dht', 'Temperature & humidity sensor', 'DHT', ['DHT.h']],
      ['lcd-i2c', 'LCD 16×2 (I2C)', 'LCD', ['LiquidCrystal_I2C.h']],
    ]);
    expect(MODULE_PARTS.map((m) => m.def.category)).toEqual(['motion', 'motion', 'sensor', 'sensor', 'display']);
  });

  it('describes every part in plain sentences', () => {
    for (const mod of MODULE_PARTS) {
      const text = mod.def.description;
      expect(text.length).toBeGreaterThan(20);
      expect(text.length).toBeLessThan(130);
      expect(text.endsWith('.')).toBe(true);
      expect(text).not.toContain('!');
    }
  });

  it('starts every part with the settings and control positions of the contract', () => {
    const defaults = Object.fromEntries(
      MODULE_PARTS.map((m) => [m.def.type, { props: defaultProps(m.def), values: defaultValues(m.def) }]),
    );
    expect(defaults).toEqual({
      servo: { props: {}, values: {} },
      'dc-motor': { props: {}, values: {} },
      ultrasonic: { props: {}, values: { distance: 50 } },
      dht: { props: { model: 'DHT11' }, values: { temperature: 24, humidity: 55 } },
      'lcd-i2c': { props: { address: '0x27' }, values: {} },
    });
  });

  it('offers exactly the setting values of the contract', () => {
    expect(servoPart.def.props).toEqual([]);
    expect(dcMotorPart.def.props).toEqual([]);
    expect(ultrasonicPart.def.props).toEqual([]);
    expect(optionsOf(dhtPart.def.props, 'model')).toEqual(['DHT11', 'DHT22']);
    expect(optionsOf(lcdI2cPart.def.props, 'address')).toEqual(['0x27', '0x3F']);
  });

  it('gives every control the kind, range, step and unit of the contract', () => {
    const controls = Object.fromEntries(
      MODULE_PARTS.map((m) => [
        m.def.type,
        m.def.controls.map((c) => (c.kind === 'range' ? [c.key, c.kind, c.min, c.max, c.step, c.unit] : [c.key, c.kind])),
      ]),
    );
    expect(controls).toEqual({
      servo: [],
      'dc-motor': [],
      ultrasonic: [['distance', 'range', 2, 400, 1, 'cm']],
      dht: [
        ['temperature', 'range', -10, 50, 0.5, '°C'],
        ['humidity', 'range', 0, 100, 1, '%'],
      ],
      'lcd-i2c': [],
    });
  });

  it('has the terminals of the contract, in order, with the outputs marked as driving', () => {
    const describeTerminals = (type: string): string[] => {
      const mod = partModule(type);
      if (!mod) throw new Error(`unknown part type ${type}`);
      return mod.def
        .terminals(defaultProps(mod.def))
        .map((t) => `${t.id}:${t.label}:${t.need}${t.drives ? ':drives' : ''}${t.optional ? ':optional' : ''}`);
    };
    expect(describeTerminals('servo')).toEqual(['sig:S:digital', 'vcc:+:power', 'gnd:−:ground']);
    expect(describeTerminals('dc-motor')).toEqual(['sig:IN:digital', 'vcc:+:power', 'gnd:−:ground']);
    expect(describeTerminals('ultrasonic')).toEqual([
      'vcc:+:power',
      'trig:TRIG:digital',
      'echo:ECHO:digital:drives',
      'gnd:−:ground',
    ]);
    expect(describeTerminals('dht')).toEqual(['vcc:+:power', 'data:DATA:digital:drives', 'gnd:−:ground']);
    expect(describeTerminals('lcd-i2c')).toEqual(['gnd:−:ground', 'vcc:+:power', 'sda:SDA:sda', 'scl:SCL:scl']);
  });

  it('lays the terminals out in one centred row under the body', () => {
    for (const mod of MODULE_PARTS) {
      const { size } = mod.def;
      const terminals = mod.def.terminals(defaultProps(mod.def));
      expect(new Set(terminals.map((t) => t.id)).size).toBe(terminals.length);
      for (const [i, t] of terminals.entries()) {
        expect(t.y).toBe(size.h + TERMINAL_STUB);
        if (i > 0) expect(t.x - terminals[i - 1].x).toBe(TERMINAL_PITCH);
      }
      const first = terminals[0];
      const last = terminals[terminals.length - 1];
      expect(first.x + last.x).toBe(size.w);
      // Room for the outermost labels inside the body, and for a drawing above the label strip.
      expect(first.x).toBeGreaterThanOrEqual(TERMINAL_PITCH / 2);
      expect(size.h).toBeGreaterThan(TERMINAL_LABEL_BAND * 3);
    }
  });

  it('gives every runtime peripheral the id of its part', () => {
    for (const type of TYPES) {
      const sim = start(circuitOf([makePart(type, {}, `my-${type}`), WIRING[type]]));
      const runtime = sim.runtimeOf(`my-${type}`);
      expect(runtime.peripherals.map((p) => p.id)).toEqual([`my-${type}`]);
      expect(sim.board.getPeripheral(`my-${type}`)).toBe(runtime.peripherals[0]);
      // state() is called every frame: it must hand out the same live object.
      expect(runtime.state()).toBe(runtime.state());
    }
  });

  it('ignores controls a part does not have', () => {
    for (const type of TYPES) {
      const sim = start(wired(type));
      const before = JSON.stringify(sim.state());
      sim.setControl('no-such-control', 7);
      sim.setControl('pressed', true);
      expect(JSON.stringify(sim.state())).toBe(before);
    }
  });
});

// ---------------------------------------------------------------------------
// Wiring rules shared by the five parts
// ---------------------------------------------------------------------------

describe('modules family: wiring', () => {
  it('has nothing to say about a correctly wired part', () => {
    for (const type of TYPES) {
      expect(checkCircuit(wired(type))).toEqual([]);
      const sim = start(wired(type));
      expect(sim.built.issues).toEqual([]);
      expect(sim.built.parts.get('p1')?.working).toBe(true);
    }
  });

  it('reports every missing wire as an error on that terminal, and leaves the part out of the run', () => {
    for (const type of TYPES) {
      for (const terminal of Object.keys(WIRING[type])) {
        const circuit = wired(type, {}, { [terminal]: null });
        const issues = checkCircuit(circuit);
        expect(issues).toHaveLength(1);
        expect(issues[0]).toMatchObject({ severity: 'error', partId: 'p1', terminal });
        expect(issues[0].message.startsWith(`${LABELS[type]}: `)).toBe(true);
        expect(issues[0].message).toContain('is not connected. Wire it to');

        const built = buildCircuit(circuit, new VirtualClock()).parts.get('p1');
        expect(built?.working).toBe(false);
        expect(built?.runtime).toBeNull();
      }
    }
  });

  it('says where each kind of missing wire has to go', () => {
    const missing = (type: string, terminal: string): string[] =>
      messagesOf(checkCircuit(wired(type, {}, { [terminal]: null })));
    expect(missing('servo', 'sig')).toEqual(['Servo 1: S is not connected. Wire it to a numbered pin.']);
    expect(missing('dc-motor', 'sig')).toEqual(['Motor 1: IN is not connected. Wire it to a numbered pin.']);
    expect(missing('ultrasonic', 'trig')).toEqual(['Ultrasonic 1: TRIG is not connected. Wire it to a numbered pin.']);
    expect(missing('ultrasonic', 'echo')).toEqual(['Ultrasonic 1: ECHO is not connected. Wire it to a numbered pin.']);
    expect(missing('dht', 'data')).toEqual(['DHT 1: DATA is not connected. Wire it to a numbered pin.']);
    expect(missing('dht', 'vcc')).toEqual(['DHT 1: + is not connected. Wire it to 5V.']);
    expect(missing('dc-motor', 'gnd')).toEqual(['Motor 1: − is not connected. Wire it to GND.']);
    expect(missing('lcd-i2c', 'sda')).toEqual(['LCD 1: SDA is not connected. Wire it to A4 (SDA).']);
    expect(missing('lcd-i2c', 'scl')).toEqual(['LCD 1: SCL is not connected. Wire it to A5 (SCL).']);
  });

  it('reports a signal wire that ends on a power pin', () => {
    const moved = (type: string, terminal: string, pin: string): CircuitIssue[] =>
      checkCircuit(wired(type, {}, { [terminal]: pin }));
    expect(messagesOf(moved('servo', 'sig', '5V'))).toEqual(['Servo 1: S must go to a numbered pin, not 5V.']);
    expect(messagesOf(moved('dc-motor', 'sig', 'GND.2'))).toEqual(['Motor 1: IN must go to a numbered pin, not GND.']);
    expect(messagesOf(moved('ultrasonic', 'trig', 'VIN'))).toEqual([
      'Ultrasonic 1: TRIG must go to a numbered pin, not VIN.',
    ]);
    expect(messagesOf(moved('ultrasonic', 'echo', '3V3'))).toEqual([
      'Ultrasonic 1: ECHO must go to a numbered pin, not 3.3V.',
    ]);
    expect(messagesOf(moved('dht', 'data', '5V'))).toEqual(['DHT 1: DATA must go to a numbered pin, not 5V.']);
    for (const issue of [...moved('servo', 'sig', '5V'), ...moved('dht', 'data', '5V')]) {
      expect(issue).toMatchObject({ severity: 'error', partId: 'p1' });
    }
    expect(start(wired('servo', {}, { sig: '5V' })).built.parts.get('p1')?.working).toBe(false);
  });

  it('reports supply wires on the wrong pin for every part', () => {
    for (const type of TYPES) {
      const swapped = checkCircuit(wired(type, {}, { vcc: 'GND.1', gnd: '5V' }));
      expect(messagesOf(swapped).sort()).toEqual(
        [`${LABELS[type]}: + must go to 5V, not GND.`, `${LABELS[type]}: − must go to GND, not 5V.`].sort(),
      );
      expect(errorsOf(swapped)).toHaveLength(2);

      const onPin = checkCircuit(wired(type, {}, { vcc: 'D8' }));
      expect(messagesOf(onPin)).toEqual([`${LABELS[type]}: + must go to 5V, not pin 8.`]);
    }
  });

  it('only warns about 3.3V: the part still runs', () => {
    for (const type of TYPES) {
      const circuit = wired(type, {}, { vcc: '3V3' });
      const issues = checkCircuit(circuit);
      expect(errorsOf(issues)).toEqual([]);
      expect(messagesOf(warningsOf(issues))).toEqual([
        `${LABELS[type]}: + is on 3.3V. This part is made for 5V and may not work.`,
      ]);
      expect(start(circuit).built.parts.get('p1')?.working).toBe(true);
    }
  });

  it('accepts any numbered pin for a signal, analog pins included', () => {
    expect(checkCircuit(wired('servo', {}, { sig: 'A0' }))).toEqual([]);
    expect(checkCircuit(wired('dc-motor', {}, { sig: 'D4' }))).toEqual([]);
    expect(checkCircuit(wired('ultrasonic', {}, { trig: 'A1', echo: 'A2' }))).toEqual([]);
    expect(checkCircuit(wired('dht', {}, { data: 'D13' }))).toEqual([]);
  });

  it('does not let two sensor outputs share a pin', () => {
    const sonar = makePart('ultrasonic', {}, 'u1', 'Ultrasonic 1');
    const dht = makePart('dht', {}, 'd1', 'DHT 1');
    const circuit = circuitOf([sonar, WIRING.ultrasonic], [dht, { ...WIRING.dht, data: 'D2' }]);
    const issues = checkCircuit(circuit);
    expect(issues).toEqual([
      {
        severity: 'error',
        message: 'Ultrasonic 1 and DHT 1 are all connected to pin 2. Each of them needs a pin of its own.',
        partId: 'd1',
        terminal: 'data',
      },
    ]);
    const sim = start(circuit);
    expect(sim.built.parts.get('u1')?.working).toBe(true);
    expect(sim.built.parts.get('d1')?.working).toBe(false);
  });

  it('warns when a sensor output shares its pin with a part that listens', () => {
    const sonar = makePart('ultrasonic', {}, 'u1', 'Ultrasonic 1');
    const servo = makePart('servo', {}, 's1', 'Servo 1');
    const issues = checkCircuit(circuitOf([sonar, WIRING.ultrasonic], [servo, { ...WIRING.servo, sig: 'D2' }]));
    expect(errorsOf(issues)).toEqual([]);
    expect(warningsOf(issues)).toHaveLength(1);
    expect(issues[0]).toMatchObject({ partId: 'u1', terminal: 'echo' });
    expect(issues[0].message).toContain('Ultrasonic 1 and Servo 1 share pin 2.');
  });
});

// ---------------------------------------------------------------------------
// Servo
// ---------------------------------------------------------------------------

describe('servo', () => {
  it('rests in the middle, unattached, when nothing runs', () => {
    expect(servoPart.idle({}, {})).toEqual({ attached: false, angle: 90, target: 90 });
    expect(start(wired('servo')).state<ServoPartState>()).toMatchObject({ attached: false, angle: 90, target: 90 });
  });

  it('follows the pulses on its pin and turns the horn at a real servo speed', () => {
    const sim = start(wired('servo'));
    const state = sim.state<ServoPartState>();

    sim.board.servoWrite(9, 30);
    expect(state).toMatchObject({ attached: true, target: 30, angle: 90 });

    // An SG90 turns about 500 degrees per second: 50 degrees in a tenth of a second.
    sim.pass(100);
    expect(state.angle).toBeCloseTo(40, 6);
    sim.pass(100);
    expect(state.angle).toBe(30);
    sim.pass(500);
    expect(state.angle).toBe(30);

    sim.board.servoWrite(9, 180);
    sim.pass(1000);
    expect(state).toMatchObject({ attached: true, target: 180, angle: 180 });
  });

  it('keeps the commanded angle between 0 and 180 degrees', () => {
    const sim = start(wired('servo'));
    const state = sim.state<ServoPartState>();
    sim.board.servoWrite(9, 400);
    expect(state.target).toBe(180);
    sim.board.servoWrite(9, -20);
    expect(state.target).toBe(0);
  });

  it('stops where it is when the sketch detaches it', () => {
    const sim = start(wired('servo'));
    const state = sim.state<ServoPartState>();
    sim.board.servoWrite(9, 0);
    sim.pass(100);
    sim.board.servoWrite(9, null);
    expect(state.attached).toBe(false);
    sim.pass(1000);
    expect(state.angle).toBeCloseTo(40, 6);
  });

  it('listens to its own pin only', () => {
    const sim = start(wired('servo'));
    sim.board.servoWrite(10, 10);
    sim.board.digitalWrite(9, 1);
    sim.board.analogWrite(9, 200);
    expect(sim.state<ServoPartState>()).toMatchObject({ attached: false, target: 90, angle: 90 });
  });

  it('is driven by the Servo library on whatever pin it is wired to', async () => {
    const sketch = (pin: string): string => `
      #include <Servo.h>
      Servo arm;
      void setup() {
        arm.attach(${pin});
        arm.write(150);
      }
      void loop() {
        delay(10);
      }
    `;
    for (const [hole, pin] of [
      ['D9', '9'],
      ['D4', '4'],
      ['A0', 'A0'],
    ]) {
      const sim = start(wired('servo', {}, { sig: hole }));
      await runSketch(sim.board, sketch(pin));
      const state = sim.state<ServoPartState>();
      expect(state).toMatchObject({ attached: true, target: 150 });
      sim.pass(1000);
      expect(state.angle).toBe(150);
    }
  });

  it('does not move when the sketch attaches another pin', async () => {
    const sim = start(wired('servo'));
    await runSketch(
      sim.board,
      `
      #include <Servo.h>
      Servo arm;
      void setup() {
        arm.attach(6);
        arm.write(10);
      }
      void loop() {
        delay(10);
      }
    `,
    );
    sim.pass(1000);
    expect(sim.state<ServoPartState>()).toMatchObject({ attached: false, target: 90, angle: 90 });
  });

  it('two servos follow two Servo objects, each on its own pin', async () => {
    const left = makePart('servo', {}, 'left', 'Servo 1');
    const right = makePart('servo', {}, 'right', 'Servo 2');
    const circuit = circuitOf([left, WIRING.servo], [right, { ...WIRING.servo, sig: 'D10' }]);
    expect(checkCircuit(circuit)).toEqual([]);

    const sim = start(circuit);
    expect(sim.board.getPeripheral('left')).toBeInstanceOf(ServoPeripheral);
    expect(sim.board.getPeripheral('right')).toBeInstanceOf(ServoPeripheral);
    expect(sim.board.getPeripheral('left')).not.toBe(sim.board.getPeripheral('right'));

    await runSketch(
      sim.board,
      `
      #include <Servo.h>
      Servo left;
      Servo right;
      void setup() {
        left.attach(9);
        right.attach(10);
        left.write(20);
        right.write(160);
      }
      void loop() {
        delay(20);
      }
    `,
    );
    const leftState = sim.state<ServoPartState>('left');
    const rightState = sim.state<ServoPartState>('right');
    expect(leftState).toMatchObject({ attached: true, target: 20 });
    expect(rightState).toMatchObject({ attached: true, target: 160 });
    sim.pass(1000);
    expect(leftState.angle).toBe(20);
    expect(rightState.angle).toBe(160);

    // Detaching one leaves the other under control.
    sim.board.servoWrite(9, null);
    sim.board.servoWrite(10, 45);
    sim.pass(1000);
    expect(leftState).toMatchObject({ attached: false, angle: 20 });
    expect(rightState).toMatchObject({ attached: true, angle: 45 });
  });
});

// ---------------------------------------------------------------------------
// DC motor
// ---------------------------------------------------------------------------

describe('dc-motor', () => {
  it('stands still when nothing runs', () => {
    expect(dcMotorPart.idle({}, {})).toEqual({ running: false, speed: 0, angle: 0 });
    expect(start(wired('dc-motor')).state<MotorPartState>()).toEqual({ running: false, speed: 0, angle: 0 });
  });

  it('runs while its pin is HIGH and spins the propeller', () => {
    const sim = start(wired('dc-motor'));
    const state = sim.state<MotorPartState>();

    sim.board.pinMode(5, 'OUTPUT');
    sim.board.digitalWrite(5, 1);
    expect(state).toMatchObject({ running: true, speed: 1 });
    // Two turns per second at full speed: 72 degrees in a tenth of a second.
    sim.pass(100);
    expect(state.angle).toBeCloseTo(72, 6);

    sim.board.digitalWrite(5, 0);
    expect(state).toMatchObject({ running: false, speed: 0 });
    sim.pass(500);
    expect(state.angle).toBeCloseTo(72, 6);
  });

  it('takes its speed from analogWrite on a ~ pin', () => {
    const sim = start(wired('dc-motor'));
    const state = sim.state<MotorPartState>();

    sim.board.analogWrite(5, 51);
    expect(state.running).toBe(true);
    expect(state.speed).toBeCloseTo(0.2, 6);
    sim.pass(1000);
    expect(state.angle).toBeCloseTo(144, 6);

    sim.board.analogWrite(5, 255);
    expect(state.speed).toBe(1);
    sim.board.analogWrite(5, 0);
    expect(state).toMatchObject({ running: false, speed: 0 });
  });

  it('is only on or off on a pin without PWM', () => {
    const sim = start(wired('dc-motor', {}, { sig: 'D4' }));
    const state = sim.state<MotorPartState>();
    sim.board.analogWrite(4, 200);
    expect(state).toMatchObject({ running: true, speed: 1 });
    sim.board.analogWrite(4, 100);
    expect(state).toMatchObject({ running: false, speed: 0 });
  });

  it('listens to its own pin only', () => {
    const sim = start(wired('dc-motor'));
    sim.board.digitalWrite(6, 1);
    sim.board.analogWrite(3, 255);
    expect(sim.state<MotorPartState>()).toEqual({ running: false, speed: 0, angle: 0 });
  });

  it('is driven by a sketch', async () => {
    const sim = start(wired('dc-motor'));
    await runSketch(
      sim.board,
      `
      const int MOTOR = 5;
      void setup() {
        pinMode(MOTOR, OUTPUT);
        analogWrite(MOTOR, 128);
      }
      void loop() {
        delay(10);
      }
    `,
    );
    const state = sim.state<MotorPartState>();
    expect(state.running).toBe(true);
    expect(state.speed).toBeCloseTo(128 / 255, 6);

    await runSketch(
      sim.board,
      `
      void setup() {
        pinMode(5, OUTPUT);
        digitalWrite(5, HIGH);
        delay(50);
        digitalWrite(5, LOW);
      }
      void loop() {
        delay(10);
      }
    `,
    );
    expect(state).toMatchObject({ running: false, speed: 0 });
  });

  it('two motors run independently, each on its own pin', () => {
    const one = makePart('dc-motor', {}, 'm1', 'Motor 1');
    const two = makePart('dc-motor', {}, 'm2', 'Motor 2');
    const circuit = circuitOf([one, WIRING['dc-motor']], [two, { ...WIRING['dc-motor'], sig: 'D6' }]);
    expect(checkCircuit(circuit)).toEqual([]);

    const sim = start(circuit);
    expect(sim.board.getPeripheral('m1')).toBeInstanceOf(MotorPeripheral);
    expect(sim.board.getPeripheral('m2')).toBeInstanceOf(MotorPeripheral);
    sim.board.digitalWrite(5, 1);
    sim.board.analogWrite(6, 102);
    expect(sim.state<MotorPartState>('m1')).toMatchObject({ running: true, speed: 1 });
    expect(sim.state<MotorPartState>('m2').speed).toBeCloseTo(0.4, 6);
    sim.board.digitalWrite(5, 0);
    expect(sim.state<MotorPartState>('m1').running).toBe(false);
    expect(sim.state<MotorPartState>('m2').running).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Ultrasonic sensor
// ---------------------------------------------------------------------------

/** Sends the trigger pulse and prints the echo time in microseconds, as every HC-SR04 tutorial does. */
const PULSE_IN_SKETCH = `
  const int TRIG_PIN = 3;
  const int ECHO_PIN = 2;
  void setup() {
    pinMode(TRIG_PIN, OUTPUT);
    pinMode(ECHO_PIN, INPUT);
    Serial.begin(9600);
  }
  void loop() {
    digitalWrite(TRIG_PIN, LOW);
    delayMicroseconds(2);
    digitalWrite(TRIG_PIN, HIGH);
    delayMicroseconds(10);
    digitalWrite(TRIG_PIN, LOW);
    long duration = pulseIn(ECHO_PIN, HIGH, 30000);
    Serial.println(duration);
    delay(100);
  }
`;

describe('ultrasonic', () => {
  it('shows the distance of its control when nothing runs', () => {
    expect(ultrasonicPart.idle({}, { distance: 50 })).toEqual({ distanceCm: 50, lastPingAt: null });
    expect(ultrasonicPart.idle({}, { distance: 123 })).toEqual({ distanceCm: 123, lastPingAt: null });
    // A project file can hold anything: fall back to the default, stay inside the sensor's range.
    expect(ultrasonicPart.idle({}, {})).toEqual({ distanceCm: 50, lastPingAt: null });
    expect(ultrasonicPart.idle({}, { distance: true })).toEqual({ distanceCm: 50, lastPingAt: null });
    expect(ultrasonicPart.idle({}, { distance: Number.NaN })).toEqual({ distanceCm: 50, lastPingAt: null });
    expect(ultrasonicPart.idle({}, { distance: 9000 })).toEqual({ distanceCm: 400, lastPingAt: null });
    expect(ultrasonicPart.idle({}, { distance: 0 })).toEqual({ distanceCm: 2, lastPingAt: null });
  });

  it('starts a run at the default distance, or where the slider was left', () => {
    expect(start(wired('ultrasonic')).state<UltrasonicPartState>()).toMatchObject({ distanceCm: 50, lastPingAt: null });
    const sim = start(wired('ultrasonic'), { p1: { distance: 200 } });
    expect(sim.state<UltrasonicPartState>().distanceCm).toBe(200);
  });

  it('answers pulseIn with 58 microseconds per centimetre of the distance control', async () => {
    const sim = start(wired('ultrasonic'));
    const state = sim.state<UltrasonicPartState>();

    // The slider moves while the sketch runs: after the first and after the second reading.
    const run = await runSketch(sim.board, PULSE_IN_SKETCH, {
      loops: 3,
      onLine: (count) => sim.setControl('distance', count === 1 ? 120 : 400),
    });
    expect(run.lines).toEqual(['2900', '6960', '23200']);
    expect(state.distanceCm).toBe(400);
    expect(state.lastPingAt).not.toBeNull();
  });

  it('keeps the distance control inside 2 to 400 cm and ignores values that are not numbers', () => {
    const sim = start(wired('ultrasonic'));
    const state = sim.state<UltrasonicPartState>();
    sim.setControl('distance', 1000);
    expect(state.distanceCm).toBe(400);
    sim.setControl('distance', -3);
    expect(state.distanceCm).toBe(2);
    sim.setControl('distance', 75.5);
    expect(state.distanceCm).toBe(75.5);
    sim.setControl('distance', Number.NaN);
    sim.setControl('distance', true);
    expect(state.distanceCm).toBe(75.5);
  });

  it('records a ping only after a real trigger pulse, and answers nothing without one', async () => {
    const sim = start(wired('ultrasonic'));
    const state = sim.state<UltrasonicPartState>();

    expect(await sim.board.pulseIn(2, 1, 30000)).toBe(0);
    expect(state.lastPingAt).toBeNull();

    sim.board.digitalWrite(3, 1);
    sim.clock.advance(0.01);
    sim.board.digitalWrite(3, 0);
    expect(state.lastPingAt).toBe(sim.clock.now());
    expect(await sim.board.pulseIn(2, 1, 30000)).toBe(2900);

    // The echo of an old ping is long gone.
    sim.clock.advance(200);
    expect(await sim.board.pulseIn(2, 1, 30000)).toBe(0);
  });

  it('reads the wrong pins as "no echo"', async () => {
    // TRIG and ECHO wires swapped compared with what the sketch expects.
    const sim = start(wired('ultrasonic', {}, { trig: 'D2', echo: 'D3' }));
    const run = await runSketch(sim.board, PULSE_IN_SKETCH);
    expect(run.lines).toEqual(['0']);
  });

  it('is read by the NewPing library', async () => {
    const sim = start(wired('ultrasonic'), { p1: { distance: 80 } });
    const run = await runSketch(
      sim.board,
      `
      #include <NewPing.h>
      NewPing sonar(3, 2, 400);
      void setup() {
        Serial.begin(9600);
      }
      void loop() {
        Serial.println(sonar.ping_cm());
        delay(50);
      }
    `,
      { loops: 2, onLine: () => sim.setControl('distance', 10) },
    );
    expect(run.lines).toEqual([String(newPingCm(80)), String(newPingCm(10))]);
    expect(newPingCm(80)).toBe(81);
    expect(newPingCm(10)).toBe(10);
  });

  it('two sensors are read separately with pulseIn, each on its own pins', async () => {
    const near = makePart('ultrasonic', {}, 'near', 'Ultrasonic 1');
    const far = makePart('ultrasonic', {}, 'far', 'Ultrasonic 2');
    const circuit = circuitOf([near, WIRING.ultrasonic], [far, { ...WIRING.ultrasonic, trig: 'D5', echo: 'D4' }]);
    expect(checkCircuit(circuit)).toEqual([]);

    const sim = start(circuit, { near: { distance: 30 }, far: { distance: 250 } });
    expect(sim.board.getPeripheral('near')).toBeInstanceOf(UltrasonicPeripheral);
    expect(sim.board.getPeripheral('far')).toBeInstanceOf(UltrasonicPeripheral);

    const run = await runSketch(
      sim.board,
      `
      long echoTime(int trigPin, int echoPin) {
        digitalWrite(trigPin, LOW);
        delayMicroseconds(2);
        digitalWrite(trigPin, HIGH);
        delayMicroseconds(10);
        digitalWrite(trigPin, LOW);
        return pulseIn(echoPin, HIGH, 30000);
      }
      void setup() {
        pinMode(3, OUTPUT);
        pinMode(2, INPUT);
        pinMode(5, OUTPUT);
        pinMode(4, INPUT);
        Serial.begin(9600);
      }
      void loop() {
        Serial.println(echoTime(3, 2));
        Serial.println(echoTime(5, 4));
        delay(100);
      }
    `,
      { loops: 2, onLine: (count) => count === 2 && sim.setControl('distance', 100, 'far') },
    );
    expect(run.lines).toEqual(['1740', '14500', '1740', '5800']);
    expect(sim.state<UltrasonicPartState>('near').distanceCm).toBe(30);
    expect(sim.state<UltrasonicPartState>('far').distanceCm).toBe(100);
  });

  it('a ping on one sensor is not an echo on the other', async () => {
    const near = makePart('ultrasonic', {}, 'near', 'Ultrasonic 1');
    const far = makePart('ultrasonic', {}, 'far', 'Ultrasonic 2');
    const sim = start(circuitOf([near, WIRING.ultrasonic], [far, { ...WIRING.ultrasonic, trig: 'D5', echo: 'D4' }]));

    sim.board.digitalWrite(3, 1);
    sim.clock.advance(0.01);
    sim.board.digitalWrite(3, 0);
    expect(sim.state<UltrasonicPartState>('near').lastPingAt).not.toBeNull();
    expect(sim.state<UltrasonicPartState>('far').lastPingAt).toBeNull();
    expect(await sim.board.pulseIn(4, 1, 30000)).toBe(0);
  });

  it('two sensors are read separately with NewPing', async () => {
    const near = makePart('ultrasonic', {}, 'near', 'Ultrasonic 1');
    const far = makePart('ultrasonic', {}, 'far', 'Ultrasonic 2');
    const circuit = circuitOf([near, WIRING.ultrasonic], [far, { ...WIRING.ultrasonic, trig: 'D5', echo: 'D4' }]);
    const sim = start(circuit, { near: { distance: 30 }, far: { distance: 250 } });

    const run = await runSketch(
      sim.board,
      `
      #include <NewPing.h>
      NewPing nearSonar(3, 2, 400);
      NewPing farSonar(5, 4, 400);
      void setup() {
        Serial.begin(9600);
      }
      void loop() {
        Serial.println(nearSonar.ping_cm());
        Serial.println(farSonar.ping_cm());
        delay(50);
      }
    `,
      { loops: 2, onLine: (count) => count === 2 && sim.setControl('distance', 12, 'near') },
    );
    expect(run.lines).toEqual([
      String(newPingCm(30)),
      String(newPingCm(250)),
      String(newPingCm(12)),
      String(newPingCm(250)),
    ]);
    expect([newPingCm(30), newPingCm(250), newPingCm(12)]).toEqual([30, 254, 12]);
  });
});

// ---------------------------------------------------------------------------
// DHT temperature and humidity sensor
// ---------------------------------------------------------------------------

/** Prints the temperature and then the humidity every two seconds (the sensor is no faster than that). */
const dhtSketch = (pin: number, model: string): string => `
  #include <DHT.h>
  DHT dht(${pin}, ${model});
  void setup() {
    Serial.begin(9600);
    dht.begin();
  }
  void loop() {
    Serial.println(dht.readTemperature());
    Serial.println(dht.readHumidity());
    delay(2000);
  }
`;

describe('dht', () => {
  it('shows the readings of its controls when nothing runs', () => {
    expect(dhtPart.idle({}, { temperature: 24, humidity: 55 })).toEqual({ temperature: 24, humidity: 55 });
    expect(dhtPart.idle({ model: 'DHT22' }, { temperature: -4.5, humidity: 91 })).toEqual({
      temperature: -4.5,
      humidity: 91,
    });
    expect(dhtPart.idle({}, {})).toEqual({ temperature: 24, humidity: 55 });
    expect(dhtPart.idle({}, { temperature: 300, humidity: -8 })).toEqual({ temperature: 50, humidity: 0 });
    expect(dhtPart.idle({}, { temperature: false, humidity: Number.NaN })).toEqual({ temperature: 24, humidity: 55 });
  });

  it('starts a run at the default readings, or where the sliders were left', () => {
    expect(start(wired('dht')).state<DhtPartState>()).toMatchObject({ temperature: 24, humidity: 55 });
    const sim = start(wired('dht'), { p1: { temperature: 31.5, humidity: 20 } });
    expect(sim.state<DhtPartState>()).toMatchObject({ temperature: 31.5, humidity: 20 });
    expect(sim.board.dhtRead(7)).toEqual({ temperature: 31.5, humidity: 20 });
  });

  it('gives the DHT library the readings of its two controls, for either model', async () => {
    for (const model of optionsOf(dhtPart.def.props, 'model')) {
      const sim = start(wired('dht', { model }));
      // Both sliders move after the first pair of readings.
      const run = await runSketch(sim.board, dhtSketch(7, model), {
        loops: 2,
        onLine: (count) => {
          if (count !== 2) return;
          sim.setControl('temperature', 30.5);
          sim.setControl('humidity', 80);
        },
      });
      expect(run.lines).toEqual(['24.00', '55.00', '30.50', '80.00']);
      expect(sim.state<DhtPartState>()).toMatchObject({ temperature: 30.5, humidity: 80 });
    }
  });

  it('moves one reading without disturbing the other', () => {
    const sim = start(wired('dht'));
    sim.setControl('temperature', -2.5);
    expect(sim.board.dhtRead(7)).toEqual({ temperature: -2.5, humidity: 55 });
    sim.setControl('humidity', 12);
    expect(sim.board.dhtRead(7)).toEqual({ temperature: -2.5, humidity: 12 });
  });

  it('keeps the controls inside their ranges and ignores values that are not numbers', () => {
    const sim = start(wired('dht'));
    const state = sim.state<DhtPartState>();
    sim.setControl('temperature', 99);
    sim.setControl('humidity', 150);
    expect(state).toMatchObject({ temperature: 50, humidity: 100 });
    sim.setControl('temperature', -40);
    sim.setControl('humidity', -5);
    expect(state).toMatchObject({ temperature: -10, humidity: 0 });
    sim.setControl('temperature', Number.NaN);
    sim.setControl('humidity', true);
    expect(state).toMatchObject({ temperature: -10, humidity: 0 });
  });

  it('reads as "not a number" when the sketch asks the wrong pin', async () => {
    const sim = start(wired('dht'));
    const run = await runSketch(sim.board, dhtSketch(8, 'DHT11'));
    expect(run.lines).toEqual(['nan', 'nan']);
  });

  it('two sensors are read separately, each on its own pin', async () => {
    const indoor = makePart('dht', { model: 'DHT11' }, 'indoor', 'DHT 1');
    const outdoor = makePart('dht', { model: 'DHT22' }, 'outdoor', 'DHT 2');
    const circuit = circuitOf([indoor, WIRING.dht], [outdoor, { ...WIRING.dht, data: 'D8' }]);
    expect(checkCircuit(circuit)).toEqual([]);

    const sim = start(circuit, { outdoor: { temperature: 3.5, humidity: 90 } });
    expect(sim.board.getPeripheral('indoor')).toBeInstanceOf(DhtPeripheral);
    expect(sim.board.getPeripheral('outdoor')).toBeInstanceOf(DhtPeripheral);

    const run = await runSketch(
      sim.board,
      `
      #include <DHT.h>
      DHT indoor(7, DHT11);
      DHT outdoor(8, DHT22);
      void setup() {
        Serial.begin(9600);
        indoor.begin();
        outdoor.begin();
      }
      void loop() {
        Serial.println(indoor.readTemperature());
        Serial.println(outdoor.readTemperature());
        Serial.println(outdoor.readHumidity());
        delay(2000);
      }
    `,
    );
    expect(run.lines).toEqual(['24.00', '3.50', '90.00']);
  });
});

// ---------------------------------------------------------------------------
// LCD 16x2 with an I2C backpack
// ---------------------------------------------------------------------------

/** Starts the display at an address and prints a word on each row. */
const lcdSketch = (address: string, top: string, bottom: string): string => `
  #include <Wire.h>
  #include <LiquidCrystal_I2C.h>
  LiquidCrystal_I2C lcd(${address}, 16, 2);
  void setup() {
    lcd.init();
    lcd.backlight();
    lcd.setCursor(0, 0);
    lcd.print("${top}");
    lcd.setCursor(3, 1);
    lcd.print("${bottom}");
  }
  void loop() {
    delay(100);
  }
`;

const BLANK_ROW = ' '.repeat(16);

describe('lcd-i2c', () => {
  it('is dark and blank when nothing runs', () => {
    const idle = lcdI2cPart.idle({ address: '0x27' }, {});
    expect(idle).toMatchObject({ cols: 16, rows: 2, backlight: false, cursorVisible: false, blink: false });
    expect([lcdRow(idle, 0), lcdRow(idle, 1)]).toEqual([BLANK_ROW, BLANK_ROW]);
    expect(idle.customChars).toHaveLength(8);
    // Every idle LCD shares this object, so it must not be writable.
    expect(lcdI2cPart.idle({ address: '0x3F' }, {})).toBe(idle);
    expect(Object.isFrozen(idle)).toBe(true);
    expect(Object.isFrozen(idle.chars[0])).toBe(true);
  });

  it('reads its address setting as the number a sketch uses', () => {
    expect(lcdAddress({ address: '0x27' })).toBe(0x27);
    expect(lcdAddress({ address: '0x3F' })).toBe(0x3f);
    expect(lcdAddress({ address: '0x3f' })).toBe(0x3f);
    expect(lcdAddress({})).toBe(0x27);
    expect(lcdAddress({ address: 'banana' })).toBe(0x27);
    expect(lcdAddressName(0x27)).toBe('0x27');
    expect(lcdAddressName(0x3f)).toBe('0x3F');
  });

  it('is a 16x2 display at the address of its setting', () => {
    for (const [address, value] of [
      ['0x27', 0x27],
      ['0x3F', 0x3f],
    ] as const) {
      const sim = start(wired('lcd-i2c', { address }));
      const lcd = sim.board.getPeripheral<LcdPeripheral>('p1');
      expect(lcd).toBeInstanceOf(LcdPeripheral);
      expect(lcd).toMatchObject({ address: value, cols: 16, rows: 2 });
      expect(sim.board.i2cDevice(value)).toBe(lcd);
      expect(sim.board.i2cDevice(value === 0x27 ? 0x3f : 0x27)).toBeUndefined();
    }
  });

  it('shows what a sketch prints with LiquidCrystal_I2C', async () => {
    const sim = start(wired('lcd-i2c'));
    const state = sim.state<LcdState>();
    expect(state.backlight).toBe(false);

    const run = await runSketch(sim.board, lcdSketch('0x27', 'Hello', '42 cm'));
    expect(run.console).toEqual([]);
    expect(state.backlight).toBe(true);
    expect(state.displayOn).toBe(true);
    expect(lcdRow(state, 0)).toBe('Hello'.padEnd(16));
    expect(lcdRow(state, 1)).toBe('   42 cm'.padEnd(16));
  });

  it('works on the SDA and SCL holes as well as on A4 and A5', async () => {
    const circuit = wired('lcd-i2c', {}, { sda: 'SDA', scl: 'SCL' });
    expect(checkCircuit(circuit)).toEqual([]);
    const sim = start(circuit);
    await runSketch(sim.board, lcdSketch('0x27', 'Hi', 'there'));
    expect(lcdRow(sim.state<LcdState>(), 0)).toBe('Hi'.padEnd(16));
  });

  it('answers only at its own address', async () => {
    // Set to 0x3F: a sketch written for 0x3F works...
    const right = start(wired('lcd-i2c', { address: '0x3F' }));
    const ok = await runSketch(right.board, lcdSketch('0x3F', 'Hello', 'world'));
    expect(ok.console).toEqual([]);
    expect(lcdRow(right.state<LcdState>(), 0)).toBe('Hello'.padEnd(16));
    expect(right.state<LcdState>().backlight).toBe(true);

    // ...and one written for 0x27 finds nothing, stays dark, and is told so.
    const wrong = start(wired('lcd-i2c', { address: '0x3F' }));
    const lost = await runSketch(wrong.board, lcdSketch('0x27', 'Hello', 'world'));
    expect(lcdRow(wrong.state<LcdState>(), 0)).toBe(BLANK_ROW);
    expect(wrong.state<LcdState>().backlight).toBe(false);
    expect(lost.console.some((m) => m.level === 'warn' && m.text.includes('0x27'))).toBe(true);
  });

  it('draws the cursor, the blink flag and the characters a sketch makes itself', async () => {
    const sim = start(wired('lcd-i2c'));
    await runSketch(
      sim.board,
      `
      #include <LiquidCrystal_I2C.h>
      const int HEART = 0;
      LiquidCrystal_I2C lcd(0x27, 16, 2);
      byte heart[8] = { B00000, B01010, B11111, B11111, B01110, B00100, B00000, B00000 };
      void setup() {
        lcd.init();
        lcd.createChar(HEART, heart);
        lcd.setCursor(0, 1);
        lcd.write(HEART);
        lcd.print("ok");
        lcd.cursor();
        lcd.blink();
      }
      void loop() {
        delay(100);
      }
    `,
    );
    const state = sim.state<LcdState>();
    expect(state.customChars[0]).toEqual([0, 10, 31, 31, 14, 4, 0, 0]);
    expect(state.chars[1].slice(0, 4)).toEqual([0, 'o'.charCodeAt(0), 'k'.charCodeAt(0), 32]);
    expect(state).toMatchObject({ cursorVisible: true, blink: true, cursorRow: 1, cursorCol: 3, backlight: false });
  });

  it('two LCDs on different addresses each show their own text', async () => {
    const top = makePart('lcd-i2c', { address: '0x27' }, 'lcd-a', 'LCD 1');
    const bottom = makePart('lcd-i2c', { address: '0x3F' }, 'lcd-b', 'LCD 2');
    const circuit = circuitOf([top, WIRING['lcd-i2c']], [bottom, { ...WIRING['lcd-i2c'], sda: 'SDA', scl: 'SCL' }]);
    // They share the two bus pins, and that is how I2C is meant to be used.
    expect(checkCircuit(circuit)).toEqual([]);

    const sim = start(circuit);
    await runSketch(
      sim.board,
      `
      #include <LiquidCrystal_I2C.h>
      LiquidCrystal_I2C first(0x27, 16, 2);
      LiquidCrystal_I2C second(0x3F, 16, 2);
      void setup() {
        first.init();
        first.backlight();
        first.print("Temperature");
        second.init();
        second.print("Humidity");
      }
      void loop() {
        delay(100);
      }
    `,
    );
    expect(lcdRow(sim.state<LcdState>('lcd-a'), 0)).toBe('Temperature'.padEnd(16));
    expect(lcdRow(sim.state<LcdState>('lcd-b'), 0)).toBe('Humidity'.padEnd(16));
    expect(sim.state<LcdState>('lcd-a').backlight).toBe(true);
    expect(sim.state<LcdState>('lcd-b').backlight).toBe(false);
  });

  it('reports two LCDs on the same address, and says which setting to change', () => {
    for (const address of ['0x27', '0x3F']) {
      const other = address === '0x27' ? '0x3F' : '0x27';
      const first = makePart('lcd-i2c', { address }, 'lcd-a', 'LCD 1');
      const second = makePart('lcd-i2c', { address }, 'lcd-b', 'LCD 2');
      const circuit = circuitOf([first, WIRING['lcd-i2c']], [second, WIRING['lcd-i2c']]);

      expect(checkCircuit(circuit)).toEqual([
        {
          severity: 'error',
          message: `LCD 2: LCD 1 already uses the address ${address}. Set LCD 2 to ${other} in its settings, and use ${other} for it in your sketch.`,
          partId: 'lcd-b',
        },
      ]);

      // The first one keeps the address and runs; the second is left out.
      const sim = start(circuit);
      expect(sim.built.parts.get('lcd-a')?.working).toBe(true);
      expect(sim.built.parts.get('lcd-b')?.working).toBe(false);
      expect(sim.board.i2cDevice(lcdAddress({ address }))).toBe(sim.board.getPeripheral('lcd-a'));
    }
  });

  it('treats an LCD without an address setting as 0x27', () => {
    const first = makePart('lcd-i2c', {}, 'lcd-a', 'LCD 1');
    const second = makePart('lcd-i2c', { address: '0x27' }, 'lcd-b', 'LCD 2');
    const issues = checkCircuit(circuitOf([first, WIRING['lcd-i2c']], [second, WIRING['lcd-i2c']]));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: 'error', partId: 'lcd-b' });
  });

  it('says so when both addresses are taken', () => {
    const parts = [
      makePart('lcd-i2c', { address: '0x27' }, 'lcd-a', 'LCD 1'),
      makePart('lcd-i2c', { address: '0x3F' }, 'lcd-b', 'LCD 2'),
      makePart('lcd-i2c', { address: '0x27' }, 'lcd-c', 'LCD 3'),
    ];
    const circuit = circuitOf(...parts.map((p): [Part, Record<string, string>] => [p, WIRING['lcd-i2c']]));
    expect(checkCircuit(circuit)).toEqual([
      {
        severity: 'error',
        message:
          'LCD 3: LCD 1 already uses the address 0x27. 0x3F is taken too. One board can run two of these LCDs, so take one away.',
        partId: 'lcd-c',
      },
    ]);
  });

  it('reports bus wires on the wrong pins', () => {
    const moved = (changes: Record<string, string>): string[] => messagesOf(checkCircuit(wired('lcd-i2c', {}, changes)));
    expect(moved({ sda: 'A5', scl: 'A4' }).sort()).toEqual(
      [
        'LCD 1: SDA must go to A4 (the SDA pin), not pin A5.',
        'LCD 1: SCL must go to A5 (the SCL pin), not pin A4.',
      ].sort(),
    );
    expect(moved({ scl: 'D2' })).toEqual(['LCD 1: SCL must go to A5 (the SCL pin), not pin 2.']);
    expect(moved({ sda: '5V' })).toEqual(['LCD 1: SDA must go to A4 (the SDA pin), not 5V.']);
    expect(start(wired('lcd-i2c', {}, { scl: 'D2' })).built.parts.get('p1')?.working).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The engine peripherals stay what they were for the ZERO1 board
// ---------------------------------------------------------------------------

describe('modules family: engine peripherals', () => {
  it('keep their ZERO1 ids when no id is given', () => {
    expect(new ServoPeripheral(4).id).toBe(PERIPHERAL_IDS.SERVO);
    expect(new MotorPeripheral(14).id).toBe(PERIPHERAL_IDS.MOTOR);
    expect(new UltrasonicPeripheral(3, 2).id).toBe(PERIPHERAL_IDS.ULTRASONIC);
    expect(new DhtPeripheral(5).id).toBe(PERIPHERAL_IDS.DHT);
    expect(new LcdPeripheral().id).toBe(PERIPHERAL_IDS.LCD);
    expect(new LcdPeripheral(0x3f, 16, 2).id).toBe(PERIPHERAL_IDS.LCD);
  });

  it('take an explicit id, so one board can hold several of a kind', () => {
    expect(new ServoPeripheral(9, { id: 'a' })).toMatchObject({ id: 'a', pin: 9 });
    expect(new MotorPeripheral(5, { id: 'b' })).toMatchObject({ id: 'b', pin: 5 });
    expect(new UltrasonicPeripheral(3, 2, { id: 'c' })).toMatchObject({ id: 'c', trigPin: 3, echoPin: 2 });
    expect(new DhtPeripheral(7, { id: 'd' })).toMatchObject({ id: 'd', pin: 7 });
    expect(new LcdPeripheral(0x3f, 16, 2, { id: 'e' })).toMatchObject({ id: 'e', address: 0x3f, cols: 16, rows: 2 });

    const board = new Board(new VirtualClock());
    const one = new ServoPeripheral(9, { id: 'one' });
    const two = new ServoPeripheral(10, { id: 'two' });
    board.addPeripheral(one);
    board.addPeripheral(two);
    expect(board.getPeripheral('one')).toBe(one);
    expect(board.getPeripheral('two')).toBe(two);
    board.servoWrite(10, 12);
    expect(one.state.attached).toBe(false);
    expect(two.state).toMatchObject({ attached: true, target: 12 });
  });

  it('keep the physical settings of a part when the board is reset', () => {
    const sonar = makePart('ultrasonic', {}, 'u1', 'Ultrasonic 1');
    const dht = makePart('dht', {}, 'd1', 'DHT 1');
    const sim = start(circuitOf([sonar, WIRING.ultrasonic], [dht, WIRING.dht]), {
      u1: { distance: 77 },
      d1: { temperature: 18, humidity: 40 },
    });
    sim.board.reset();
    expect(sim.state<UltrasonicPartState>('u1').distanceCm).toBe(77);
    expect(sim.state<DhtPartState>('d1')).toMatchObject({ temperature: 18, humidity: 40 });
  });
});
