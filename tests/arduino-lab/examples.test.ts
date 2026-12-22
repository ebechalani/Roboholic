/**
 * Tests for the starting circuits and the example projects
 * (docs/ARDUINO_LAB.md §11).
 *
 * Every example is checked three ways: its circuit has no wiring issue and
 * its parts do not overlap on the canvas; its sketch transpiles; and a run of
 * virtual time does what the example's description says, asserted on the
 * parts' live state and on the Serial Monitor. Where an example needs input,
 * the test operates the controls (presses a button, moves a slider, types in
 * the monitor) at chosen moments of virtual time.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILTIN_LED_ID, buildCircuit, checkCircuit } from '@/lib/arduino-lab/circuit/build';
import { partModule } from '@/lib/arduino-lab/circuit/catalog';
import { TERMINAL_STUB } from '@/lib/arduino-lab/circuit/layout';
import {
  BOARD_CLEARANCE,
  PART_GAP,
  ZERO1_PARTS,
  blankPreset,
  circuitBuilder,
  zero1Preset,
} from '@/lib/arduino-lab/circuit/presets';
import type { BuiltCircuit, Circuit, Part, PartValues } from '@/lib/arduino-lab/circuit/types';
import { UNO_SIZE, headerPin } from '@/lib/arduino-lab/circuit/uno';
import {
  CHRISTMAS_EXAMPLES,
  EXAMPLES,
  EXAMPLE_GROUPS,
  FIRST_STEPS_EXAMPLES,
  FIRST_STEPS_GROUP,
  FIRST_STEPS_PARTS,
  ZERO1_EXAMPLES,
  ZERO1_GROUPS,
  findExample,
  type LabExample,
} from '@/lib/arduino-lab/examples';
import {
  CHRISTMAS_SKETCHES,
  CHRISTMAS_SKETCH_IDS,
  FIRST_STEPS_SKETCHES,
  FIRST_STEPS_SKETCH_IDS,
  ZERO1_SKETCHES,
  ZERO1_SKETCH_IDS,
} from '@/lib/arduino-lab/examples/sketches';
import type { Board } from '@/lib/arduino-lab/engine/runtime/board';
import { VirtualClock } from '@/lib/arduino-lab/engine/runtime/clock';
import { Executor } from '@/lib/arduino-lab/engine/runtime/executor';
import { transpile } from '@/lib/arduino-lab/engine/transpiler';
import type {
  BoardEvent,
  BuzzerState,
  ConsoleMessage,
  LcdState,
  LedState,
  LedPeripheral,
  MotorState,
  RgbState,
  ServoState,
  SevenSegState,
} from '@/lib/arduino-lab/engine/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const EXAMPLES_DIR = path.resolve(__dirname, '../../src/lib/arduino-lab/examples');

/** The `.ino` files of a folder under `examples/`, by id (file name without the extension). */
function inoFiles(folder: string): Record<string, string> {
  const dir = path.join(EXAMPLES_DIR, folder);
  const out: Record<string, string> = {};
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.ino')) continue;
    out[path.basename(file, '.ino')] = readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

/** 74HC595 patterns of the digits 0..9 as the ZERO1 sketches send them (bit 0 = segment a). */
const DIGITS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];

/** Virtual milliseconds one pass round a busy `loop()` costs: a real UNO manages a few of them per 0.05 ms. */
const YIELD_COST_MS = 0.05;

/**
 * A virtual clock that can run something at a chosen moment: press a
 * button, move a slider, look at a part. The callbacks fire from inside the
 * sketch's own `delay()` and loop ticks, so they see the parts as a student
 * would at that moment.
 */
class LabClock extends VirtualClock {
  private readonly due: { at: number; run: () => void }[] = [];
  /** Called after every move of the clock: the test's animation frame. */
  frame: (() => void) | null = null;

  /** Run `run` once the clock reaches `ms`. */
  at(ms: number, run: () => void): void {
    this.due.push({ at: ms, run });
  }

  override advance(ms: number): void {
    super.advance(ms);
    for (;;) {
      let next = -1;
      for (let i = 0; i < this.due.length; i++) {
        if (this.due[i].at <= this.now() && (next < 0 || this.due[i].at < this.due[next].at)) next = i;
      }
      if (next < 0) break;
      const [{ run }] = this.due.splice(next, 1);
      run();
    }
    this.frame?.();
  }
}

/** Everything a test can look at and operate while an example runs. */
interface Run {
  example: LabExample;
  board: Board;
  clock: LabClock;
  built: BuiltCircuit;
  /** Every board event since the start. */
  events: BoardEvent[];
  /** Everything the sketch printed. */
  serial: string;
  /** The serial output as trimmed, non-empty lines. */
  lines: string[];
  console: ConsoleMessage[];
  /** Live state of a part. */
  state<S>(partId: string): S;
  /** Move a control of a part, as the canvas would. */
  control(partId: string, key: string, value: number | boolean): void;
  /** Run something at a moment of virtual time. */
  at(ms: number, run: () => void): void;
}

interface RunOptions {
  /** Virtual time to run for. */
  stopAfterMs: number;
  /** Control positions to start with, per part id. */
  values?: Record<string, PartValues>;
  /** A circuit to run on instead of the example's own (the same parts with other settings). */
  circuit?: Circuit;
  /** Called once the board is built and before the sketch starts: type in the monitor, schedule things. */
  before?: (run: Run) => void;
}

/** Run an example for a stretch of virtual time and hand back what happened. The run must end cleanly. */
async function runExample(id: string, options: RunOptions): Promise<Run> {
  const example = findExample(id);
  if (!example) throw new Error(`there is no example '${id}'`);
  const circuit = options.circuit ?? example.circuit;

  const clock = new LabClock({ yieldCostMs: YIELD_COST_MS });
  const built = buildCircuit(circuit, clock, options.values ?? {});
  const errors = built.issues.filter((i) => i.severity === 'error');
  expect(errors.map((i) => i.message), `wiring errors in ${id}`).toEqual([]);
  const board = built.board;
  clock.frame = () => board.tick(clock.now());

  const events: BoardEvent[] = [];
  board.on((e) => events.push(e));
  const run: Run = {
    example,
    board,
    clock,
    built,
    events,
    serial: '',
    lines: [],
    console: [],
    state<S>(partId: string): S {
      const runtime = built.parts.get(partId)?.runtime;
      if (!runtime) throw new Error(`part '${partId}' is not running in ${id}`);
      return runtime.state() as S;
    },
    control(partId, key, value) {
      const runtime = built.parts.get(partId)?.runtime;
      if (!runtime) throw new Error(`part '${partId}' is not running in ${id}`);
      runtime.setControl(key, value);
    },
    at: (ms, fn) => clock.at(ms, fn),
  };
  board.serial.onTx((text) => {
    run.serial += text;
  });
  options.before?.(run);

  const result = transpile(example.code);
  if (!result.ok) {
    throw new Error(`${id} does not transpile: ${result.errors.map((e) => `${e.line}:${e.column} ${e.message}`).join('; ')}`);
  }
  const executor = new Executor({
    board,
    stopAfterMs: options.stopAfterMs,
    lineMap: result.lineMap,
    onConsole: (m) => run.console.push(m),
  });
  await executor.run(result.js);

  const problems = run.console.filter((m) => m.level === 'error').map((m) => m.text);
  expect(problems, `runtime errors in ${id}`).toEqual([]);
  expect(executor.status, `${id} should stop cleanly`).toBe('stopped');
  run.lines = run.serial
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return run;
}

/** One row of an LCD as a student reads it; codes outside printable ASCII are shown as `<code>`. */
function lcdRow(state: LcdState, row: number): string {
  return state.chars[row].map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : `<${c}>`)).join('');
}

/** The levels written to a pin, in order. */
function writesTo(run: Run, pin: number): number[] {
  return run.events.flatMap((e) => (e.type === 'digitalWrite' && e.pin === pin ? [e.level] : []));
}

/** The box a part's body and pins take on the canvas. */
function boxOf(part: Part): { x: number; y: number; w: number; h: number } {
  const def = partModule(part.type)?.def;
  if (!def) throw new Error(`unknown part type '${part.type}'`);
  return { x: part.x, y: part.y, w: def.size.w, h: def.size.h + TERMINAL_STUB };
}

type Box = ReturnType<typeof boxOf>;

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Every pair of parts that share canvas space, as 'label / label'. */
function overlappingPairs(circuit: Circuit): string[] {
  const out: string[] = [];
  for (let i = 0; i < circuit.parts.length; i++) {
    for (let j = i + 1; j < circuit.parts.length; j++) {
      if (overlaps(boxOf(circuit.parts[i]), boxOf(circuit.parts[j]))) {
        out.push(`${circuit.parts[i].label} / ${circuit.parts[j].label}`);
      }
    }
  }
  return out;
}

/** Terminal id → header hole for one part. */
function wiringOf(circuit: Circuit, partId: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const w of circuit.wires) if (w.part === partId) out[w.terminal] = w.pin;
  return out;
}

/** The ZERO1 preset with one part's settings changed. */
function zero1With(partId: string, props: Record<string, string>): Circuit {
  const circuit = zero1Preset();
  const part = circuit.parts.find((p) => p.id === partId);
  if (!part) throw new Error(`no part '${partId}' in the ZERO1 preset`);
  part.props = { ...part.props, ...props };
  return circuit;
}

const Z = ZERO1_PARTS;
const F = FIRST_STEPS_PARTS;

// ---------------------------------------------------------------------------
// The examples menu
// ---------------------------------------------------------------------------

describe('examples: the menu', () => {
  it('lists the First steps first, then the 21 ZERO1 lessons, then Christmas, with unique ids', () => {
    expect(EXAMPLES).toHaveLength(30);
    expect(EXAMPLES.slice(0, 8)).toEqual(FIRST_STEPS_EXAMPLES);
    expect(EXAMPLES.slice(8, 29)).toEqual(ZERO1_EXAMPLES);
    expect(EXAMPLES.slice(29)).toEqual(CHRISTMAS_EXAMPLES);
    expect(new Set(EXAMPLES.map((e) => e.id)).size).toBe(EXAMPLES.length);
    expect(EXAMPLE_GROUPS).toEqual(['First steps', 'Outputs', 'Inputs', 'Display', 'Projects', 'Christmas']);
    expect(FIRST_STEPS_GROUP).toBe('First steps');
    expect([...ZERO1_GROUPS]).toEqual(['Outputs', 'Inputs', 'Display', 'Projects']);
  });

  it('keeps the groups together, in menu order', () => {
    const order = EXAMPLES.map((e) => EXAMPLE_GROUPS.indexOf(e.group));
    expect(order.every((g) => g >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('has the eight First steps in teaching order and the ZERO1 lessons in lesson order', () => {
    expect(FIRST_STEPS_EXAMPLES.map((e) => e.title)).toEqual([
      'Blink an LED',
      'Button and LED',
      'Dimmer with a potentiometer',
      'Servo sweep',
      'Distance to the Serial Monitor',
      'Temperature on the LCD',
      'Traffic light',
      'NeoPixel rainbow',
    ]);
    expect(ZERO1_EXAMPLES.map((e) => e.id)).toEqual([...ZERO1_SKETCH_IDS]);
    expect(ZERO1_EXAMPLES.map((e) => e.group)).toEqual([
      ...Array<string>(7).fill('Outputs'),
      ...Array<string>(7).fill('Inputs'),
      ...Array<string>(2).fill('Display'),
      ...Array<string>(5).fill('Projects'),
    ]);
  });

  it('gives every example a title, a plain description and a sketch with setup() and loop()', () => {
    for (const e of EXAMPLES) {
      expect(e.title.length, e.id).toBeGreaterThan(3);
      expect(e.description.length, e.id).toBeGreaterThan(30);
      expect(e.description.endsWith('.'), e.id).toBe(true);
      expect(e.description, e.id).not.toContain('!');
      expect(e.code, e.id).toMatch(/void setup\(\)/);
      expect(e.code, e.id).toMatch(/void loop\(\)/);
      expect(e.circuit.board).toBe('uno');
    }
  });

  it('embeds every .ino file exactly, so the generated module is up to date', () => {
    const zero1 = inoFiles('zero1');
    expect(Object.keys(zero1).sort()).toEqual([...ZERO1_SKETCH_IDS]);
    for (const id of ZERO1_SKETCH_IDS) expect(ZERO1_SKETCHES[id], id).toBe(zero1[id]);
    const firstSteps = inoFiles('first-steps');
    expect(Object.keys(firstSteps).sort()).toEqual([...FIRST_STEPS_SKETCH_IDS]);
    for (const id of FIRST_STEPS_SKETCH_IDS) expect(FIRST_STEPS_SKETCHES[id], id).toBe(firstSteps[id]);
    const christmas = inoFiles('christmas');
    expect(Object.keys(christmas).sort()).toEqual([...CHRISTMAS_SKETCH_IDS]);
    for (const id of CHRISTMAS_SKETCH_IDS) expect(CHRISTMAS_SKETCHES[id], id).toBe(christmas[id]);
    for (const e of EXAMPLES) expect(e.code).toBe({ ...zero1, ...firstSteps, ...christmas }[e.id]);
  });

  it('finds an example by id', () => {
    expect(findExample('blink')?.title).toBe('Blink an LED');
    expect(findExample('01_blink_red')?.group).toBe('Outputs');
    expect(findExample('nope')).toBeUndefined();
  });

  it('gives every example a circuit of its own', () => {
    const circuits = EXAMPLES.map((e) => e.circuit);
    expect(new Set(circuits).size).toBe(circuits.length);
    const parts = EXAMPLES.flatMap((e) => e.circuit.parts);
    expect(new Set(parts).size).toBe(parts.length);
  });
});

// ---------------------------------------------------------------------------
// Circuits and presets
// ---------------------------------------------------------------------------

describe('examples: circuits', () => {
  for (const e of EXAMPLES) {
    it(`${e.id} uses known parts and header pins, and has no wiring issue`, () => {
      const ids = new Set<string>();
      for (const part of e.circuit.parts) {
        expect(partModule(part.type), `${e.id}: part type ${part.type}`).toBeDefined();
        expect(ids.has(part.id), `${e.id}: two parts are called ${part.id}`).toBe(false);
        ids.add(part.id);
      }
      const wireIds = new Set<string>();
      for (const wire of e.circuit.wires) {
        expect(wireIds.has(wire.id), `${e.id}: two wires are called ${wire.id}`).toBe(false);
        wireIds.add(wire.id);
        const part = e.circuit.parts.find((p) => p.id === wire.part);
        expect(part, `${e.id}: wire ${wire.id} belongs to no part`).toBeDefined();
        const terminals = partModule(part!.type)!.def.terminals(part!.props);
        expect(terminals.map((t) => t.id), `${e.id}: ${part!.label} has no terminal ${wire.terminal}`).toContain(wire.terminal);
        expect(headerPin(wire.pin)?.net, `${e.id}: ${wire.pin} is not a hole a wire can go into`).toBeTruthy();
      }
      expect(checkCircuit(e.circuit).map((i) => i.message)).toEqual([]);
    });
  }

  it('lays every example out above the board with nothing overlapping', () => {
    for (const e of EXAMPLES) {
      expect(overlappingPairs(e.circuit), e.id).toEqual([]);
      for (const part of e.circuit.parts) {
        const box = boxOf(part);
        expect(box.y + box.h, `${e.id}: ${part.label} is too close to the board`).toBeLessThanOrEqual(-BOARD_CLEARANCE);
        expect(Number.isInteger(part.x) && Number.isInteger(part.y), `${e.id}: ${part.label} is off the pixel grid`).toBe(true);
      }
    }
  });
});

describe('presets', () => {
  it('blankPreset is a bare UNO', () => {
    expect(blankPreset()).toEqual({ board: 'uno', parts: [], wires: [] });
    expect(blankPreset()).not.toBe(blankPreset());
  });

  it('zero1Preset puts every part of the ZERO1 board on the pin it is soldered to', () => {
    const circuit = zero1Preset();
    expect(circuit.parts.map((p) => p.id).sort()).toEqual(
      [Z.SEVEN_SEG, Z.RGB, Z.BUZZER, Z.BTN_A, Z.BTN_B, Z.DHT, Z.SERVO, Z.ULTRASONIC, Z.POT, Z.MOTOR, Z.LED_RED, Z.LED_GREEN, Z.LCD].sort(),
    );
    const wiring = Object.fromEntries(circuit.parts.map((p) => [p.id, wiringOf(circuit, p.id)]));
    expect(wiring).toEqual({
      [Z.SEVEN_SEG]: { vcc: '5V', gnd: 'GND.1', data: 'D12', latch: 'D11', clock: 'D10' },
      [Z.RGB]: { vcc: '5V', din: 'D9', gnd: 'GND.1' },
      [Z.BUZZER]: { sig: 'D8', gnd: 'GND.1' },
      [Z.BTN_A]: { vcc: '5V', sig: 'D6', gnd: 'GND.1' },
      [Z.BTN_B]: { vcc: '5V', sig: 'D7', gnd: 'GND.1' },
      [Z.DHT]: { vcc: '5V', data: 'D5', gnd: 'GND.2' },
      [Z.SERVO]: { sig: 'D4', vcc: '5V', gnd: 'GND.2' },
      [Z.ULTRASONIC]: { vcc: '5V', trig: 'D3', echo: 'D2', gnd: 'GND.2' },
      [Z.POT]: { vcc: '5V', sig: 'A3', gnd: 'GND.2' },
      [Z.MOTOR]: { sig: 'A0', vcc: '5V', gnd: 'GND.3' },
      [Z.LED_RED]: { sig: 'A1', gnd: 'GND.3' },
      [Z.LED_GREEN]: { sig: 'A2', gnd: 'GND.3' },
      [Z.LCD]: { gnd: 'GND.3', vcc: '5V', sda: 'A4', scl: 'A5' },
    });
  });

  it('zero1Preset sets the parts up the way the board is built', () => {
    const circuit = zero1Preset();
    const props = Object.fromEntries(circuit.parts.map((p) => [p.id, { type: p.type, ...p.props }]));
    expect(props[Z.SEVEN_SEG]).toEqual({ type: 'seven-seg', common: 'cathode', order: 'Q0=a' });
    expect(props[Z.RGB]).toMatchObject({ type: 'neopixel', shape: 'single' });
    expect(props[Z.BUZZER]).toEqual({ type: 'buzzer', kind: 'active' });
    expect(props[Z.BTN_A]).toEqual({ type: 'button', wiring: 'pulldown', color: 'red' });
    expect(props[Z.BTN_B]).toEqual({ type: 'button', wiring: 'pulldown', color: 'blue' });
    expect(props[Z.DHT]).toEqual({ type: 'dht', model: 'DHT22' });
    expect(props[Z.LCD]).toEqual({ type: 'lcd-i2c', address: '0x27' });
    expect(props[Z.LED_RED]).toEqual({ type: 'led', color: 'red' });
    expect(props[Z.LED_GREEN]).toEqual({ type: 'led', color: 'green' });
    expect(props[Z.POT]).toEqual({ type: 'potentiometer' });
    expect(circuit.parts.map((p) => p.label)).toContain('Button 1');
    expect(circuit.parts.map((p) => p.label)).toContain('Button 2');
  });

  it('zero1Preset can put the light sensor on A3 instead of the potentiometer', () => {
    const circuit = zero1Preset({ a3: 'ldr' });
    expect(circuit.parts.find((p) => p.id === Z.POT)).toBeUndefined();
    const ldr = circuit.parts.find((p) => p.id === Z.LDR);
    expect(ldr).toMatchObject({ type: 'ldr', props: { direction: 'brighter-higher' } });
    expect(wiringOf(circuit, Z.LDR)).toEqual({ vcc: '5V', sig: 'A3', gnd: 'GND.2' });
    expect(checkCircuit(circuit)).toEqual([]);
  });

  it('builds both ZERO1 presets with every part working and no issue', () => {
    for (const circuit of [zero1Preset(), zero1Preset({ a3: 'ldr' })]) {
      expect(checkCircuit(circuit)).toEqual([]);
      const built = buildCircuit(circuit, new VirtualClock());
      expect(built.issues).toEqual([]);
      expect([...built.parts.values()].every((p) => p.working)).toBe(true);
      expect(built.board.getPeripheral(BUILTIN_LED_ID)).toBeDefined();
      for (const part of circuit.parts) expect(built.board.getPeripheral(part.id), part.id).toBeDefined();
    }
  });

  it('lays the ZERO1 parts out in rows above the board, nothing overlapping, nothing on the board', () => {
    for (const circuit of [zero1Preset(), zero1Preset({ a3: 'ldr' })]) {
      expect(overlappingPairs(circuit)).toEqual([]);
      const bottoms = circuit.parts.map((p) => {
        const box = boxOf(p);
        return box.y + box.h;
      });
      // The row nearest the board ends exactly one clearance above it.
      expect(Math.max(...bottoms)).toBe(-BOARD_CLEARANCE);
      // Three rows, each standing on one line.
      expect(new Set(bottoms).size).toBe(3);
      // Roughly centred over the board, never far outside it.
      const lefts = circuit.parts.map((p) => p.x);
      const rights = circuit.parts.map((p) => p.x + boxOf(p).w);
      expect(Math.min(...lefts)).toBeGreaterThan(-UNO_SIZE.w / 4);
      expect(Math.max(...rights)).toBeLessThan(UNO_SIZE.w + UNO_SIZE.w / 4);
    }
  });
});

describe('circuitBuilder', () => {
  it('wires the supply pins by itself and names parts as the palette would', () => {
    const circuit = circuitBuilder().add('led', { wires: { sig: 'D13' } }).add('servo', { wires: { sig: 'D9' } }).build();
    expect(circuit.parts.map((p) => [p.id, p.label, p.type])).toEqual([
      ['led-1', 'LED 1', 'led'],
      ['servo-1', 'Servo 1', 'servo'],
    ]);
    expect(wiringOf(circuit, 'led-1')).toEqual({ sig: 'D13', gnd: 'GND.1' });
    expect(wiringOf(circuit, 'servo-1')).toEqual({ sig: 'D9', vcc: '5V', gnd: 'GND.1' });
    expect(circuit.parts[0].props).toEqual({ color: 'red' });
    expect(checkCircuit(circuit)).toEqual([]);
  });

  it('lets a wire be put on a chosen hole, including a supply pin', () => {
    const circuit = circuitBuilder().add('led', { id: 'always-on', label: 'Lamp', wires: { sig: '5V', gnd: 'GND.3' } }).build();
    expect(wiringOf(circuit, 'always-on')).toEqual({ sig: '5V', gnd: 'GND.3' });
    expect(circuit.parts[0].label).toBe('Lamp');
    expect(checkCircuit(circuit)).toEqual([]);
  });

  it('places the parts of a row side by side and a new row higher up', () => {
    const circuit = circuitBuilder()
      .add('led', { wires: { sig: 'D2' } })
      .add('led', { wires: { sig: 'D3' } })
      .row()
      .add('buzzer', { wires: { sig: 'D4' } })
      .build();
    const [a, b, c] = circuit.parts.map(boxOf);
    expect(a.y).toBe(b.y);
    expect(b.x - (a.x + a.w)).toBeGreaterThanOrEqual(PART_GAP);
    expect(c.y + c.h).toBeLessThan(a.y);
    expect(a.y + a.h).toBe(-BOARD_CLEARANCE);
    expect(overlappingPairs(circuit)).toEqual([]);
  });

  it('refuses a part type, a terminal or a hole that does not exist', () => {
    expect(() => circuitBuilder().add('laser')).toThrow(/no part type 'laser'/);
    expect(() => circuitBuilder().add('led', { wires: { anode: 'D2' } })).toThrow(/no terminal 'anode'/);
    expect(() => circuitBuilder().add('led', { wires: { sig: 'D99' } })).toThrow(/'D99'/);
    expect(() => circuitBuilder().add('led', { wires: { sig: 'AREF' } })).toThrow(/'AREF'/);
    expect(() => circuitBuilder().add('led', { id: 'x' }).add('led', { id: 'x' })).toThrow(/two parts are called 'x'/);
  });

  it('gives a fresh copy on every build()', () => {
    const builder = circuitBuilder().add('led', { wires: { sig: 'D2' } });
    const first = builder.build();
    const second = builder.build();
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    expect(second.parts[0]).not.toBe(first.parts[0]);
  });
});

// ---------------------------------------------------------------------------
// Every example transpiles and runs
// ---------------------------------------------------------------------------

describe('examples: every sketch transpiles and runs cleanly', () => {
  for (const e of EXAMPLES) {
    it(`${e.id} transpiles without errors`, () => {
      const result = transpile(e.code);
      expect(result.ok ? [] : result.errors.map((d) => `${d.line}:${d.column} ${d.message}`)).toEqual([]);
      expect(result.warnings.map((w) => `${w.line}: ${w.message}`)).toEqual([]);
    });

    it(`${e.id} runs for a while without a runtime error`, async () => {
      await runExample(e.id, { stopAfterMs: 1500 });
    });
  }
});

// ---------------------------------------------------------------------------
// First steps
// ---------------------------------------------------------------------------

describe('examples: First steps', () => {
  it('blink: the LED and the L light go on and off every half second', async () => {
    const seen: boolean[] = [];
    const run = await runExample('blink', {
      stopAfterMs: 2100,
      before: (r) => {
        for (const t of [250, 750, 1250, 1750]) {
          r.at(t, () => {
            const led = r.state<LedState>(F.LED);
            const builtin = r.board.getPeripheral<LedPeripheral>(BUILTIN_LED_ID)!;
            expect(builtin.state.on, `L light at ${t} ms`).toBe(led.on);
            seen.push(led.on);
          });
        }
      },
    });
    expect(seen).toEqual([true, false, true, false]);
    // A delay() carries the clock past the stop time, so the run may end one write further on.
    expect(writesTo(run, 8).slice(0, 5)).toEqual([1, 0, 1, 0, 1]);
    expect(run.serial).toBe('');
  });

  it('button-led: the LED follows the button and the monitor says so', async () => {
    const seen: string[] = [];
    const run = await runExample('button-led', {
      stopAfterMs: 800,
      before: (r) => {
        r.at(100, () => r.control(F.BUTTON, 'pressed', true));
        r.at(200, () => seen.push(`held: ${r.state<LedState>(F.LED).on}`));
        r.at(300, () => r.control(F.BUTTON, 'pressed', false));
        r.at(400, () => seen.push(`released: ${r.state<LedState>(F.LED).on}`));
      },
    });
    expect(seen).toEqual(['held: true', 'released: false']);
    expect(run.lines).toEqual(['Pressed', 'Released']);
    expect(run.state<LedState>(F.LED).on).toBe(false);
  });

  it('dimmer: the knob sets the brightness of the LED', async () => {
    const run = await runExample('dimmer', {
      stopAfterMs: 700,
      before: (r) => {
        r.at(150, () => expect(r.state<LedState>(F.LED).brightness).toBeCloseTo(127 / 255, 2));
        r.at(250, () => r.control(F.POT, 'position', 1023));
        r.at(650, () => expect(r.state<LedState>(F.LED)).toEqual({ on: true, brightness: 1 }));
      },
    });
    expect(run.lines[0]).toBe('Knob: 512  Brightness: 127');
    expect(run.lines).toContain('Knob: 1023  Brightness: 255');

    const dark = await runExample('dimmer', { stopAfterMs: 300, values: { [F.POT]: { position: 0 } } });
    expect(dark.lines[0]).toBe('Knob: 0  Brightness: 0');
    expect(dark.state<LedState>(F.LED).on).toBe(false);
  });

  it('servo-sweep: the arm turns to 180 and back, one degree at a time', async () => {
    const run = await runExample('servo-sweep', {
      stopAfterMs: 3000,
      before: (r) => {
        r.at(1500, () => {
          const servo = r.state<ServoState>(F.SERVO);
          expect(servo.attached).toBe(true);
          expect(servo.target).toBeGreaterThanOrEqual(95);
          expect(servo.target).toBeLessThanOrEqual(105);
          // The horn keeps up with a sweep this slow.
          expect(Math.abs(servo.angle - servo.target)).toBeLessThan(3);
        });
      },
    });
    const angles = run.events.flatMap((e) => (e.type === 'servo' && e.pin === 9 && e.angle !== null ? [e.angle] : []));
    expect(Math.max(...angles)).toBe(180);
    // attach() centres the arm first; then the sweep starts at 0 and climbs one degree at a time.
    expect(angles.slice(1, 4)).toEqual([0, 1, 2]);
    expect(run.lines.slice(0, 2)).toEqual(['Turning to 180', 'Turning back to 0']);
    expect(run.state<ServoState>(F.SERVO).target).toBeLessThan(180);
  });

  it('distance-serial: prints the distance set on the sensor', async () => {
    const run = await runExample('distance-serial', {
      stopAfterMs: 1200,
      before: (r) => r.at(600, () => r.control(F.ULTRASONIC, 'distance', 120)),
    });
    expect(run.lines[0]).toBe('Distance: 50 cm');
    expect(run.lines).toContain('Distance: 120 cm');
    expect(run.lines.some((l) => l.startsWith('No echo'))).toBe(false);
    const close = await runExample('distance-serial', { stopAfterMs: 300, values: { [F.ULTRASONIC]: { distance: 2 } } });
    expect(close.lines[0]).toBe('Distance: 2 cm');
  });

  it('temperature-lcd: shows the sensor readings on the two rows', async () => {
    const run = await runExample('temperature-lcd', {
      stopAfterMs: 2500,
      before: (r) => r.at(1000, () => expect(lcdRow(r.state<LcdState>(F.LCD), 0)).toMatch(/^Reading\.\.\./)),
    });
    const lcd = run.state<LcdState>(F.LCD);
    expect(lcd.backlight).toBe(true);
    expect(lcdRow(lcd, 0)).toMatch(/^Temp: 24\.0 C +$/);
    expect(lcdRow(lcd, 1)).toMatch(/^Humidity: 55 % +$/);
    expect(run.lines[0]).toBe('24.0 C  55 %');
    expect(run.lines.every((l) => l === run.lines[0])).toBe(true);

    const warm = await runExample('temperature-lcd', { stopAfterMs: 2500, values: { [F.DHT]: { temperature: 31.5, humidity: 70 } } });
    expect(lcdRow(warm.state<LcdState>(F.LCD), 0)).toMatch(/^Temp: 31\.5 C/);
    expect(lcdRow(warm.state<LcdState>(F.LCD), 1)).toMatch(/^Humidity: 70 %/);
  });

  it('traffic-light: red, red and yellow, green, yellow, and round again', async () => {
    const lights = (r: Run): string =>
      [F.RED, F.YELLOW, F.GREEN].map((id) => (r.state<LedState>(id).on ? '1' : '0')).join('');
    const seen: string[] = [];
    const run = await runExample('traffic-light', {
      stopAfterMs: 8500,
      before: (r) => {
        for (const t of [1500, 3500, 5500, 7500, 8200]) r.at(t, () => seen.push(lights(r)));
      },
    });
    expect(seen).toEqual(['100', '110', '001', '010', '100']);
    expect(run.lines.slice(0, 5)).toEqual([
      'Red: stop',
      'Red and yellow: get ready',
      'Green: go',
      'Yellow: slow down',
      'Red: stop',
    ]);
  });

  it('neopixel-rainbow: the eight pixels show different colours that keep moving', async () => {
    let early: number[] = [];
    const run = await runExample('neopixel-rainbow', {
      stopAfterMs: 500,
      before: (r) => r.at(100, () => (early = [...r.state<RgbState>(F.RING).pixels!])),
    });
    const shows = run.events.filter((e) => e.type === 'pixels' && e.pin === 6);
    expect(shows.length).toBeGreaterThanOrEqual(20);
    const pixels = run.state<RgbState>(F.RING).pixels!;
    expect(pixels).toHaveLength(8);
    expect(pixels.every((c) => c !== 0)).toBe(true);
    expect(new Set(pixels).size).toBeGreaterThanOrEqual(6);
    // A soft light: setBrightness(60) caps every channel.
    for (const c of pixels) {
      for (const channel of [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff]) expect(channel).toBeLessThanOrEqual(61);
    }
    expect(pixels).not.toEqual(early);
  });
});

// ---------------------------------------------------------------------------
// ZERO1 lessons
// ---------------------------------------------------------------------------

describe('examples: ZERO1 outputs', () => {
  it('01_blink_red toggles the red LED once a second and prints ON / OFF', async () => {
    const seen: boolean[] = [];
    const run = await runExample('01_blink_red', {
      stopAfterMs: 2100,
      before: (r) => {
        for (const t of [250, 750, 1250]) r.at(t, () => seen.push(r.state<LedState>(Z.LED_RED).on));
      },
    });
    expect(seen).toEqual([true, false, true]);
    expect(writesTo(run, 15).slice(0, 5)).toEqual([1, 0, 1, 0, 1]);
    expect(run.lines.slice(0, 4)).toEqual(['ON', 'OFF', 'ON', 'OFF']);
  });

  it('02_traffic_lights alternates the red and green LEDs with the L light', async () => {
    const seen: string[] = [];
    const run = await runExample('02_traffic_lights', {
      stopAfterMs: 5300,
      before: (r) => {
        const look = () => {
          const l = r.board.getPeripheral<LedPeripheral>(BUILTIN_LED_ID)!.state.on;
          seen.push(`red=${r.state<LedState>(Z.LED_RED).on} green=${r.state<LedState>(Z.LED_GREEN).on} L=${l}`);
        };
        r.at(1000, look);
        r.at(3000, look);
      },
    });
    expect(seen).toEqual(['red=true green=false L=true', 'red=false green=true L=false']);
    expect(run.lines.slice(0, 2)).toEqual(['RED', 'GREEN']);
    // GET READY: after the green phase (4000 ms) the green LED blinks three times.
    expect(writesTo(run, 16).slice(0, 8)).toEqual([0, 1, 0, 1, 0, 1, 0, 1]);
  });

  it('03_buzzer_melody plays the notes of Frere Jacques on the buzzer', async () => {
    const run = await runExample('03_buzzer_melody', {
      stopAfterMs: 2000,
      before: (r) => {
        r.at(100, () => expect(r.state<BuzzerState>(Z.BUZZER).freq).toBe(262));
        r.at(550, () => expect(r.state<BuzzerState>(Z.BUZZER).freq).toBe(294));
        r.at(420, () => expect(r.state<BuzzerState>(Z.BUZZER).freq).toBeNull());
      },
    });
    const tones = run.events.flatMap((e) => (e.type === 'tone' && e.pin === 8 && e.freq !== null ? [e.freq] : []));
    expect(tones.slice(0, 4)).toEqual([262, 294, 330, 262]);
    expect(run.lines[0]).toBe('Playing Frere Jacques');
  });

  it('04_rgb_rainbow keeps changing the colour of the RGB LED', async () => {
    const colours = new Set<string>();
    const run = await runExample('04_rgb_rainbow', {
      stopAfterMs: 500,
      before: (r) => {
        for (const t of [50, 150, 250, 350, 450]) {
          r.at(t, () => {
            const { r: red, g, b } = r.state<RgbState>(Z.RGB);
            colours.add(`${red},${g},${b}`);
          });
        }
      },
    });
    expect(run.events.filter((e) => e.type === 'pixels' && e.pin === 9).length).toBeGreaterThanOrEqual(10);
    expect(colours.size).toBe(5);
    const { r: red, g, b, pixels } = run.state<RgbState>(Z.RGB);
    expect(red + g + b).toBeGreaterThan(0);
    expect(pixels).toHaveLength(1);
  });

  it('05_seven_segment_counter counts 0, 1, 2, ... on the display', async () => {
    const seen: number[] = [];
    const run = await runExample('05_seven_segment_counter', {
      stopAfterMs: 3500,
      before: (r) => {
        for (const t of [500, 1500, 2500]) r.at(t, () => seen.push(r.state<SevenSegState>(Z.SEVEN_SEG).latched));
      },
    });
    expect(seen).toEqual([DIGITS[0], DIGITS[1], DIGITS[2]]);
    const display = run.state<SevenSegState>(Z.SEVEN_SEG);
    expect(display.latched).toBe(DIGITS[3]);
    // Digit 3 lights a, b, c, d and g.
    expect(display.segments).toEqual([true, true, true, true, false, false, true, false]);
    expect(run.lines.slice(0, 4)).toEqual(['0', '1', '2', '3']);
  });

  it('06_servo_sweep moves the servo to 180 and back', async () => {
    const run = await runExample('06_servo_sweep', {
      stopAfterMs: 3000,
      before: (r) => {
        r.at(1500, () => {
          const servo = r.state<ServoState>(Z.SERVO);
          expect(servo.attached).toBe(true);
          expect(Math.abs(servo.angle - servo.target)).toBeLessThan(3);
        });
      },
    });
    const angles = run.events.flatMap((e) => (e.type === 'servo' && e.pin === 4 && e.angle !== null ? [e.angle] : []));
    expect(Math.max(...angles)).toBe(180);
    expect(run.lines.slice(0, 2)).toEqual(['Sweeping 0 -> 180', 'Sweeping 180 -> 0']);
  });

  it('07_dc_motor runs the motor 2 s on, 2 s off while the L light blinks', async () => {
    const seen: string[] = [];
    const run = await runExample('07_dc_motor', {
      stopAfterMs: 4500,
      before: (r) => {
        const look = () => {
          const motor = r.state<MotorState>(Z.MOTOR);
          seen.push(`${motor.running ? 'on' : 'off'} ${motor.angle > 0 ? 'turned' : 'still'}`);
        };
        r.at(1000, look);
        r.at(3000, look);
      },
    });
    expect(seen).toEqual(['on turned', 'off turned']);
    expect(run.lines.slice(0, 3)).toEqual(['Motor ON', 'Motor OFF', 'Motor ON']);
    expect(writesTo(run, 14)).toEqual([1, 0, 1]);
    // The heartbeat on the L light toggles every 250 ms: about 18 writes in 4.5 s.
    expect(writesTo(run, 13).length).toBeGreaterThanOrEqual(16);
  });
});

describe('examples: ZERO1 inputs', () => {
  it('10_button_led lights the LEDs while the buttons are held', async () => {
    const seen: string[] = [];
    const look = (r: Run) => seen.push(`red=${r.state<LedState>(Z.LED_RED).on} green=${r.state<LedState>(Z.LED_GREEN).on}`);
    await runExample('10_button_led', {
      stopAfterMs: 700,
      before: (r) => {
        r.at(50, () => look(r));
        r.at(100, () => r.control(Z.BTN_A, 'pressed', true));
        r.at(200, () => look(r));
        r.at(300, () => {
          r.control(Z.BTN_A, 'pressed', false);
          r.control(Z.BTN_B, 'pressed', true);
        });
        r.at(400, () => look(r));
        r.at(500, () => r.control(Z.BTN_B, 'pressed', false));
        r.at(600, () => look(r));
      },
    });
    expect(seen).toEqual(['red=false green=false', 'red=true green=false', 'red=false green=true', 'red=false green=false']);
  });

  it('11_button_toggle switches the red LED on each press, not while it is held', async () => {
    const seen: boolean[] = [];
    const run = await runExample('11_button_toggle', {
      stopAfterMs: 1400,
      before: (r) => {
        r.at(100, () => r.control(Z.BTN_A, 'pressed', true));
        r.at(300, () => r.control(Z.BTN_A, 'pressed', false));
        r.at(500, () => seen.push(r.state<LedState>(Z.LED_RED).on));
        r.at(600, () => r.control(Z.BTN_A, 'pressed', true));
        // Held for a long time: still one press.
        r.at(1000, () => seen.push(r.state<LedState>(Z.LED_RED).on));
        r.at(1100, () => r.control(Z.BTN_A, 'pressed', false));
        r.at(1300, () => seen.push(r.state<LedState>(Z.LED_RED).on));
      },
    });
    expect(seen).toEqual([true, false, false]);
    expect(run.lines).toEqual(['Press Button 1 to toggle the red LED', 'Press #1 -> LED ON', 'Press #2 -> LED OFF']);
  });

  it('12_potentiometer_serial prints the value, the voltage and the percentage', async () => {
    const run = await runExample('12_potentiometer_serial', { stopAfterMs: 500 });
    expect(run.lines[0]).toBe('Value: 512  Voltage: 2.50 V  Percent: 50 %');
    const full = await runExample('12_potentiometer_serial', { stopAfterMs: 500, values: { [Z.POT]: { position: 1023 } } });
    expect(full.lines[0]).toBe('Value: 1023  Voltage: 5.00 V  Percent: 100 %');
  });

  it('13_ldr_night_light turns the red LED on in the dark', async () => {
    const bright = await runExample('13_ldr_night_light', { stopAfterMs: 500 });
    expect(bright.example.circuit.parts.some((p) => p.id === Z.LDR)).toBe(true);
    expect(bright.lines[0]).toBe('Light: 580  -> bright, light OFF');
    expect(bright.state<LedState>(Z.LED_RED).on).toBe(false);

    const dark = await runExample('13_ldr_night_light', {
      stopAfterMs: 900,
      values: { [Z.LDR]: { light: 20 } },
      before: (r) => r.at(450, () => r.control(Z.LDR, 'light', 90)),
    });
    expect(dark.lines[0]).toBe('Light: 220  -> dark, light ON');
    expect(dark.lines).toContain('Light: 850  -> bright, light OFF');
    expect(dark.state<LedState>(Z.LED_RED).on).toBe(false);
  });

  it('14_dht22_serial prints the temperature and the humidity every 2 s', async () => {
    const run = await runExample('14_dht22_serial', { stopAfterMs: 4500 });
    expect(run.lines.slice(0, 3)).toEqual(['DHT22 test', 'Temperature: 24.0 C   Humidity: 55.0 %', 'Temperature: 24.0 C   Humidity: 55.0 %']);
    expect(run.lines.slice(1).every((l) => l === run.lines[1])).toBe(true);
    const hot = await runExample('14_dht22_serial', { stopAfterMs: 2500, values: { [Z.DHT]: { temperature: 30.5, humidity: 80 } } });
    expect(hot.lines[1]).toBe('Temperature: 30.5 C   Humidity: 80.0 %');
  });

  it('15_ultrasonic_distance measures the distance set on the sensor', async () => {
    const run = await runExample('15_ultrasonic_distance', {
      stopAfterMs: 1200,
      before: (r) => r.at(600, () => r.control(Z.ULTRASONIC, 'distance', 120)),
    });
    expect(run.lines[0]).toBe('Distance: 49.7 cm');
    expect(run.lines).toContain('Distance: 119.4 cm');
  });

  it('16_serial_echo reacts to what is typed in the Serial Monitor', async () => {
    const run = await runExample('16_serial_echo', {
      stopAfterMs: 600,
      before: (r) => {
        r.board.serial.inject('on\n');
        r.at(200, () => r.board.serial.inject('hello\n'));
        r.at(400, () => r.board.serial.inject('OFF\n'));
        r.at(300, () => expect(r.state<LedState>(Z.LED_RED).on).toBe(true));
      },
    });
    expect(run.lines).toEqual([
      "Type 'on' or 'off' and press Send",
      'You typed: on',
      'Red LED is ON',
      'You typed: hello',
      "Unknown command. Try 'on' or 'off'.",
      'You typed: off',
      'Red LED is OFF',
    ]);
    expect(run.state<LedState>(Z.LED_RED).on).toBe(false);
  });
});

describe('examples: ZERO1 display', () => {
  it('20_lcd_hello writes both rows and counts the seconds', async () => {
    const run = await runExample('20_lcd_hello', {
      stopAfterMs: 2500,
      before: (r) => r.at(1500, () => expect(lcdRow(r.state<LcdState>(Z.LCD), 1)).toMatch(/^Time: 1 s/)),
    });
    const lcd = run.state<LcdState>(Z.LCD);
    expect(lcd.backlight).toBe(true);
    expect(lcdRow(lcd, 0)).toMatch(/^Hello, ZERO1! +$/);
    expect(lcdRow(lcd, 1)).toMatch(/^Time: 2 s +$/);
  });

  it('21_lcd_custom_char shows the temperature with a degree sign and a beating heart', async () => {
    const hearts: string[] = [];
    const run = await runExample('21_lcd_custom_char', {
      stopAfterMs: 2500,
      before: (r) => {
        r.at(250, () => hearts.push(lcdRow(r.state<LcdState>(Z.LCD), 1).charAt(2)));
        r.at(750, () => hearts.push(lcdRow(r.state<LcdState>(Z.LCD), 1).charAt(2)));
      },
    });
    const lcd = run.state<LcdState>(Z.LCD);
    expect(lcdRow(lcd, 0)).toMatch(/^Temp: 24\.0<223>C/);
    expect(lcdRow(lcd, 1)).toMatch(/^I <[01]> ZERO1/);
    // The heart is custom character 0 (small) then 1 (big).
    expect(lcdRow(lcd, 1).slice(0, 7)).toMatch(/^I <[01]> /);
    expect(hearts).toEqual(['<', '<']);
    expect(lcd.customChars[0].some((row) => row !== 0)).toBe(true);
    expect(lcd.customChars[1]).toEqual([0b00000, 0b01010, 0b11111, 0b11111, 0b01110, 0b00100, 0b00000, 0b00000]);
  });
});

describe('examples: ZERO1 projects', () => {
  it('30_parking_sensor picks the colour and the beeps from the distance', async () => {
    // Beeps every 380 ms (checked every 50 ms): at 400, 800 and 1200 ms.
    const mid = await runExample('30_parking_sensor', { stopAfterMs: 1500 });
    expect(mid.lines[0]).toBe('Distance: 49.7 cm -> beep every 380 ms');
    const orange = mid.state<RgbState>(Z.RGB);
    expect(orange.r).toBeGreaterThan(0);
    expect(orange.g).toBeGreaterThan(0);
    expect(orange.b).toBe(0);
    expect(mid.events.filter((e) => e.type === 'tone' && e.pin === 8 && e.freq === 2000).length).toBeGreaterThanOrEqual(3);

    const far = await runExample('30_parking_sensor', { stopAfterMs: 1200, values: { [Z.ULTRASONIC]: { distance: 200 } } });
    expect(far.lines[0]).toMatch(/-> clear$/);
    expect(far.state<RgbState>(Z.RGB).g).toBeGreaterThan(far.state<RgbState>(Z.RGB).r);
    expect(far.state<BuzzerState>(Z.BUZZER).freq).toBeNull();

    const near = await runExample('30_parking_sensor', { stopAfterMs: 1200, values: { [Z.ULTRASONIC]: { distance: 10 } } });
    expect(near.lines[0]).toMatch(/-> STOP$/);
    expect(near.state<RgbState>(Z.RGB).r).toBeGreaterThan(near.state<RgbState>(Z.RGB).g);
    expect(near.state<BuzzerState>(Z.BUZZER).freq).toBe(2000);
  });

  it('31_greenhouse drives the fan and the alarm from the temperature', async () => {
    const ok = await runExample('31_greenhouse', { stopAfterMs: 2500 });
    expect(lcdRow(ok.state<LcdState>(Z.LCD), 0)).toMatch(/^T:24\.0C H:55%/);
    expect(lcdRow(ok.state<LcdState>(Z.LCD), 1)).toMatch(/^OK: fan OFF/);
    expect(ok.state<MotorState>(Z.MOTOR).running).toBe(false);
    expect(ok.lines[0]).toBe('T=24.0C  H=55%  fan=OFF');

    const warm = await runExample('31_greenhouse', { stopAfterMs: 2500, values: { [Z.DHT]: { temperature: 31 } } });
    expect(lcdRow(warm.state<LcdState>(Z.LCD), 1)).toMatch(/^Warm: fan ON/);
    expect(warm.state<MotorState>(Z.MOTOR).running).toBe(true);
    expect(warm.state<LedState>(Z.LED_RED).on).toBe(false);

    const hot = await runExample('31_greenhouse', { stopAfterMs: 3000, values: { [Z.DHT]: { temperature: 38, humidity: 70 } } });
    expect(lcdRow(hot.state<LcdState>(Z.LCD), 0)).toMatch(/^T:38\.0C H:70%/);
    expect(lcdRow(hot.state<LcdState>(Z.LCD), 1)).toMatch(/^TOO HOT! Fan ON/);
    expect(hot.lines[0]).toBe('T=38.0C  H=70%  fan=ON  ALARM');
    expect(writesTo(hot, 15).length).toBeGreaterThanOrEqual(4);
  });

  it('32_reaction_game counts down, waits, and times the press of Button 2', async () => {
    const latched = new Set<number>();
    const run = await runExample('32_reaction_game', {
      stopAfterMs: 12000,
      before: (r) => {
        r.board.on(() => latched.add(r.state<SevenSegState>(Z.SEVEN_SEG).latched));
        r.at(100, () => r.control(Z.BTN_A, 'pressed', true));
        r.at(200, () => r.control(Z.BTN_A, 'pressed', false));
        // GO is the green LED lighting: press Button 2 a moment later. (The GO
        // beep, tone() with a duration, takes 150 ms of that moment in the simulator.)
        let reacted = false;
        r.board.on((e) => {
          if (reacted || e.type !== 'digitalWrite' || e.pin !== 16 || e.level !== 1) return;
          reacted = true;
          const now = r.clock.now();
          r.at(now + 400, () => r.control(Z.BTN_B, 'pressed', true));
          r.at(now + 500, () => r.control(Z.BTN_B, 'pressed', false));
        });
      },
    });
    expect(run.lines[2]).toBe('Press Button 1 to start...');
    const timed = run.lines.map((l) => /^Your reaction time: (\d+) ms$/.exec(l)).find((m) => m !== null);
    expect(timed).toBeDefined();
    const reaction = Number(timed![1]);
    expect(reaction).toBeGreaterThanOrEqual(200);
    expect(reaction).toBeLessThanOrEqual(400);
    expect(run.lines).toContain('New record!');
    expect(run.lines).toContain(`Best time: ${reaction} ms`);
    expect(run.lines).not.toContain('Too early! You lose this round.');
    // 3, 2, 1, blank, 8 (GO), then the score in tenths of a second.
    for (const digit of [3, 2, 1, 8, Math.floor(reaction / 100)]) expect(latched.has(DIGITS[digit]), `digit ${digit}`).toBe(true);
    expect(latched.has(0)).toBe(true);
    expect(run.state<LedState>(Z.LED_GREEN).on).toBe(false);
    // The game is back at step 1, waiting for Button 1 with a blank display.
    expect(run.lines[run.lines.length - 1]).toBe('Press Button 1 to start...');
    expect(run.state<SevenSegState>(Z.SEVEN_SEG).latched).toBe(0);
  });

  it('33_dimmer maps the knob to the servo, the LED and the display', async () => {
    const run = await runExample('33_dimmer', {
      stopAfterMs: 1200,
      before: (r) => r.at(600, () => r.control(Z.POT, 'position', 1023)),
    });
    expect(run.lines).toEqual([
      'Pot: 512  Servo: 90 deg  Brightness: 127  Level: 4',
      'Pot: 1023  Servo: 180 deg  Brightness: 255  Level: 9',
    ]);
    expect(run.state<ServoState>(Z.SERVO).target).toBe(180);
    expect(run.state<SevenSegState>(Z.SEVEN_SEG).latched).toBe(DIGITS[9]);
    const { r, g, b } = run.state<RgbState>(Z.RGB);
    expect(r).toBe(255);
    expect(g).toBe(180);
    expect(b).toBe(0);
  });

  it('34_i2c_scanner finds the LCD at its address', async () => {
    const run = await runExample('34_i2c_scanner', { stopAfterMs: 3000 });
    expect(run.lines).toEqual(['I2C scanner', 'Scanning...', 'I2C device found at address 0x27', 'Done: 1 device(s)']);
    const moved = await runExample('34_i2c_scanner', { stopAfterMs: 3000, circuit: zero1With(Z.LCD, { address: '0x3F' }) });
    expect(moved.lines).toContain('I2C device found at address 0x3F');
    expect(moved.lines).not.toContain('I2C device found at address 0x27');
  });
});

describe('examples: Christmas', () => {
  it('musical-tree plays the whole chorus while the lights swap places', async () => {
    // Virtual time counts a tone's length and the delay after it one by one, so
    // this looks at the order of what happens, not at the moment it happens.
    const run = await runExample('musical-tree', { stopAfterMs: 45000 });
    const lit = new Map<number, 0 | 1>();
    const notes: number[] = [];
    const lights: string[] = [];
    let after = '';
    for (const e of run.events) {
      if (e.type === 'digitalWrite' && e.pin >= 8 && e.pin <= 12) lit.set(e.pin, e.level);
      const now = [8, 9, 10, 11, 12].map((pin) => lit.get(pin) ?? 0).join('');
      if (e.type === 'tone' && e.pin === 4 && e.freq !== null) {
        notes.push(e.freq);
        lights.push(now);
      } else if (notes.length === 51 && now === '11111') after = now;
    }
    const [C, D, E, F, G] = [262, 294, 330, 349, 392];
    expect(notes.slice(0, 11)).toEqual([E, E, E, E, E, E, E, G, C, D, E]);
    expect(notes.slice(46, 51)).toEqual([G, G, F, D, C]);
    lights.slice(0, 51).forEach((l, i) => expect(l).toBe(i % 2 === 0 ? '10101' : '01010'));
    // All five shine after the last note.
    expect(after).toBe('11111');
  });
});
