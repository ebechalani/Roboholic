/**
 * Behaviour tests for the "lights" part family (docs/ARDUINO_LAB.md §5):
 * LED, RGB LED, NeoPixel, buzzer, relay and the 7-segment display.
 *
 * Small circuits are built with `buildCircuit()` on a virtual clock, their
 * pins are driven (directly on the board, or by a real sketch through
 * `transpile()` and the `Executor`), and the tests assert on what the part
 * shows (`runtime.state()`) and on what `checkCircuit()` says about the
 * wiring.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_LED_ID, buildCircuit, checkCircuit } from '@/lib/arduino-lab/circuit/build';
import { PART_MODULES, defaultProps, partModule } from '@/lib/arduino-lab/circuit/catalog';
import { TERMINAL_PITCH, TERMINAL_STUB } from '@/lib/arduino-lab/circuit/layout';
import {
  LIGHT_PARTS,
  NEOPIXEL_MAX_PIXELS,
  buzzerPart,
  ledPart,
  neoPixelCount,
  neoPixelPart,
  neoPixelShapeOf,
  relayPart,
  rgbLedCommonOf,
  rgbLedPart,
  sevenSegPart,
  type NeoPixelState,
  type RelayState,
  type RgbLedState,
  type SevenSegPartState,
} from '@/lib/arduino-lab/circuit/parts/lights';
import { RelayPeripheral } from '@/lib/arduino-lab/circuit/parts/lights/relay';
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
import { BuzzerPeripheral } from '@/lib/arduino-lab/engine/peripherals/buzzer';
import { LedPeripheral, PULLUP_GLOW } from '@/lib/arduino-lab/engine/peripherals/led';
import { RgbPeripheral } from '@/lib/arduino-lab/engine/peripherals/rgb';
import { RgbLedPeripheral } from '@/lib/arduino-lab/engine/peripherals/rgbled';
import { SevenSegPeripheral } from '@/lib/arduino-lab/engine/peripherals/sevenseg';
import { Board } from '@/lib/arduino-lab/engine/runtime/board';
import { VirtualClock } from '@/lib/arduino-lab/engine/runtime/clock';
import { Executor } from '@/lib/arduino-lab/engine/runtime/executor';
import { transpile } from '@/lib/arduino-lab/engine/transpiler';
import type { BuzzerState, ConsoleMessage, ExecutorStatus, LedState, RgbState } from '@/lib/arduino-lab/engine/types';
import { A, PERIPHERAL_IDS } from '@/lib/arduino-lab/engine/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Auto-label of each part type, as the palette would give it. */
const LABELS: Record<string, string> = {
  led: 'LED 1',
  'rgb-led': 'RGB LED 1',
  neopixel: 'NeoPixel 1',
  buzzer: 'Buzzer 1',
  relay: 'Relay 1',
  'seven-seg': 'Display 1',
};

/** A correct wiring of each part type with its default settings: terminal id -> header hole. */
const WIRING: Record<string, Record<string, string>> = {
  led: { sig: 'D8', gnd: 'GND.1' },
  'rgb-led': { r: 'D9', g: 'D10', b: 'D11', gnd: 'GND.1' },
  neopixel: { vcc: '5V', din: 'D6', gnd: 'GND.1' },
  buzzer: { sig: 'D8', gnd: 'GND.1' },
  relay: { vcc: '5V', gnd: 'GND.1', in: 'D7' },
  'seven-seg': { vcc: '5V', gnd: 'GND.1', data: 'D12', latch: 'D11', clock: 'D10' },
};

/** A common-anode RGB LED has a '+' leg where the common-cathode one has '−'. */
const RGB_ANODE_WIRING = { r: 'D9', g: 'D10', b: 'D11', vcc: '5V' };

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

/** One correctly wired part of a type (id 'p1'). */
function wired(type: string, props: PartProps = {}, wires: Record<string, string> = WIRING[type]): Circuit {
  return circuitOf([makePart(type, props), wires]);
}

/** Build a circuit for a run and hand back its board and the runtimes of its parts. */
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
    /** Live state of a part (the first part of the circuit by default). */
    state<S>(id: string = circuit.parts[0].id): S {
      return runtimeOf(id).state() as S;
    },
  };
}

interface SketchRun {
  console: ConsoleMessage[];
  status: ExecutorStatus;
}

/** Transpile a sketch and run setup() and `loops` passes of loop() on an already built board. */
async function runSketch(board: Board, source: string, loops = 1): Promise<SketchRun> {
  const result = transpile(source);
  if (!result.ok) {
    throw new Error(`transpile failed: ${result.errors.map((e) => `${e.line}:${e.column} ${e.message}`).join('; ')}`);
  }
  const messages: ConsoleMessage[] = [];
  const executor = new Executor({ board, maxLoops: loops, onConsole: (m) => messages.push(m), lineMap: result.lineMap });
  await executor.run(result.js);
  return { console: messages, status: executor.status };
}

const errorsOf = (issues: readonly CircuitIssue[]): CircuitIssue[] => issues.filter((i) => i.severity === 'error');
const warningsOf = (issues: readonly CircuitIssue[]): CircuitIssue[] => issues.filter((i) => i.severity === 'warning');

/** The values a 'select' setting offers. */
function optionsOf(props: readonly PropDef[], key: string): string[] {
  const prop = props.find((p) => p.key === key);
  if (!prop || prop.kind !== 'select') throw new Error(`no select setting '${key}'`);
  return prop.options.map((o) => o.value);
}

/** Pack a colour the way the NeoPixel state holds it. */
const rgb = (r: number, g: number, b: number): number => (r << 16) | (g << 8) | b;

/** Segments a..g and the dot as a string of the lit ones: 'abdeg'. */
function litSegments(state: SevenSegPartState): string {
  return ['a', 'b', 'c', 'd', 'e', 'f', 'g', '.'].filter((_, i) => state.segments[i]).join('');
}

// ---------------------------------------------------------------------------
// The family as the catalogue sees it
// ---------------------------------------------------------------------------

describe('lights family: catalogue', () => {
  it('lists the six part types in palette order', () => {
    expect(LIGHT_PARTS.map((m) => m.def.type)).toEqual(['led', 'rgb-led', 'neopixel', 'buzzer', 'relay', 'seven-seg']);
    expect(LIGHT_PARTS).toEqual([ledPart, rgbLedPart, neoPixelPart, buzzerPart, relayPart, sevenSegPart]);
  });

  it('is part of the catalogue, in the same order', () => {
    const types = PART_MODULES.map((m) => m.def.type);
    const from = types.indexOf('led');
    expect(from).toBeGreaterThanOrEqual(0);
    expect(types.slice(from, from + LIGHT_PARTS.length)).toEqual(LIGHT_PARTS.map((m) => m.def.type));
    for (const light of LIGHT_PARTS) expect(partModule(light.def.type)).toBe(light);
  });

  it('names every part as the document does', () => {
    const named = LIGHT_PARTS.map((m) => [m.def.type, m.def.name, m.def.labelPrefix, m.def.category]);
    expect(named).toEqual([
      ['led', 'LED', 'LED', 'output'],
      ['rgb-led', 'RGB LED', 'RGB LED', 'output'],
      ['neopixel', 'NeoPixel', 'NeoPixel', 'output'],
      ['buzzer', 'Buzzer', 'Buzzer', 'output'],
      ['relay', 'Relay', 'Relay', 'output'],
      ['seven-seg', '7-segment display', 'Display', 'display'],
    ]);
  });

  it('gives every part the terminals of the document', () => {
    const terminals = (type: string, props: PartProps = {}) => {
      const def = partModule(type)!.def;
      return def.terminals({ ...defaultProps(def), ...props }).map((t) => `${t.id}:${t.label}:${t.need}`);
    };
    expect(terminals('led')).toEqual(['sig:S:digital', 'gnd:−:ground']);
    expect(terminals('rgb-led')).toEqual(['r:R:digital', 'g:G:digital', 'b:B:digital', 'gnd:−:ground']);
    expect(terminals('rgb-led', { common: 'anode' })).toEqual(['r:R:digital', 'g:G:digital', 'b:B:digital', 'vcc:+:power']);
    expect(terminals('neopixel')).toEqual(['vcc:+:power', 'din:DIN:digital', 'gnd:−:ground']);
    expect(terminals('buzzer')).toEqual(['sig:S:digital', 'gnd:−:ground']);
    expect(terminals('relay')).toEqual(['vcc:+:power', 'gnd:−:ground', 'in:IN:digital']);
    expect(terminals('seven-seg')).toEqual([
      'vcc:+:power',
      'gnd:−:ground',
      'data:DS:digital',
      'latch:ST:digital',
      'clock:SH:digital',
    ]);
  });

  it('only lets the LED signal pin go to a power pin, and has no terminal that drives its wire', () => {
    for (const { def } of LIGHT_PARTS) {
      for (const common of ['cathode', 'anode']) {
        for (const t of def.terminals({ ...defaultProps(def), common })) {
          expect(t.drives ?? false, `${def.type}.${t.id} drives`).toBe(false);
          expect(t.optional ?? false, `${def.type}.${t.id} optional`).toBe(false);
          expect(t.allowPower ?? false, `${def.type}.${t.id} allowPower`).toBe(def.type === 'led' && t.id === 'sig');
        }
      }
    }
  });

  it('lays the terminals out in one centred row under the body', () => {
    for (const { def } of LIGHT_PARTS) {
      const { size } = def;
      const terminals = def.terminals(defaultProps(def));
      terminals.forEach((t, i) => {
        expect(t.y).toBe(size.h + TERMINAL_STUB);
        if (i > 0) expect(t.x - terminals[i - 1].x).toBe(TERMINAL_PITCH);
      });
      const first = terminals[0];
      const last = terminals[terminals.length - 1];
      expect(first.x).toBeGreaterThanOrEqual(6);
      expect(first.x + last.x).toBeCloseTo(size.w);
    }
  });

  it('offers the settings of the document, with their defaults', () => {
    const defaults = Object.fromEntries(LIGHT_PARTS.map((m) => [m.def.type, defaultProps(m.def)]));
    expect(defaults).toEqual({
      led: { color: 'red' },
      'rgb-led': { common: 'cathode' },
      neopixel: { shape: 'ring', count: 8 },
      buzzer: { kind: 'active' },
      relay: { trigger: 'high' },
      'seven-seg': { common: 'cathode', order: 'Q0=a' },
    });
    expect(optionsOf(ledPart.def.props, 'color')).toEqual(['red', 'green', 'yellow', 'blue', 'white']);
    expect(optionsOf(rgbLedPart.def.props, 'common')).toEqual(['cathode', 'anode']);
    expect(optionsOf(neoPixelPart.def.props, 'shape')).toEqual(['single', 'ring', 'strip']);
    expect(neoPixelPart.def.props.find((p) => p.key === 'count')).toMatchObject({ kind: 'number', min: 1, max: 24 });
    expect(optionsOf(buzzerPart.def.props, 'kind')).toEqual(['active', 'passive']);
    expect(optionsOf(relayPart.def.props, 'trigger')).toEqual(['high', 'low']);
    expect(optionsOf(sevenSegPart.def.props, 'common')).toEqual(['cathode', 'anode']);
    expect(optionsOf(sevenSegPart.def.props, 'order')).toEqual(['Q0=a', 'Q7=a']);
  });

  it('has no controls: the lights only show what the sketch does', () => {
    for (const { def } of LIGHT_PARTS) expect(def.controls, def.type).toEqual([]);
  });

  it('describes every part in a sentence or two a student can read', () => {
    for (const { def } of LIGHT_PARTS) {
      const { description } = def;
      expect(description.length).toBeGreaterThan(20);
      expect(description.length).toBeLessThan(140);
      expect(description).not.toContain('!');
    }
  });

  it('names the library a NeoPixel sketch needs', () => {
    expect(neoPixelPart.def.libraries).toEqual(['Adafruit_NeoPixel.h']);
  });

  it('draws every part switched off while nothing runs', () => {
    expect(ledPart.idle(defaultProps(ledPart.def), {})).toEqual({ on: false, brightness: 0 });
    expect(rgbLedPart.idle(defaultProps(rgbLedPart.def), {})).toEqual({ r: 0, g: 0, b: 0 });
    expect(neoPixelPart.idle(defaultProps(neoPixelPart.def), {})).toEqual({ pixels: [0, 0, 0, 0, 0, 0, 0, 0] });
    expect(neoPixelPart.idle({ shape: 'single', count: 12 }, {})).toEqual({ pixels: [0] });
    expect(neoPixelPart.idle({ shape: 'strip', count: 3 }, {})).toEqual({ pixels: [0, 0, 0] });
    expect(buzzerPart.idle(defaultProps(buzzerPart.def), {})).toEqual({ freq: null, level: 0 });
    expect(relayPart.idle(defaultProps(relayPart.def), {})).toEqual({ on: false });
    expect(sevenSegPart.idle(defaultProps(sevenSegPart.def), {})).toEqual({ segments: new Array(8).fill(false) });
    // Common anode too: an idle display is dark whatever kind it is.
    expect(sevenSegPart.idle({ common: 'anode', order: 'Q7=a' }, {})).toEqual({ segments: new Array(8).fill(false) });
  });
});

// ---------------------------------------------------------------------------
// Wiring rules shared by the whole family
// ---------------------------------------------------------------------------

describe('lights family: wiring', () => {
  it('finds nothing wrong with a correctly wired part of every type', () => {
    for (const type of TYPES) expect(checkCircuit(wired(type)), type).toEqual([]);
    expect(checkCircuit(wired('rgb-led', { common: 'anode' }, RGB_ANODE_WIRING))).toEqual([]);
  });

  it('builds a working runtime for every correctly wired part, under the part id', () => {
    for (const type of TYPES) {
      const { built } = start(wired(type));
      const part = built.parts.get('p1');
      expect(part?.working, type).toBe(true);
      expect(part?.runtime?.peripherals.map((p) => p.id), type).toEqual(['p1']);
      expect(built.board.getPeripheral('p1'), type).toBe(part?.runtime?.peripherals[0]);
    }
  });

  it('reports every missing wire and leaves the part out of the run', () => {
    const cases: Array<[type: string, props: PartProps, wires: Record<string, string>]> = [
      ...TYPES.map((type): [string, PartProps, Record<string, string>] => [type, {}, WIRING[type]]),
      ['rgb-led', { common: 'anode' }, RGB_ANODE_WIRING],
    ];
    for (const [type, props, wires] of cases) {
      const def = partModule(type)!.def;
      const terminals = def.terminals({ ...defaultProps(def), ...props });
      expect(terminals.map((t) => t.id).sort()).toEqual(Object.keys(wires).sort());
      for (const t of terminals) {
        const rest = Object.fromEntries(Object.entries(wires).filter(([id]) => id !== t.id));
        const circuit = wired(type, props, rest);
        const issues = checkCircuit(circuit);
        const where = t.need === 'power' ? 'Wire it to 5V.' : t.need === 'ground' ? 'Wire it to GND.' : 'Wire it to a numbered pin.';
        expect(issues, `${type} without ${t.id}`).toEqual([
          {
            severity: 'error',
            message: `${LABELS[type]}: ${t.label} is not connected. ${where}`,
            partId: 'p1',
            terminal: t.id,
          },
        ]);
        const part = buildCircuit(circuit, new VirtualClock()).parts.get('p1');
        expect(part?.working, `${type} without ${t.id}`).toBe(false);
        expect(part?.runtime, `${type} without ${t.id}`).toBeNull();
      }
    }
  });

  it('reports a signal wire that is on a power pin', () => {
    const signals: Array<[type: string, terminal: string, label: string]> = [
      ['rgb-led', 'r', 'R'],
      ['rgb-led', 'g', 'G'],
      ['rgb-led', 'b', 'B'],
      ['neopixel', 'din', 'DIN'],
      ['buzzer', 'sig', 'S'],
      ['relay', 'in', 'IN'],
      ['seven-seg', 'data', 'DS'],
      ['seven-seg', 'latch', 'ST'],
      ['seven-seg', 'clock', 'SH'],
    ];
    for (const [type, terminal, label] of signals) {
      for (const [hole, words] of [
        ['5V', '5V'],
        ['3V3', '3.3V'],
        ['GND.2', 'GND'],
      ]) {
        const circuit = wired(type, {}, { ...WIRING[type], [terminal]: hole });
        expect(errorsOf(checkCircuit(circuit)), `${type}.${terminal} on ${hole}`).toEqual([
          {
            severity: 'error',
            message: `${LABELS[type]}: ${label} must go to a numbered pin, not ${words}.`,
            partId: 'p1',
            terminal,
            pin: hole,
          },
        ]);
        expect(start(circuit).built.parts.get('p1')?.working).toBe(false);
      }
    }
  });

  it('reports a supply wire that is on the wrong pin', () => {
    for (const type of ['neopixel', 'relay', 'seven-seg']) {
      const onPin = checkCircuit(wired(type, {}, { ...WIRING[type], vcc: 'D4' }));
      expect(onPin).toEqual([
        { severity: 'error', message: `${LABELS[type]}: + must go to 5V, not pin 4.`, partId: 'p1', terminal: 'vcc', pin: 'D4' },
      ]);
      const onGround = checkCircuit(wired(type, {}, { ...WIRING[type], vcc: 'GND.3' }));
      expect(errorsOf(onGround).map((i) => i.message)).toEqual([`${LABELS[type]}: + must go to 5V, not GND.`]);
    }
    for (const type of TYPES) {
      const issues = checkCircuit(wired(type, {}, { ...WIRING[type], gnd: 'A3' }));
      expect(issues, type).toEqual([
        { severity: 'error', message: `${LABELS[type]}: − must go to GND, not pin A3.`, partId: 'p1', terminal: 'gnd', pin: 'A3' },
      ]);
      const onSupply = checkCircuit(wired(type, {}, { ...WIRING[type], gnd: '5V' }));
      expect(errorsOf(onSupply).map((i) => i.message), type).toEqual([`${LABELS[type]}: − must go to GND, not 5V.`]);
    }
  });

  it('warns about a module powered from 3.3V but lets it run', () => {
    for (const type of ['neopixel', 'relay', 'seven-seg']) {
      const circuit = wired(type, {}, { ...WIRING[type], vcc: '3V3' });
      const issues = checkCircuit(circuit);
      expect(errorsOf(issues)).toEqual([]);
      expect(warningsOf(issues).map((i) => i.message)).toEqual([
        `${LABELS[type]}: + is on 3.3V. This part is made for 5V and may not work.`,
      ]);
      expect(start(circuit).built.parts.get('p1')?.working).toBe(true);
    }
  });

  it('accepts any of the three GND holes and the analog pins as digital pins', () => {
    for (const hole of ['GND.1', 'GND.2', 'GND.3']) {
      expect(checkCircuit(wired('led', {}, { sig: 'A2', gnd: hole }))).toEqual([]);
    }
    const { board, state } = start(wired('led', {}, { sig: 'A2', gnd: 'GND.3' }));
    board.digitalWrite(A.A2, 1);
    expect(state<LedState>()).toEqual({ on: true, brightness: 1 });
  });

  it('lets several lights listen to one pin without complaint', () => {
    const circuit = circuitOf(
      [makePart('led', {}, 'led'), { sig: 'D8', gnd: 'GND.1' }],
      [makePart('buzzer', {}, 'buzz'), { sig: 'D8', gnd: 'GND.2' }],
      [makePart('relay', {}, 'relay'), { vcc: '5V', gnd: 'GND.3', in: 'D8' }],
    );
    expect(checkCircuit(circuit)).toEqual([]);
    const { board, state } = start(circuit);
    board.pinMode(8, 'OUTPUT');
    board.digitalWrite(8, 1);
    expect(state<LedState>('led').on).toBe(true);
    expect(state<BuzzerState>('buzz').freq).not.toBeNull();
    expect(state<RelayState>('relay').on).toBe(true);
  });

  it('gives every part of a full circuit a peripheral id of its own', () => {
    const circuit = circuitOf(
      [makePart('led', {}, 'a'), { sig: 'D2', gnd: 'GND.1' }],
      [makePart('led', { color: 'green' }, 'b'), { sig: 'D3', gnd: 'GND.1' }],
      [makePart('rgb-led', {}, 'c'), { r: 'D9', g: 'D10', b: 'D11', gnd: 'GND.1' }],
      [makePart('neopixel', {}, 'd'), { vcc: '5V', din: 'D6', gnd: 'GND.2' }],
      [makePart('neopixel', { shape: 'strip' }, 'e'), { vcc: '5V', din: 'D5', gnd: 'GND.2' }],
      [makePart('buzzer', {}, 'f'), { sig: 'D8', gnd: 'GND.2' }],
      [makePart('buzzer', { kind: 'passive' }, 'g'), { sig: 'D4', gnd: 'GND.2' }],
      [makePart('relay', {}, 'h'), { vcc: '5V', gnd: 'GND.3', in: 'D7' }],
      [makePart('seven-seg', {}, 'i'), { vcc: '5V', gnd: 'GND.3', data: 'D12', latch: 'A0', clock: 'A1' }],
      [makePart('seven-seg', { common: 'anode' }, 'j'), { vcc: '5V', gnd: 'GND.3', data: 'A2', latch: 'A3', clock: 'A4' }],
    );
    const { built } = start(circuit);
    expect(built.issues).toEqual([]);
    const ids = built.board.peripherals.map((p) => p.id);
    expect(ids).toEqual([BUILTIN_LED_ID, 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of built.parts.values()) expect(entry.working, entry.part.id).toBe(true);
  });

  it('hands the view the same live state object on every frame', () => {
    for (const type of TYPES) {
      const { runtimeOf } = start(wired(type));
      const runtime = runtimeOf('p1');
      expect(runtime.state(), type).toBe(runtime.state());
    }
    const supplied = start(wired('led', {}, { sig: '5V', gnd: 'GND.1' })).runtimeOf('p1');
    expect(supplied.state()).toBe(supplied.state());
  });

  it('ignores controls, because the lights have none', () => {
    for (const type of TYPES) {
      const { runtimeOf } = start(wired(type), { p1: { position: 700, pressed: true } });
      const runtime = runtimeOf('p1');
      const before = JSON.stringify(runtime.state());
      runtime.setControl('pressed', true);
      runtime.setControl('position', 1023);
      expect(JSON.stringify(runtime.state()), type).toBe(before);
    }
  });

  it('switches every part off again when the board is reset', () => {
    const circuit = circuitOf(
      [makePart('led', {}, 'led'), { sig: 'D2', gnd: 'GND.1' }],
      [makePart('rgb-led', {}, 'rgb'), { r: 'D9', g: 'D10', b: 'D11', gnd: 'GND.1' }],
      [makePart('neopixel', { count: 2 }, 'neo'), { vcc: '5V', din: 'D6', gnd: 'GND.2' }],
      [makePart('buzzer', {}, 'buzz'), { sig: 'D8', gnd: 'GND.2' }],
      [makePart('relay', {}, 'relay'), { vcc: '5V', gnd: 'GND.3', in: 'D7' }],
      [makePart('seven-seg', {}, 'seg'), { vcc: '5V', gnd: 'GND.3', data: 'D12', latch: 'A0', clock: 'A1' }],
    );
    const { board, state } = start(circuit);
    for (const pin of [2, 9, 10, 11, 8, 7, 12]) {
      board.pinMode(pin, 'OUTPUT');
      board.digitalWrite(pin, 1);
    }
    board.pixelsWrite(6, [0x112233, 0x445566]);
    board.digitalWrite(A.A1, 1);
    board.digitalWrite(A.A0, 1);
    expect(state<LedState>('led').on).toBe(true);
    expect(state<RgbLedState>('rgb')).toEqual({ r: 255, g: 255, b: 255 });
    expect(state<NeoPixelState>('neo').pixels).toEqual([0x112233, 0x445566]);
    expect(state<BuzzerState>('buzz').freq).toBe(2500);
    expect(state<RelayState>('relay').on).toBe(true);
    expect(litSegments(state<SevenSegPartState>('seg'))).toBe('a');

    board.reset();
    expect(state<LedState>('led')).toEqual({ on: false, brightness: 0 });
    expect(state<RgbLedState>('rgb')).toEqual({ r: 0, g: 0, b: 0 });
    expect(state<NeoPixelState>('neo').pixels).toEqual([0, 0]);
    expect(state<BuzzerState>('buzz')).toEqual({ freq: null, level: 0 });
    expect(state<RelayState>('relay')).toEqual({ on: false });
    expect(litSegments(state<SevenSegPartState>('seg'))).toBe('');
  });
});

// ---------------------------------------------------------------------------
// LED
// ---------------------------------------------------------------------------

describe('led', () => {
  it('lights while its pin is HIGH and goes dark when it is LOW', () => {
    const { board, state } = start(wired('led'));
    expect(state<LedState>()).toEqual({ on: false, brightness: 0 });
    board.pinMode(8, 'OUTPUT');
    board.digitalWrite(8, 1);
    expect(state<LedState>()).toEqual({ on: true, brightness: 1 });
    board.digitalWrite(8, 0);
    expect(state<LedState>()).toEqual({ on: false, brightness: 0 });
  });

  it('is dimmed by analogWrite on a ~ pin', () => {
    const { board, state } = start(wired('led', {}, { sig: 'D9', gnd: 'GND.1' }));
    board.analogWrite(9, 64);
    expect(state<LedState>().on).toBe(true);
    expect(state<LedState>().brightness).toBeCloseTo(64 / 255);
    board.analogWrite(9, 255);
    expect(state<LedState>()).toEqual({ on: true, brightness: 1 });
    board.analogWrite(9, 0);
    expect(state<LedState>()).toEqual({ on: false, brightness: 0 });
  });

  it('is only fully on or off with analogWrite on a pin without ~', () => {
    const { board, state } = start(wired('led'));
    board.analogWrite(8, 200);
    expect(state<LedState>()).toEqual({ on: true, brightness: 1 });
    board.analogWrite(8, 100);
    expect(state<LedState>()).toEqual({ on: false, brightness: 0 });
  });

  it('glows faintly on a pin set to INPUT_PULLUP', () => {
    const { board, state } = start(wired('led'));
    board.pinMode(8, 'INPUT_PULLUP');
    expect(state<LedState>()).toEqual({ on: true, brightness: PULLUP_GLOW });
  });

  it('follows only its own pin', () => {
    const circuit = circuitOf(
      [makePart('led', {}, 'red', 'LED 1'), { sig: 'D2', gnd: 'GND.1' }],
      [makePart('led', { color: 'green' }, 'green', 'LED 2'), { sig: 'D3', gnd: 'GND.1' }],
    );
    const { board, state } = start(circuit);
    board.digitalWrite(2, 1);
    expect(state<LedState>('red').on).toBe(true);
    expect(state<LedState>('green').on).toBe(false);
    board.digitalWrite(3, 1);
    board.digitalWrite(2, 0);
    expect(state<LedState>('red').on).toBe(false);
    expect(state<LedState>('green').on).toBe(true);
  });

  it('on pin 13 lights together with the board LED', () => {
    const { board, state } = start(wired('led', {}, { sig: 'D13', gnd: 'GND.1' }));
    board.digitalWrite(13, 1);
    expect(state<LedState>().on).toBe(true);
    expect(board.getPeripheral<LedPeripheral>(BUILTIN_LED_ID)?.state.on).toBe(true);
  });

  it('behaves the same in every colour', () => {
    for (const color of optionsOf(ledPart.def.props, 'color')) {
      const circuit = wired('led', { color });
      expect(checkCircuit(circuit), color).toEqual([]);
      const { board, state } = start(circuit);
      board.digitalWrite(8, 1);
      expect(state<LedState>(), color).toEqual({ on: true, brightness: 1 });
    }
  });

  it('wired to 5V is always on, and needs no engine peripheral', () => {
    const circuit = wired('led', {}, { sig: '5V', gnd: 'GND.1' });
    expect(checkCircuit(circuit)).toEqual([]);
    const { board, built, state } = start(circuit);
    expect(built.parts.get('p1')?.working).toBe(true);
    expect(built.parts.get('p1')?.runtime?.peripherals).toEqual([]);
    expect(board.peripherals.map((p) => p.id)).toEqual([BUILTIN_LED_ID]);
    expect(state<LedState>()).toEqual({ on: true, brightness: 1 });
    // Nothing the sketch does can change it.
    for (let pin = 0; pin < 20; pin++) board.digitalWrite(pin, 0);
    board.reset();
    expect(state<LedState>()).toEqual({ on: true, brightness: 1 });
  });

  it('wired to 3.3V is on, but dimmer', () => {
    const circuit = wired('led', {}, { sig: '3V3', gnd: 'GND.1' });
    expect(checkCircuit(circuit)).toEqual([]);
    expect(start(circuit).state<LedState>()).toEqual({ on: true, brightness: 0.6 });
  });

  it('wired to GND on both legs stays off', () => {
    const circuit = wired('led', {}, { sig: 'GND.2', gnd: 'GND.1' });
    expect(checkCircuit(circuit)).toEqual([]);
    const { built, state } = start(circuit);
    expect(built.parts.get('p1')?.runtime?.peripherals).toEqual([]);
    expect(state<LedState>()).toEqual({ on: false, brightness: 0 });
  });

  it('cannot be wired to VIN', () => {
    const circuit = wired('led', {}, { sig: 'VIN', gnd: 'GND.1' });
    expect(checkCircuit(circuit)).toEqual([
      { severity: 'error', message: 'LED 1: S must go to a numbered pin, not VIN.', partId: 'p1', terminal: 'sig', pin: 'VIN' },
    ]);
    expect(start(circuit).built.parts.get('p1')?.working).toBe(false);
  });

  it('gets the usual warning on the serial pins', () => {
    const issues = checkCircuit(wired('led', {}, { sig: 'D1', gnd: 'GND.1' }));
    expect(errorsOf(issues)).toEqual([]);
    expect(warningsOf(issues)).toHaveLength(1);
    expect(warningsOf(issues)[0].message).toContain('pins 0 and 1');
  });

  it('blinks with the classic Blink sketch', async () => {
    const { board, clock, state } = start(wired('led'));
    const seen: number[] = [];
    board.on((e) => {
      if (e.type === 'digitalWrite' && e.pin === 8) seen.push(state<LedState>().brightness);
    });
    const run = await runSketch(
      board,
      `
      const int LED = 8;
      void setup() { pinMode(LED, OUTPUT); }
      void loop() {
        digitalWrite(LED, HIGH);
        delay(200);
        digitalWrite(LED, LOW);
        delay(200);
      }`,
      3,
    );
    expect(run.console).toEqual([]);
    expect(seen).toEqual([1, 0, 1, 0, 1, 0]);
    expect(clock.now()).toBeGreaterThanOrEqual(1200);
    expect(clock.now()).toBeLessThan(1210);
  });

  it('fades with analogWrite in a sketch', async () => {
    const { board, state } = start(wired('led', { color: 'blue' }, { sig: 'D6', gnd: 'GND.1' }));
    const seen: number[] = [];
    board.on((e) => {
      if (e.type === 'analogWrite' && e.pin === 6) seen.push(Math.round(state<LedState>().brightness * 100));
    });
    await runSketch(
      board,
      `
      void setup() {}
      void loop() {
        for (int level = 0; level <= 255; level += 51) {
          analogWrite(6, level);
          delay(10);
        }
      }`,
    );
    expect(seen).toEqual([0, 20, 40, 60, 80, 100]);
    expect(state<LedState>()).toEqual({ on: true, brightness: 1 });
  });
});

// ---------------------------------------------------------------------------
// RGB LED
// ---------------------------------------------------------------------------

describe('rgb-led', () => {
  it('reads its type from the setting, common cathode by default', () => {
    expect(rgbLedCommonOf({})).toBe('cathode');
    expect(rgbLedCommonOf({ common: 'cathode' })).toBe('cathode');
    expect(rgbLedCommonOf({ common: 'anode' })).toBe('anode');
    expect(rgbLedCommonOf({ common: 'something else' })).toBe('cathode');
  });

  it('common cathode: a HIGH pin lights its colour', () => {
    const { board, state } = start(wired('rgb-led'));
    expect(state<RgbLedState>()).toEqual({ r: 0, g: 0, b: 0 });
    for (const pin of [9, 10, 11]) board.pinMode(pin, 'OUTPUT');
    board.digitalWrite(9, 1);
    expect(state<RgbLedState>()).toEqual({ r: 255, g: 0, b: 0 });
    board.digitalWrite(10, 1);
    expect(state<RgbLedState>()).toEqual({ r: 255, g: 255, b: 0 });
    board.digitalWrite(9, 0);
    board.digitalWrite(11, 1);
    expect(state<RgbLedState>()).toEqual({ r: 0, g: 255, b: 255 });
    board.digitalWrite(10, 0);
    board.digitalWrite(11, 0);
    expect(state<RgbLedState>()).toEqual({ r: 0, g: 0, b: 0 });
  });

  it('common cathode: analogWrite mixes the three colours on ~ pins', () => {
    const { board, state } = start(wired('rgb-led'));
    board.analogWrite(9, 255);
    board.analogWrite(10, 128);
    board.analogWrite(11, 16);
    expect(state<RgbLedState>()).toEqual({ r: 255, g: 128, b: 16 });
    board.analogWrite(9, 0);
    expect(state<RgbLedState>()).toEqual({ r: 0, g: 128, b: 16 });
  });

  it('common cathode: a colour on a pin without ~ is only fully on or off', () => {
    const { board, state } = start(wired('rgb-led', {}, { r: 'D2', g: 'D4', b: 'D7', gnd: 'GND.1' }));
    board.analogWrite(2, 200);
    board.analogWrite(4, 100);
    board.analogWrite(7, 128);
    expect(state<RgbLedState>()).toEqual({ r: 255, g: 0, b: 255 });
  });

  it('common cathode: INPUT_PULLUP makes a colour glow faintly', () => {
    const { board, state } = start(wired('rgb-led'));
    board.pinMode(10, 'INPUT_PULLUP');
    expect(state<RgbLedState>()).toEqual({ r: 0, g: Math.round(PULLUP_GLOW * 255), b: 0 });
    board.pinMode(10, 'INPUT');
    expect(state<RgbLedState>()).toEqual({ r: 0, g: 0, b: 0 });
  });

  it('common anode: its fourth leg is + and goes to 5V', () => {
    const anode = { common: 'anode' };
    expect(checkCircuit(wired('rgb-led', anode, RGB_ANODE_WIRING))).toEqual([]);
    // The '−' wire of a common-cathode LED is of no use to it: '+' is still missing.
    expect(checkCircuit(wired('rgb-led', anode, WIRING['rgb-led']))).toEqual([
      { severity: 'error', message: 'RGB LED 1: + is not connected. Wire it to 5V.', partId: 'p1', terminal: 'vcc' },
    ]);
    expect(checkCircuit(wired('rgb-led', anode, { ...RGB_ANODE_WIRING, vcc: 'GND.1' }))).toEqual([
      { severity: 'error', message: 'RGB LED 1: + must go to 5V, not GND.', partId: 'p1', terminal: 'vcc', pin: 'GND.1' },
    ]);
    // And the other way round.
    expect(errorsOf(checkCircuit(wired('rgb-led', {}, RGB_ANODE_WIRING))).map((i) => i.message)).toEqual([
      'RGB LED 1: − is not connected. Wire it to GND.',
    ]);
  });

  it('common anode: a LOW pin lights its colour and a HIGH pin switches it off', () => {
    const { board, state } = start(wired('rgb-led', { common: 'anode' }, RGB_ANODE_WIRING));
    // Pins the sketch has not made outputs cannot pull a leg down: dark.
    expect(state<RgbLedState>()).toEqual({ r: 0, g: 0, b: 0 });
    board.pinMode(9, 'OUTPUT');
    expect(state<RgbLedState>()).toEqual({ r: 255, g: 0, b: 0 });
    board.pinMode(10, 'OUTPUT');
    board.pinMode(11, 'OUTPUT');
    expect(state<RgbLedState>()).toEqual({ r: 255, g: 255, b: 255 });
    board.digitalWrite(9, 1);
    board.digitalWrite(11, 1);
    expect(state<RgbLedState>()).toEqual({ r: 0, g: 255, b: 0 });
    board.digitalWrite(9, 0);
    expect(state<RgbLedState>()).toEqual({ r: 255, g: 255, b: 0 });
  });

  it('common anode: analogWrite is upside down', () => {
    const { board, state } = start(wired('rgb-led', { common: 'anode' }, RGB_ANODE_WIRING));
    board.analogWrite(9, 255);
    board.analogWrite(10, 0);
    board.analogWrite(11, 64);
    expect(state<RgbLedState>()).toEqual({ r: 0, g: 255, b: 191 });
  });

  it('common anode: an input pin, even with its pull-up, lights nothing', () => {
    const { board, state } = start(wired('rgb-led', { common: 'anode' }, RGB_ANODE_WIRING));
    board.pinMode(9, 'INPUT');
    board.pinMode(10, 'INPUT_PULLUP');
    expect(state<RgbLedState>()).toEqual({ r: 0, g: 0, b: 0 });
  });

  it('two RGB LEDs on one board keep their colours apart', () => {
    const circuit = circuitOf(
      [makePart('rgb-led', {}, 'one', 'RGB LED 1'), { r: 'D9', g: 'D10', b: 'D11', gnd: 'GND.1' }],
      [makePart('rgb-led', { common: 'anode' }, 'two', 'RGB LED 2'), { r: 'D3', g: 'D5', b: 'D6', vcc: '5V' }],
    );
    const { board, state } = start(circuit);
    board.analogWrite(9, 200);
    board.analogWrite(5, 55);
    expect(state<RgbLedState>('one')).toEqual({ r: 200, g: 0, b: 0 });
    expect(state<RgbLedState>('two')).toEqual({ r: 0, g: 200, b: 0 });
  });

  it('shows the colour a sketch mixes', async () => {
    const { board, state } = start(wired('rgb-led'));
    const run = await runSketch(
      board,
      `
      const int RED = 9;
      const int GREEN = 10;
      const int BLUE = 11;
      void setColor(int r, int g, int b) {
        analogWrite(RED, r);
        analogWrite(GREEN, g);
        analogWrite(BLUE, b);
      }
      void setup() {
        pinMode(RED, OUTPUT);
        pinMode(GREEN, OUTPUT);
        pinMode(BLUE, OUTPUT);
      }
      void loop() {
        setColor(255, 0, 0);
        delay(100);
        setColor(255, 120, 0);
        delay(100);
      }`,
    );
    expect(run.console).toEqual([]);
    expect(state<RgbLedState>()).toEqual({ r: 255, g: 120, b: 0 });
  });
});

// ---------------------------------------------------------------------------
// NeoPixel
// ---------------------------------------------------------------------------

describe('neopixel', () => {
  it('has one pixel as a single, otherwise its count kept within 1..24', () => {
    expect(NEOPIXEL_MAX_PIXELS).toBe(24);
    expect(neoPixelCount({ shape: 'ring', count: 8 })).toBe(8);
    expect(neoPixelCount({ shape: 'strip', count: 12 })).toBe(12);
    expect(neoPixelCount({ shape: 'single', count: 12 })).toBe(1);
    expect(neoPixelCount({ shape: 'ring', count: 0 })).toBe(1);
    expect(neoPixelCount({ shape: 'ring', count: -3 })).toBe(1);
    expect(neoPixelCount({ shape: 'ring', count: 100 })).toBe(24);
    expect(neoPixelCount({ shape: 'ring', count: 3.6 })).toBe(4);
    expect(neoPixelCount({ shape: 'ring', count: 'many' })).toBe(8);
    expect(neoPixelCount({ shape: 'ring' })).toBe(8);
  });

  it('is a ring unless its shape says otherwise', () => {
    expect(neoPixelShapeOf({})).toBe('ring');
    expect(neoPixelShapeOf({ shape: 'ring' })).toBe('ring');
    expect(neoPixelShapeOf({ shape: 'single' })).toBe('single');
    expect(neoPixelShapeOf({ shape: 'strip' })).toBe('strip');
    expect(neoPixelShapeOf({ shape: 'spiral' })).toBe('ring');
  });

  it('starts dark, with one entry per pixel', () => {
    expect(start(wired('neopixel')).state<NeoPixelState>().pixels).toEqual(new Array(8).fill(0));
    expect(start(wired('neopixel', { shape: 'strip', count: 24 })).state<NeoPixelState>().pixels).toHaveLength(24);
    expect(start(wired('neopixel', { shape: 'single', count: 9 })).state<NeoPixelState>().pixels).toEqual([0]);
    expect(start(wired('neopixel', { count: 500 })).state<NeoPixelState>().pixels).toHaveLength(24);
  });

  it('remembers every pixel of a frame sent to its DIN pin', () => {
    const { board, state } = start(wired('neopixel', { count: 4 }));
    const pixels = state<NeoPixelState>().pixels;
    board.pixelsWrite(6, [0xff0000, 0x00ff00, 0x0000ff, 0x102030]);
    expect(state<NeoPixelState>().pixels).toEqual([0xff0000, 0x00ff00, 0x0000ff, 0x102030]);
    // The engine's own summary of the frame is kept too.
    expect(state<RgbState>()).toMatchObject({ r: 255, g: 0, b: 0, count: 4 });
    // The array is updated in place: the view holds on to it between frames.
    board.pixelsWrite(6, [0, 0, 0, 0xffffff]);
    expect(state<NeoPixelState>().pixels).toBe(pixels);
    expect(pixels).toEqual([0, 0, 0, 0xffffff]);
  });

  it('ignores frames for another pin', () => {
    const { board, state } = start(wired('neopixel', { count: 2 }));
    board.pixelsWrite(5, [0xffffff, 0xffffff]);
    expect(state<NeoPixelState>().pixels).toEqual([0, 0]);
  });

  it('leaves the pixels a short frame does not reach dark, and drops colours it has no pixel for', () => {
    const { board, state } = start(wired('neopixel', { count: 3 }));
    board.pixelsWrite(6, [0x010203, 0x040506, 0x070809]);
    board.pixelsWrite(6, [0xaa0000]);
    expect(state<NeoPixelState>().pixels).toEqual([0xaa0000, 0, 0]);
    board.pixelsWrite(6, [1, 2, 3, 4, 5, 6]);
    expect(state<NeoPixelState>().pixels).toEqual([1, 2, 3]);
    expect(state<RgbState>().count).toBe(6);
  });

  it('shows what an Adafruit_NeoPixel sketch sets, pixel by pixel', async () => {
    const { board, state } = start(wired('neopixel'));
    const run = await runSketch(
      board,
      `
      #include <Adafruit_NeoPixel.h>
      Adafruit_NeoPixel ring(8, 6, NEO_GRB + NEO_KHZ800);
      void setup() {
        ring.begin();
        for (int i = 0; i < 8; i++) {
          ring.setPixelColor(i, ring.Color(i * 30, 255 - i * 30, 10));
        }
        ring.show();
      }
      void loop() {}`,
    );
    expect(run.console).toEqual([]);
    expect(state<NeoPixelState>().pixels).toEqual(Array.from({ length: 8 }, (_, i) => rgb(i * 30, 255 - i * 30, 10)));
  });

  it('shows nothing until the sketch calls show()', async () => {
    const { board, state } = start(wired('neopixel', { count: 2 }));
    await runSketch(
      board,
      `
      #include <Adafruit_NeoPixel.h>
      Adafruit_NeoPixel pixels(2, 6, NEO_GRB + NEO_KHZ800);
      void setup() {
        pixels.begin();
        pixels.setPixelColor(0, 255, 0, 0);
      }
      void loop() {}`,
    );
    expect(state<NeoPixelState>().pixels).toEqual([0, 0]);
  });

  it('applies setBrightness, and goes dark after clear() and show()', async () => {
    const { board, state } = start(wired('neopixel', { shape: 'strip', count: 3 }));
    const frames: number[][] = [];
    board.on((e) => {
      if (e.type === 'pixels') frames.push([...state<NeoPixelState>().pixels]);
    });
    await runSketch(
      board,
      `
      #include <Adafruit_NeoPixel.h>
      Adafruit_NeoPixel strip(3, 6, NEO_GRB + NEO_KHZ800);
      void setup() {
        strip.begin();
        strip.setBrightness(50);
        strip.fill(strip.Color(255, 255, 255));
        strip.show();
        strip.clear();
        strip.show();
      }
      void loop() {}`,
    );
    // Adafruit scales each channel as c * (brightness + 1) >> 8.
    const dimWhite = rgb(50, 50, 50);
    expect(frames).toEqual([
      [dimWhite, dimWhite, dimWhite],
      [0, 0, 0],
    ]);
  });

  it('a single pixel shows the first colour of the frame', async () => {
    const { board, state } = start(wired('neopixel', { shape: 'single' }));
    await runSketch(
      board,
      `
      #include <Adafruit_NeoPixel.h>
      Adafruit_NeoPixel pixel(4, 6, NEO_GRB + NEO_KHZ800);
      void setup() {
        pixel.begin();
        pixel.setPixelColor(0, 0, 0, 255);
        pixel.setPixelColor(1, 255, 0, 0);
        pixel.show();
      }
      void loop() {}`,
    );
    expect(state<NeoPixelState>().pixels).toEqual([0x0000ff]);
  });

  it('two NeoPixel parts follow their own data pins', () => {
    const circuit = circuitOf(
      [makePart('neopixel', { count: 2 }, 'ring', 'NeoPixel 1'), { vcc: '5V', din: 'D6', gnd: 'GND.1' }],
      [makePart('neopixel', { shape: 'strip', count: 3 }, 'strip', 'NeoPixel 2'), { vcc: '5V', din: 'D5', gnd: 'GND.1' }],
    );
    const { board, state } = start(circuit);
    board.pixelsWrite(6, [0x111111, 0x222222]);
    board.pixelsWrite(5, [0x333333, 0x444444, 0x555555]);
    expect(state<NeoPixelState>('ring').pixels).toEqual([0x111111, 0x222222]);
    expect(state<NeoPixelState>('strip').pixels).toEqual([0x333333, 0x444444, 0x555555]);
  });
});

// ---------------------------------------------------------------------------
// Buzzer
// ---------------------------------------------------------------------------

describe('buzzer', () => {
  it('active: beeps while its pin is HIGH', () => {
    const { board, state } = start(wired('buzzer'));
    expect(state<BuzzerState>()).toEqual({ freq: null, level: 0 });
    board.pinMode(8, 'OUTPUT');
    board.digitalWrite(8, 1);
    expect(state<BuzzerState>()).toEqual({ freq: 2500, level: 1 });
    board.digitalWrite(8, 0);
    expect(state<BuzzerState>()).toEqual({ freq: null, level: 0 });
  });

  it('active: also follows tone()', () => {
    const { board, state } = start(wired('buzzer'));
    board.tone(8, 440);
    expect(state<BuzzerState>().freq).toBe(440);
    board.tone(8, 880);
    expect(state<BuzzerState>().freq).toBe(880);
    board.noTone(8);
    expect(state<BuzzerState>().freq).toBeNull();
  });

  it('passive: stays silent on HIGH and only plays tone()', () => {
    const { board, state } = start(wired('buzzer', { kind: 'passive' }));
    board.pinMode(8, 'OUTPUT');
    board.digitalWrite(8, 1);
    expect(state<BuzzerState>()).toEqual({ freq: null, level: 1 });
    board.tone(8, 262);
    expect(state<BuzzerState>().freq).toBe(262);
    board.noTone(8);
    expect(state<BuzzerState>().freq).toBeNull();
  });

  it('is active unless its setting says passive', () => {
    for (const [props, freq] of [
      [{}, 2500],
      [{ kind: 'active' }, 2500],
      [{ kind: 'passive' }, null],
      [{ kind: 'loud' }, 2500],
    ] as Array<[PartProps, number | null]>) {
      const { board, state } = start(wired('buzzer', props));
      board.digitalWrite(8, 1);
      expect(state<BuzzerState>().freq, JSON.stringify(props)).toBe(freq);
    }
  });

  it('an active and a passive buzzer on one board each keep their own kind', () => {
    const circuit = circuitOf(
      [makePart('buzzer', { kind: 'active' }, 'active', 'Buzzer 1'), { sig: 'D8', gnd: 'GND.1' }],
      [makePart('buzzer', { kind: 'passive' }, 'passive', 'Buzzer 2'), { sig: 'D4', gnd: 'GND.1' }],
    );
    const { board, state } = start(circuit);
    board.digitalWrite(8, 1);
    board.digitalWrite(4, 1);
    expect(state<BuzzerState>('active').freq).toBe(2500);
    expect(state<BuzzerState>('passive').freq).toBeNull();
    // Not even the board-wide ZERO1 setting changes a part's own kind.
    board.config.buzzerType = 'passive';
    board.digitalWrite(8, 0);
    board.digitalWrite(8, 1);
    expect(state<BuzzerState>('active').freq).toBe(2500);
  });

  it('follows only its own pin', () => {
    const { board, state } = start(wired('buzzer'));
    board.digitalWrite(7, 1);
    board.tone(9, 1000);
    expect(state<BuzzerState>()).toEqual({ freq: null, level: 0 });
  });

  it('plays the notes of a sketch', async () => {
    const { board, state } = start(wired('buzzer', { kind: 'passive' }));
    const heard: Array<number | null> = [];
    board.on((e) => {
      if (e.type === 'tone') heard.push(state<BuzzerState>().freq);
    });
    const run = await runSketch(
      board,
      `
      const int BUZZER = 8;
      void setup() { pinMode(BUZZER, OUTPUT); }
      void loop() {
        tone(BUZZER, 262);
        delay(100);
        tone(BUZZER, 330);
        delay(100);
        noTone(BUZZER);
        delay(100);
      }`,
      2,
    );
    expect(run.console).toEqual([]);
    expect(heard).toEqual([262, 330, null, 262, 330, null]);
    expect(state<BuzzerState>().freq).toBeNull();
  });

  it('beeps from a sketch that only writes HIGH and LOW, when it is active', async () => {
    const source = `
      void setup() { pinMode(8, OUTPUT); }
      void loop() {
        digitalWrite(8, HIGH);
        delay(50);
        digitalWrite(8, LOW);
        delay(50);
      }`;
    for (const [kind, expected] of [
      ['active', [2500, null, 2500, null]],
      ['passive', [null, null, null, null]],
    ] as Array<[string, Array<number | null>]>) {
      const { board, state } = start(wired('buzzer', { kind }));
      const heard: Array<number | null> = [];
      board.on((e) => {
        if (e.type === 'digitalWrite' && e.pin === 8) heard.push(state<BuzzerState>().freq);
      });
      await runSketch(board, source, 2);
      expect(heard, kind).toEqual(expected);
    }
  });
});

// ---------------------------------------------------------------------------
// Relay
// ---------------------------------------------------------------------------

describe('relay', () => {
  it('trigger high: is on while its pin is HIGH', () => {
    const { board, state } = start(wired('relay'));
    expect(state<RelayState>()).toEqual({ on: false });
    board.pinMode(7, 'OUTPUT');
    expect(state<RelayState>()).toEqual({ on: false });
    board.digitalWrite(7, 1);
    expect(state<RelayState>()).toEqual({ on: true });
    board.digitalWrite(7, 0);
    expect(state<RelayState>()).toEqual({ on: false });
  });

  it('trigger low: is on while its pin is LOW', () => {
    const { board, state } = start(wired('relay', { trigger: 'low' }));
    // A pin that is not an output yet drives nothing, so the relay waits.
    expect(state<RelayState>()).toEqual({ on: false });
    // An output starts LOW: the relay clicks on right away.
    board.pinMode(7, 'OUTPUT');
    expect(state<RelayState>()).toEqual({ on: true });
    board.digitalWrite(7, 1);
    expect(state<RelayState>()).toEqual({ on: false });
    board.digitalWrite(7, 0);
    expect(state<RelayState>()).toEqual({ on: true });
  });

  it('triggers on HIGH unless its setting says low', () => {
    for (const [props, onWhenHigh] of [
      [{}, true],
      [{ trigger: 'high' }, true],
      [{ trigger: 'low' }, false],
      [{ trigger: 'sideways' }, true],
    ] as Array<[PartProps, boolean]>) {
      const { board, state } = start(wired('relay', props));
      board.pinMode(7, 'OUTPUT');
      board.digitalWrite(7, 1);
      expect(state<RelayState>().on, JSON.stringify(props)).toBe(onWhenHigh);
    }
  });

  it('needs its pin to be an OUTPUT: a pull-up cannot switch it', () => {
    for (const trigger of ['high', 'low']) {
      const { board, state } = start(wired('relay', { trigger }));
      board.digitalWrite(7, 1);
      expect(state<RelayState>().on, trigger).toBe(false);
      board.pinMode(7, 'INPUT_PULLUP');
      expect(state<RelayState>().on, trigger).toBe(false);
      board.pinMode(7, 'INPUT');
      expect(state<RelayState>().on, trigger).toBe(false);
    }
  });

  it('counts analogWrite above half as HIGH', () => {
    const { board, state } = start(wired('relay', {}, { vcc: '5V', gnd: 'GND.1', in: 'D9' }));
    board.analogWrite(9, 200);
    expect(state<RelayState>().on).toBe(true);
    board.analogWrite(9, 100);
    expect(state<RelayState>().on).toBe(false);
  });

  it('follows only its own pin', () => {
    const circuit = circuitOf(
      [makePart('relay', {}, 'one', 'Relay 1'), { vcc: '5V', gnd: 'GND.1', in: 'D7' }],
      [makePart('relay', { trigger: 'low' }, 'two', 'Relay 2'), { vcc: '5V', gnd: 'GND.1', in: 'D4' }],
    );
    const { board, state } = start(circuit);
    board.pinMode(7, 'OUTPUT');
    board.digitalWrite(7, 1);
    expect(state<RelayState>('one').on).toBe(true);
    expect(state<RelayState>('two').on).toBe(false);
    board.pinMode(4, 'OUTPUT');
    expect(state<RelayState>('two').on).toBe(true);
  });

  it('is switched by a sketch', async () => {
    const source = `
      const int RELAY = 7;
      void setup() { pinMode(RELAY, OUTPUT); }
      void loop() {
        digitalWrite(RELAY, HIGH);
        delay(500);
        digitalWrite(RELAY, LOW);
        delay(500);
      }`;
    for (const [trigger, expected] of [
      ['high', [true, false, true, false]],
      ['low', [false, true, false, true]],
    ] as Array<[string, boolean[]]>) {
      const { board, state } = start(wired('relay', { trigger }));
      const seen: boolean[] = [];
      board.on((e) => {
        if (e.type === 'digitalWrite' && e.pin === 7) seen.push(state<RelayState>().on);
      });
      const run = await runSketch(board, source, 2);
      expect(run.console).toEqual([]);
      expect(seen, trigger).toEqual(expected);
    }
  });
});

// ---------------------------------------------------------------------------
// 7-segment display
// ---------------------------------------------------------------------------

/** Clock a byte into a display wired as in `WIRING`, most significant bit first, and latch it. */
function shiftByte(board: Board, value: number, pins = { data: 12, latch: 11, clock: 10 }): void {
  board.digitalWrite(pins.latch, 0);
  for (let bit = 7; bit >= 0; bit--) {
    board.digitalWrite(pins.data, ((value >> bit) & 1) as 0 | 1);
    board.digitalWrite(pins.clock, 1);
    board.digitalWrite(pins.clock, 0);
  }
  board.digitalWrite(pins.latch, 1);
}

/** The usual digit patterns for a common-cathode display with Q0 = a. */
const DIGITS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];
const DIGIT_SEGMENTS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];

describe('seven-seg', () => {
  it('shows the byte that was shifted in once the latch pin rises', () => {
    const { board, state } = start(wired('seven-seg'));
    expect(litSegments(state<SevenSegPartState>())).toBe('');
    DIGITS.forEach((pattern, digit) => {
      shiftByte(board, pattern);
      expect(litSegments(state<SevenSegPartState>()), `digit ${digit}`).toBe(DIGIT_SEGMENTS[digit]);
    });
    shiftByte(board, 0x80);
    expect(litSegments(state<SevenSegPartState>())).toBe('.');
    shiftByte(board, 0x00);
    expect(litSegments(state<SevenSegPartState>())).toBe('');
  });

  it('keeps showing the old digit until the latch pin rises', () => {
    const { board, state } = start(wired('seven-seg'));
    shiftByte(board, DIGITS[1]);
    board.digitalWrite(11, 0);
    for (let bit = 7; bit >= 0; bit--) {
      board.digitalWrite(12, ((DIGITS[8] >> bit) & 1) as 0 | 1);
      board.digitalWrite(10, 1);
      board.digitalWrite(10, 0);
    }
    expect(litSegments(state<SevenSegPartState>())).toBe('bc');
    board.digitalWrite(11, 1);
    expect(litSegments(state<SevenSegPartState>())).toBe('abcdefg');
  });

  it('order Q7=a: bit 7 is segment a and bit 0 the dot', () => {
    const { board, state } = start(wired('seven-seg', { order: 'Q7=a' }));
    shiftByte(board, 0b10000000);
    expect(litSegments(state<SevenSegPartState>())).toBe('a');
    shiftByte(board, 0b00000001);
    expect(litSegments(state<SevenSegPartState>())).toBe('.');
    // Digit 1 is segments b and c: bits 6 and 5 here.
    shiftByte(board, 0b01100000);
    expect(litSegments(state<SevenSegPartState>())).toBe('bc');
  });

  it('common anode: a 0 lights a segment', () => {
    const { board, state } = start(wired('seven-seg', { common: 'anode' }));
    shiftByte(board, 0xff);
    expect(litSegments(state<SevenSegPartState>())).toBe('');
    shiftByte(board, ~DIGITS[2] & 0xff);
    expect(litSegments(state<SevenSegPartState>())).toBe('abdeg');
    shiftByte(board, 0x7f);
    expect(litSegments(state<SevenSegPartState>())).toBe('.');
  });

  it('common anode with order Q7=a combines both settings', () => {
    const { board, state } = start(wired('seven-seg', { common: 'anode', order: 'Q7=a' }));
    shiftByte(board, 0b01111111);
    expect(litSegments(state<SevenSegPartState>())).toBe('a');
    shiftByte(board, 0b10011111);
    expect(litSegments(state<SevenSegPartState>())).toBe('bc');
  });

  it('falls back to common cathode and Q0=a for settings it does not know', () => {
    const { board, state } = start(wired('seven-seg', { common: 'both', order: 'Q3=a' }));
    shiftByte(board, DIGITS[7]);
    expect(litSegments(state<SevenSegPartState>())).toBe('abc');
  });

  it('works on any three pins', () => {
    const { board, state } = start(
      wired('seven-seg', {}, { vcc: '5V', gnd: 'GND.1', data: 'D2', latch: 'A0', clock: 'D4' }),
    );
    shiftByte(board, DIGITS[4], { data: 2, latch: A.A0, clock: 4 });
    expect(litSegments(state<SevenSegPartState>())).toBe('bcfg');
    // The pins of the default wiring mean nothing to this display.
    shiftByte(board, DIGITS[8]);
    expect(litSegments(state<SevenSegPartState>())).toBe('bcfg');
  });

  it('two displays on one board show their own digits', () => {
    const circuit = circuitOf(
      [makePart('seven-seg', {}, 'left', 'Display 1'), { vcc: '5V', gnd: 'GND.1', data: 'D12', latch: 'D11', clock: 'D10' }],
      [
        makePart('seven-seg', { common: 'anode' }, 'right', 'Display 2'),
        { vcc: '5V', gnd: 'GND.1', data: 'D4', latch: 'D3', clock: 'D2' },
      ],
    );
    const { board, state } = start(circuit);
    shiftByte(board, DIGITS[3]);
    shiftByte(board, ~DIGITS[5] & 0xff, { data: 4, latch: 3, clock: 2 });
    expect(litSegments(state<SevenSegPartState>('left'))).toBe('abcdg');
    expect(litSegments(state<SevenSegPartState>('right'))).toBe('acdfg');
  });

  it('counts with shiftOut() in a sketch', async () => {
    const { board, state } = start(wired('seven-seg'));
    const shown: string[] = [];
    board.on((e) => {
      if (e.type === 'digitalWrite' && e.pin === 11 && e.level === 1) shown.push(litSegments(state<SevenSegPartState>()));
    });
    const run = await runSketch(
      board,
      `
      const int DATA_PIN = 12;
      const int LATCH_PIN = 11;
      const int CLOCK_PIN = 10;
      const byte DIGITS[10] = { 0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F };

      void showDigit(int n) {
        digitalWrite(LATCH_PIN, LOW);
        shiftOut(DATA_PIN, CLOCK_PIN, MSBFIRST, DIGITS[n]);
        digitalWrite(LATCH_PIN, HIGH);
      }

      void setup() {
        pinMode(DATA_PIN, OUTPUT);
        pinMode(LATCH_PIN, OUTPUT);
        pinMode(CLOCK_PIN, OUTPUT);
      }

      void loop() {
        for (int i = 0; i <= 9; i++) {
          showDigit(i);
          delay(100);
        }
      }`,
    );
    expect(run.console).toEqual([]);
    expect(shown).toEqual(DIGIT_SEGMENTS);
  });

  it('reports two of its inputs on one pin, and does not run', () => {
    const circuit = wired('seven-seg', {}, { ...WIRING['seven-seg'], latch: 'D12' });
    expect(checkCircuit(circuit)).toEqual([
      {
        severity: 'error',
        message: 'Display 1: DS and ST are both on pin 12. Move one of them to a pin of its own.',
        partId: 'p1',
        terminal: 'latch',
        pin: 'D12',
      },
    ]);
    expect(start(circuit).built.parts.get('p1')?.working).toBe(false);

    const analog = wired('seven-seg', {}, { ...WIRING['seven-seg'], latch: 'A1', clock: 'A1' });
    expect(checkCircuit(analog).map((i) => i.message)).toEqual([
      'Display 1: ST and SH are both on pin A1. Move one of them to a pin of its own.',
    ]);

    const allThree = wired('seven-seg', {}, { ...WIRING['seven-seg'], latch: 'D12', clock: 'D12' });
    const issues = checkCircuit(allThree);
    expect(issues.map((i) => i.terminal)).toEqual(['latch', 'clock']);
    expect(issues.every((i) => i.severity === 'error' && i.message.includes('pin 12'))).toBe(true);
  });

  it('says nothing more about a pin clash when the wires are simply missing', () => {
    const issues = checkCircuit(wired('seven-seg', {}, { vcc: '5V', gnd: 'GND.1' }));
    expect(issues.map((i) => i.message)).toEqual([
      'Display 1: DS is not connected. Wire it to a numbered pin.',
      'Display 1: ST is not connected. Wire it to a numbered pin.',
      'Display 1: SH is not connected. Wire it to a numbered pin.',
    ]);
  });
});

// ---------------------------------------------------------------------------
// A whole circuit
// ---------------------------------------------------------------------------

describe('lights family: a traffic light with a beep', () => {
  it('runs a sketch across three LEDs and a buzzer', async () => {
    const circuit = circuitOf(
      [makePart('led', { color: 'red' }, 'red', 'LED 1'), { sig: 'D4', gnd: 'GND.1' }],
      [makePart('led', { color: 'yellow' }, 'yellow', 'LED 2'), { sig: 'D3', gnd: 'GND.1' }],
      [makePart('led', { color: 'green' }, 'green', 'LED 3'), { sig: 'D2', gnd: 'GND.1' }],
      [makePart('buzzer', { kind: 'passive' }, 'buzz', 'Buzzer 1'), { sig: 'D8', gnd: 'GND.2' }],
    );
    const { board, built, state } = start(circuit);
    expect(built.issues).toEqual([]);
    const lamps = (): string =>
      ['red', 'yellow', 'green'].filter((id) => state<LedState>(id).on).join('+') || 'dark';
    const phases: string[] = [];
    board.on((e) => {
      if (e.type === 'tone' && e.freq !== null) phases.push(`${lamps()} @ ${state<BuzzerState>('buzz').freq} Hz`);
    });
    const run = await runSketch(
      board,
      `
      const int RED = 4;
      const int YELLOW = 3;
      const int GREEN = 2;
      const int BUZZER = 8;

      void show(int r, int y, int g, int note) {
        digitalWrite(RED, r);
        digitalWrite(YELLOW, y);
        digitalWrite(GREEN, g);
        tone(BUZZER, note);
        delay(100);
        noTone(BUZZER);
        delay(400);
      }

      void setup() {
        pinMode(RED, OUTPUT);
        pinMode(YELLOW, OUTPUT);
        pinMode(GREEN, OUTPUT);
        pinMode(BUZZER, OUTPUT);
      }

      void loop() {
        show(HIGH, LOW, LOW, 262);
        show(HIGH, HIGH, LOW, 330);
        show(LOW, LOW, HIGH, 392);
        show(LOW, HIGH, LOW, 330);
      }`,
    );
    expect(run.console).toEqual([]);
    expect(phases).toEqual(['red @ 262 Hz', 'red+yellow @ 330 Hz', 'green @ 392 Hz', 'yellow @ 330 Hz']);
    expect(state<BuzzerState>('buzz').freq).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The engine peripherals behind the parts
// ---------------------------------------------------------------------------

describe('engine peripherals of the lights family', () => {
  const freshBoard = (): Board => new Board(new VirtualClock());

  it('keep their ZERO1 ids and behaviour when created without options', () => {
    const board = freshBoard();
    const rgbLed = new RgbPeripheral(9);
    const buzzer = new BuzzerPeripheral(8);
    const display = new SevenSegPeripheral(12, 11, 10);
    for (const p of [rgbLed, buzzer, display]) board.addPeripheral(p);
    expect([rgbLed.id, buzzer.id, display.id]).toEqual([
      PERIPHERAL_IDS.RGB,
      PERIPHERAL_IDS.BUZZER,
      PERIPHERAL_IDS.SEVEN_SEG,
    ]);

    // The single ZERO1 pixel has no pixel array, only the first colour of a frame.
    board.pixelsWrite(9, [0x102030, 0x405060]);
    expect(rgbLed.state).toEqual({ r: 0x10, g: 0x20, b: 0x30, count: 2 });

    // Buzzer and display follow the board-wide settings.
    board.digitalWrite(8, 1);
    expect(buzzer.state.freq).toBe(2500);
    board.config.buzzerType = 'passive';
    buzzer.refresh();
    expect(buzzer.state.freq).toBeNull();

    shiftByte(board, 0x06);
    expect(litSegments(display.state)).toBe('bc');
    board.config.sevenSegCommon = 'anode';
    display.refresh();
    expect(litSegments(display.state)).toBe('adefg.');
    board.config.sevenSegCommon = 'cathode';
    board.config.sevenSegOrder = 'Q7=a';
    display.refresh();
    expect(litSegments(display.state)).toBe('fg');
  });

  it('take an id and their own settings as options', () => {
    const board = freshBoard();
    board.config.buzzerType = 'passive';
    board.config.sevenSegCommon = 'anode';
    board.config.sevenSegOrder = 'Q7=a';
    const pixels = new RgbPeripheral(6, { id: 'ring', pixels: 3 });
    const buzzer = new BuzzerPeripheral(8, { id: 'beeper', type: 'active' });
    const display = new SevenSegPeripheral(12, 11, 10, { id: 'digit', common: 'cathode', order: 'Q0=a' });
    for (const p of [pixels, buzzer, display]) board.addPeripheral(p);
    expect(board.getPeripheral('ring')).toBe(pixels);
    expect(board.getPeripheral('beeper')).toBe(buzzer);
    expect(board.getPeripheral('digit')).toBe(display);

    board.pixelsWrite(6, [1, 2]);
    expect(pixels.state).toEqual({ r: 0, g: 0, b: 1, count: 2, pixels: [1, 2, 0] });
    board.digitalWrite(8, 1);
    expect(buzzer.state.freq).toBe(2500);
    shiftByte(board, 0x06);
    expect(litSegments(display.state)).toBe('bc');
  });

  it('RgbPeripheral: a pixel count of zero or nonsense gives an empty frame, not a crash', () => {
    const board = freshBoard();
    const none = new RgbPeripheral(6, { id: 'none', pixels: 0 });
    const odd = new RgbPeripheral(6, { id: 'odd', pixels: Number.NaN });
    const part = new RgbPeripheral(6, { id: 'part', pixels: 2.9 });
    for (const p of [none, odd, part]) board.addPeripheral(p);
    board.pixelsWrite(6, [0xffffff, 0xffffff, 0xffffff]);
    expect(none.state.pixels).toEqual([]);
    expect(odd.state.pixels).toEqual([]);
    expect(part.state.pixels).toEqual([0xffffff, 0xffffff]);
  });

  it('RgbLedPeripheral: is common cathode by default and re-reads its pins when attached', () => {
    const board = freshBoard();
    board.pinMode(3, 'OUTPUT');
    board.digitalWrite(3, 1);
    board.analogWrite(5, 40);
    const led = new RgbLedPeripheral('rgb', { r: 3, g: 5, b: 6 });
    expect(led.state).toEqual({ r: 0, g: 0, b: 0 });
    board.addPeripheral(led);
    expect(led.state).toEqual({ r: 255, g: 40, b: 0 });
    led.reset();
    expect(led.state).toEqual({ r: 0, g: 0, b: 0 });
    led.refresh();
    expect(led.state).toEqual({ r: 255, g: 40, b: 0 });
  });

  it('RelayPeripheral: triggers on HIGH by default and re-reads its pin when attached', () => {
    const board = freshBoard();
    board.pinMode(7, 'OUTPUT');
    board.digitalWrite(7, 1);
    const relay = new RelayPeripheral('relay', 7);
    const inverted = new RelayPeripheral('inverted', 7, { trigger: 'low' });
    expect(relay.state.on).toBe(false);
    board.addPeripheral(relay);
    board.addPeripheral(inverted);
    expect(relay.state.on).toBe(true);
    expect(inverted.state.on).toBe(false);
    board.digitalWrite(7, 0);
    expect(relay.state.on).toBe(false);
    expect(inverted.state.on).toBe(true);
  });

  it('LedPeripheral: still exports the pull-up glow the RGB LED shares', () => {
    expect(PULLUP_GLOW).toBe(0.15);
    const board = freshBoard();
    const led = new LedPeripheral('led', 4);
    board.addPeripheral(led);
    board.pinMode(4, 'INPUT_PULLUP');
    expect(led.state).toEqual({ on: true, brightness: 0.15 });
  });
});
