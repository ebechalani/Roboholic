/**
 * Blocks mode (docs/ARDUINO_LAB.md §10, "BlocksEditor"): the lab's blocks,
 * the part drop-downs and the Arduino generator.
 *
 * Workspaces are built from JSON headlessly (`new Blockly.Workspace()` +
 * `Blockly.serialization.workspaces.load`) on small circuits made with
 * `circuitBuilder`. Every generated sketch must pass the simulator's
 * transpiler, and the sample programs are then run against their circuit
 * (`buildCircuit` + `Executor` on a virtual clock) to check that they do
 * what the blocks say. The editor component itself only renders a container
 * on the server; Blockly is injected in the browser.
 */
import * as Blockly from 'blockly';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { buildCircuit } from '@/lib/arduino-lab/circuit/build';
import { circuitBuilder } from '@/lib/arduino-lab/circuit/presets';
import type { BuiltCircuit, Circuit, PartProps, PartValues } from '@/lib/arduino-lab/circuit/types';
import {
  LAB_BLOCK_TYPES,
  LAB_TOOLBOX,
  LOOSE_BLOCK_WARNING,
  NO_PART,
  blockProblems,
  blocksErrorSketch,
  inferTypes,
  isWorkspaceState,
  labTheme,
  loadWorkspaceState,
  newWorkspaceState,
  partCodeNames,
  partMenu,
  registerLabBlocks,
  setBlocksCircuit,
  syncPartFields,
  workspaceToArduino,
} from '@/lib/arduino-lab/blocks';
import { RESERVED_WORDS } from '@/lib/arduino-lab/blocks/generator';
import { VirtualClock } from '@/lib/arduino-lab/engine/runtime/clock';
import { Executor } from '@/lib/arduino-lab/engine/runtime/executor';
import { transpile } from '@/lib/arduino-lab/engine/transpiler';
import type {
  BoardEvent,
  BuzzerState,
  ConsoleMessage,
  LcdState,
  LedState,
  MotorState,
  ServoState,
} from '@/lib/arduino-lab/engine/types';
import BlocksEditor, { workspaceToLoad } from '@/components/arduino-lab/BlocksEditor';

registerLabBlocks();

// ---------------------------------------------------------------------------
// Building workspaces
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

/** A block: type, fields, inputs (each `{ block }` or `{ shadow }`), extra state. */
function b(type: string, fields: Json = {}, inputs: Json = {}, extraState?: Json): Json {
  return { type, fields, inputs, ...(extraState ? { extraState } : {}) };
}

/** A number input. */
const n = (value: number): Json => ({ shadow: { type: 'math_number', fields: { NUM: value } } });
/** A text input. */
const t = (text: string): Json => ({ shadow: { type: 'text', fields: { TEXT: text } } });
/** A value block in an input. */
const v = (block: Json): Json => ({ block });
/** A variable reference. */
const getVar = (id: string): Json => b('variables_get', { VAR: { id } });

/** Statement blocks chained with `next`, or undefined for none. */
function chain(blocks: readonly Json[]): Json | undefined {
  let next: Json | undefined;
  for (let i = blocks.length - 1; i >= 0; i--) next = next ? { ...blocks[i], next: { block: next } } : { ...blocks[i] };
  return next;
}

/** The statements of a hat or a branch. */
function stack(blocks: readonly Json[]): Json {
  const first = chain(blocks);
  return first ? { block: first } : {};
}

interface Program {
  setup?: Json[];
  loop?: Json[];
  variables?: { name: string; id: string }[];
  /** More top-level blocks (functions, loose blocks). */
  extra?: Json[];
}

/** A workspace with the two hats. */
function program({ setup = [], loop = [], variables = [], extra = [] }: Program): Json {
  const hats: Json[] = [
    { type: 'lab_setup', x: 0, y: 0, inputs: setup.length ? { DO: stack(setup) } : {} },
    { type: 'lab_loop', x: 0, y: 300, inputs: loop.length ? { DO: stack(loop) } : {} },
  ];
  const others = extra.map((block, i) => ({ x: 400, y: i * 200, ...block }));
  return { ...(variables.length ? { variables } : {}), blocks: { languageVersion: 0, blocks: [...hats, ...others] } };
}

/** Load a workspace state into a new headless workspace. */
function workspaceOf(state: Json, circuit?: Circuit): Blockly.Workspace {
  if (circuit) setBlocksCircuit(circuit);
  const ws = new Blockly.Workspace();
  Blockly.serialization.workspaces.load(state, ws);
  return ws;
}

/** The sketch of a workspace state on a circuit. The sketch must transpile. */
function sketchOf(circuit: Circuit, state: Json): string {
  const ws = workspaceOf(state, circuit);
  try {
    const code = workspaceToArduino(ws, circuit);
    const result = transpile(code);
    if (!result.ok) {
      throw new Error(`the sketch does not transpile:\n${result.errors.map((e) => `${e.line}:${e.column} ${e.message}`).join('\n')}\n\n${code}`);
    }
    return code;
  } finally {
    ws.dispose();
  }
}

// ---------------------------------------------------------------------------
// Running sketches
// ---------------------------------------------------------------------------

/** A virtual clock that can do something at a chosen moment, and ticks the board after every move. */
class TestClock extends VirtualClock {
  private readonly due: { at: number; run: () => void }[] = [];
  frame: (() => void) | null = null;

  at(ms: number, run: () => void): void {
    this.due.push({ at: ms, run });
  }

  override advance(ms: number): void {
    super.advance(ms);
    for (;;) {
      const i = this.due.findIndex((d) => d.at <= this.now());
      if (i < 0) break;
      const [{ run }] = this.due.splice(i, 1);
      run();
    }
    this.frame?.();
  }
}

interface Run {
  built: BuiltCircuit;
  serial: string;
  lines: string[];
  events: BoardEvent[];
  state<S>(partId: string): S;
}

interface RunOptions {
  stopAfterMs: number;
  values?: Record<string, PartValues>;
  /** Things to do (press a button, look at a part) at moments of virtual time. */
  at?: [number, (run: Run) => void][];
}

/** Run a sketch on a circuit for a while. It must run without errors and stop cleanly. */
async function runSketch(code: string, circuit: Circuit, options: RunOptions): Promise<Run> {
  const clock = new TestClock({ yieldCostMs: 0.05 });
  const built = buildCircuit(circuit, clock, options.values ?? {});
  expect(built.issues.filter((i) => i.severity === 'error').map((i) => i.message)).toEqual([]);
  const board = built.board;
  clock.frame = () => board.tick(clock.now());
  const run: Run = {
    built,
    serial: '',
    lines: [],
    events: [],
    state<S>(partId: string): S {
      const runtime = built.parts.get(partId)?.runtime;
      if (!runtime) throw new Error(`part '${partId}' is not running`);
      return runtime.state() as S;
    },
  };
  board.on((e) => run.events.push(e));
  board.serial.onTx((text) => {
    run.serial += text;
  });
  for (const [ms, fn] of options.at ?? []) clock.at(ms, () => fn(run));

  const result = transpile(code);
  if (!result.ok) throw new Error(result.errors.map((e) => e.message).join('; '));
  const messages: ConsoleMessage[] = [];
  const executor = new Executor({ board, stopAfterMs: options.stopAfterMs, lineMap: result.lineMap, onConsole: (m) => messages.push(m) });
  await executor.run(result.js);
  expect(messages.filter((m) => m.level === 'error').map((m) => m.text)).toEqual([]);
  expect(executor.status).toBe('stopped');
  run.lines = run.serial
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return run;
}

/** Operate a part's control, as the canvas would. */
function control(run: Run, partId: string, key: string, value: number | boolean): void {
  const runtime = run.built.parts.get(partId)?.runtime;
  if (!runtime) throw new Error(`part '${partId}' is not running`);
  runtime.setControl(key, value);
}

/** The levels written to a pin, in order. */
function writesTo(run: Run, pin: number): number[] {
  return run.events.flatMap((e) => (e.type === 'digitalWrite' && e.pin === pin ? [e.level] : []));
}

/** One row of an LCD as text. */
function lcdRow(state: LcdState, row: number): string {
  return state.chars[row].map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('');
}

/** Segments a..g of a 7-segment state, as a string of 0/1. */
function segmentsOf(state: { segments: boolean[] }): string {
  return state.segments
    .slice(0, 7)
    .map((s) => (s ? '1' : '0'))
    .join('');
}

/** 7-segment patterns of 0..9 as segments a..g. */
const DIGIT_SEGMENTS = ['1111110', '0110000', '1101101', '1111001', '0110011', '1011011', '1011111', '1110000', '1111111', '1111011'];

// ---------------------------------------------------------------------------
// The block set
// ---------------------------------------------------------------------------

describe('the block set', () => {
  it('defines every lab block and every block the toolbox offers', () => {
    for (const type of LAB_BLOCK_TYPES) expect(Blockly.Blocks[type], type).toBeDefined();
    const contents = (LAB_TOOLBOX as { contents: { contents?: { type: string }[] }[] }).contents;
    const offered = contents.flatMap((c) => c.contents ?? []).map((item) => item.type);
    expect(offered.length).toBeGreaterThan(50);
    for (const type of offered) expect(Blockly.Blocks[type], type).toBeDefined();
    const names = contents.map((c) => (c as { name?: string }).name);
    expect(names).toEqual([
      'Arduino', 'Lights', 'Sound', 'Motion', 'Inputs', 'Sensors', 'Display', 'Serial', 'Pins',
      'Logic', 'Loops', 'Math', 'Text', 'Variables', 'Functions',
    ]);
  });

  it('can be registered again without trouble, and the theme is made once', () => {
    expect(() => registerLabBlocks()).not.toThrow();
    expect(labTheme()).toBe(labTheme());
  });

  it('builds every toolbox block headlessly, so dragging one out works', () => {
    const contents = (LAB_TOOLBOX as { contents: { contents?: Json[] }[] }).contents;
    const ws = new Blockly.Workspace();
    for (const item of contents.flatMap((c) => c.contents ?? [])) {
      const { kind: _kind, ...state } = item;
      expect(() => Blockly.serialization.blocks.append(state as unknown as Blockly.serialization.blocks.State, ws)).not.toThrow();
    }
    ws.dispose();
  });
});

// ---------------------------------------------------------------------------
// A new workspace
// ---------------------------------------------------------------------------

describe('a new workspace', () => {
  it('starts with "when the Arduino starts" and "forever", and makes an empty sketch', () => {
    const state = newWorkspaceState();
    expect(newWorkspaceState()).not.toBe(state);
    const ws = workspaceOf(state);
    expect(ws.getTopBlocks(true).map((block) => block.type)).toEqual(['lab_setup', 'lab_loop']);
    const code = workspaceToArduino(ws, { board: 'uno', parts: [], wires: [] });
    expect(code).toContain('void setup() {\n}');
    expect(code).toContain('void loop() {\n}');
    expect(code).not.toContain('#include');
    expect(transpile(code).ok).toBe(true);
    ws.dispose();
  });

  it('loadWorkspaceState: missing or damaged saves give a new workspace', () => {
    const ws = new Blockly.Workspace();
    expect(loadWorkspaceState(ws, undefined)).toBe(true);
    expect(ws.getTopBlocks(false)).toHaveLength(2);
    expect(loadWorkspaceState(ws, { blocks: { languageVersion: 0, blocks: [{ type: 'no_such_block' }] } })).toBe(false);
    expect(ws.getTopBlocks(true).map((block) => block.type)).toEqual(['lab_setup', 'lab_loop']);
    expect(loadWorkspaceState(ws, 'nonsense')).toBe(false);
    expect(loadWorkspaceState(ws, program({ loop: [b('lab_builtin_led', { STATE: 'ON' })] }))).toBe(true);
    expect(ws.getAllBlocks(false).map((block) => block.type)).toContain('lab_builtin_led');
    expect(isWorkspaceState([])).toBe(false);
    ws.dispose();
  });

  it('the error sketch explains itself and does nothing', () => {
    const code = blocksErrorSketch('something\nbroke');
    expect(code).toContain('// (something broke)');
    expect(code).toContain('void setup() {\n}');
    expect(code).toContain('void loop() {\n}');
    expect(transpile(code).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

describe('part names in the sketch', () => {
  it('come from the labels, unique and never a reserved word', () => {
    const circuit = circuitBuilder()
      .add('led', { id: 'a', label: 'LED 1' })
      .add('ldr', { id: 'b', label: 'Light sensor 2' })
      .add('led', { id: 'c', label: 'led 1' })
      .add('led', { id: 'd', label: 'Lumière rouge' })
      .add('led', { id: 'e', label: '3' })
      .add('led', { id: 'f', label: 'delay' })
      .build();
    const names = partCodeNames(circuit, RESERVED_WORDS);
    expect(names.get('a')).toEqual({ object: 'led1', constant: 'LED_1' });
    expect(names.get('b')).toEqual({ object: 'lightSensor2', constant: 'LIGHT_SENSOR_2' });
    expect(names.get('c')).toEqual({ object: 'led1_2', constant: 'LED_1_2' });
    expect(names.get('d')).toEqual({ object: 'lumiereRouge', constant: 'LUMIERE_ROUGE' });
    expect(names.get('e')).toEqual({ object: 'part3', constant: 'PART_3' });
    expect(names.get('f')?.object).toBe('delay_2');
  });

  it('a variable called like a part is renamed so the two do not clash', () => {
    const circuit = circuitBuilder().add('led', { id: 'led-1', wires: { sig: 'D8' } }).build();
    const code = sketchOf(
      circuit,
      program({
        variables: [{ name: 'LED_1_PIN', id: 'v' }],
        loop: [b('variables_set', { VAR: { id: 'v' } }, { VALUE: n(3) }), b('lab_led_set', { PART: 'led-1', STATE: 'ON' })],
      }),
    );
    expect(code).toContain('const int LED_1_PIN = 8;');
    expect(code).toMatch(/int LED_1_PIN\d+ = 0;/);
  });
});

// ---------------------------------------------------------------------------
// Sample programs: the sketch, then what it does in the simulator
// ---------------------------------------------------------------------------

describe('sample programs', () => {
  it('blink: an LED and the built-in LED', async () => {
    const circuit = circuitBuilder().add('led', { id: 'led-1', wires: { sig: 'D8' } }).build();
    const code = sketchOf(
      circuit,
      program({
        loop: [
          b('lab_led_set', { PART: 'led-1', STATE: 'ON' }),
          b('lab_builtin_led', { STATE: 'ON' }),
          b('lab_wait_seconds', {}, { SECONDS: n(0.5) }),
          b('lab_led_set', { PART: 'led-1', STATE: 'OFF' }),
          b('lab_builtin_led', { STATE: 'OFF' }),
          b('lab_wait_ms', {}, { MS: n(500) }),
        ],
      }),
    );
    expect(code).toContain('const int LED_1_PIN = 8;  // the S pin of LED 1');
    expect(code).toContain('  pinMode(LED_1_PIN, OUTPUT);\n  pinMode(LED_BUILTIN, OUTPUT);');
    expect(code).toContain('  digitalWrite(LED_1_PIN, HIGH);\n  digitalWrite(LED_BUILTIN, HIGH);\n  delay(500);');
    expect(code).not.toContain('Serial.begin');

    const seen: boolean[] = [];
    const run = await runSketch(code, circuit, {
      stopAfterMs: 2100,
      at: [250, 750, 1250, 1750].map((ms) => [ms, (r) => seen.push(r.state<LedState>('led-1').on)] as [number, (r: Run) => void]),
    });
    expect(seen).toEqual([true, false, true, false]);
    expect(writesTo(run, 13).slice(0, 4)).toEqual([1, 0, 1, 0]);
  });

  it('button and LED: if / else, with and without a pull-down resistor', async () => {
    for (const wiring of ['pulldown', 'none'] as const) {
      const circuit = circuitBuilder()
        .add('led', { id: 'led-1', wires: { sig: 'D8' } })
        .add('button', { id: 'button-1', props: { wiring }, wires: { sig: 'D2' } })
        .build();
      const code = sketchOf(
        circuit,
        program({
          loop: [
            b(
              'controls_if',
              {},
              {
                IF0: v(b('lab_button_pressed', { PART: 'button-1' })),
                DO0: stack([b('lab_led_set', { PART: 'led-1', STATE: 'ON' })]),
                ELSE: stack([b('lab_led_set', { PART: 'led-1', STATE: 'OFF' })]),
              },
              { hasElse: true },
            ),
          ],
        }),
      );
      if (wiring === 'pulldown') {
        expect(code).toContain('pinMode(BUTTON_1_PIN, INPUT);');
        expect(code).toContain('if (digitalRead(BUTTON_1_PIN) == HIGH) {');
      } else {
        expect(code).toContain('pinMode(BUTTON_1_PIN, INPUT_PULLUP);');
        expect(code).toContain('if (digitalRead(BUTTON_1_PIN) == LOW) {');
      }
      const seen: boolean[] = [];
      const look = (r: Run) => seen.push(r.state<LedState>('led-1').on);
      await runSketch(code, circuit, {
        stopAfterMs: 500,
        at: [
          [50, look],
          [100, (r) => control(r, 'button-1', 'pressed', true)],
          [200, look],
          [300, (r) => control(r, 'button-1', 'pressed', false)],
          [400, look],
        ],
      });
      expect(seen, wiring).toEqual([false, true, false]);
    }
  });

  it('potentiometer to servo with map', async () => {
    const circuit = circuitBuilder()
      .add('potentiometer', { id: 'pot-1', wires: { sig: 'A0' } })
      .add('servo', { id: 'servo-1', wires: { sig: 'D9' } })
      .build();
    const mapped = b('lab_map', {}, {
      VALUE: v(b('lab_pot_value', { PART: 'pot-1' })),
      FROM_LOW: n(0),
      FROM_HIGH: n(1023),
      TO_LOW: n(0),
      TO_HIGH: n(180),
    });
    const code = sketchOf(
      circuit,
      program({ loop: [b('lab_servo_angle', { PART: 'servo-1' }, { ANGLE: v(mapped) }), b('lab_wait_ms', {}, { MS: n(20) })] }),
    );
    expect(code).toContain('#include <Servo.h>');
    expect(code).toContain('Servo servo1;');
    expect(code).toContain('servo1.attach(SERVO_1_PIN);');
    expect(code).toContain('servo1.write(map(analogRead(POT_1_PIN), 0, 1023, 0, 180));');

    const targets: number[] = [];
    await runSketch(code, circuit, {
      stopAfterMs: 2000,
      values: { 'pot-1': { position: 1023 } },
      at: [
        [500, (r) => targets.push(r.state<ServoState>('servo-1').angle)],
        [600, (r) => control(r, 'pot-1', 'position', 0)],
        [1900, (r) => targets.push(r.state<ServoState>('servo-1').angle)],
      ],
    });
    expect(targets[0]).toBeCloseTo(180, 0);
    expect(targets[1]).toBeCloseTo(0, 0);
  });

  it('NeoPixel: set all, set one, show', async () => {
    const circuit = circuitBuilder().add('neopixel', { id: 'np-1', props: { count: 8 }, wires: { din: 'D6' } }).build();
    const code = sketchOf(
      circuit,
      program({
        setup: [
          b('lab_neopixel_fill', { PART: 'np-1', COLOUR: 'BLUE' }),
          b('lab_neopixel_pixel', { PART: 'np-1', COLOUR: 'RED' }, { INDEX: n(0) }),
          b('lab_neopixel_show', { PART: 'np-1' }),
        ],
      }),
    );
    expect(code).toContain('#include <Adafruit_NeoPixel.h>');
    expect(code).toContain('Adafruit_NeoPixel neopixel1(8, NEOPIXEL_1_PIN, NEO_GRB + NEO_KHZ800);');
    expect(code).toContain('  neopixel1.begin();\n  neopixel1.show();');
    expect(code).toContain('neopixel1.fill(neopixel1.Color(0, 0, 255));');
    expect(code).toContain('neopixel1.setPixelColor(0, neopixel1.Color(255, 0, 0));');

    const run = await runSketch(code, circuit, { stopAfterMs: 100 });
    const { pixels } = run.state<{ pixels: number[] }>('np-1');
    expect(pixels).toHaveLength(8);
    expect(pixels[0]).toBe(0xff0000);
    expect(pixels.slice(1)).toEqual(new Array(7).fill(0x0000ff));
  });

  it('temperature on the LCD and humidity on the Serial Monitor', async () => {
    const circuit = circuitBuilder()
      .add('dht', { id: 'dht-1', props: { model: 'DHT22' }, wires: { data: 'D5' } })
      .add('lcd-i2c', { id: 'lcd-1', wires: { sda: 'A4', scl: 'A5' } })
      .build();
    const code = sketchOf(
      circuit,
      program({
        setup: [b('lab_lcd_clear', { PART: 'lcd-1' })],
        loop: [
          b('lab_lcd_write', { PART: 'lcd-1' }, { TEXT: v(b('lab_dht_temperature', { PART: 'dht-1' })), COL: n(0), ROW: n(0) }),
          b('lab_println', {}, { VALUE: v(b('lab_dht_humidity', { PART: 'dht-1' })) }),
          b('lab_wait_seconds', {}, { SECONDS: n(2) }),
        ],
      }),
    );
    expect(code).toContain('#include <Wire.h>\n#include <LiquidCrystal_I2C.h>\n#include <DHT.h>');
    expect(code).toContain('DHT dht1(DHT_1_PIN, DHT22);');
    expect(code).toContain('LiquidCrystal_I2C lcd1(0x27, 16, 2);');
    // Start-up lines in circuit order, then the student's own setup blocks after a blank line.
    expect(code).toContain('  Serial.begin(9600);\n  dht1.begin();\n  lcd1.init();\n  lcd1.backlight();\n\n  lcd1.clear();\n}');
    expect(code).toContain('lcd1.setCursor(0, 0);\n  lcd1.print(dht1.readTemperature());');

    const run = await runSketch(code, circuit, { stopAfterMs: 3000, values: { 'dht-1': { temperature: 24, humidity: 55 } } });
    expect(lcdRow(run.state<LcdState>('lcd-1'), 0).trim()).toBe('24.00');
    expect(run.lines[0]).toBe('55.00');
  });

  it('ultrasonic distance printed', async () => {
    const circuit = circuitBuilder().add('ultrasonic', { id: 'us-1', wires: { trig: 'D3', echo: 'D2' } }).build();
    const code = sketchOf(
      circuit,
      program({
        loop: [b('lab_println', {}, { VALUE: v(b('lab_ultrasonic_cm', { PART: 'us-1' })) }), b('lab_wait_ms', {}, { MS: n(200) })],
      }),
    );
    expect(code).toContain('pinMode(ULTRASONIC_1_TRIG, OUTPUT);\n  pinMode(ULTRASONIC_1_ECHO, INPUT);');
    expect(code).toContain('Serial.println(readDistanceCm(ULTRASONIC_1_TRIG, ULTRASONIC_1_ECHO));');
    expect(code.match(/int readDistanceCm\(/g)).toHaveLength(1);
    const run = await runSketch(code, circuit, { stopAfterMs: 500, values: { 'us-1': { distance: 50 } } });
    expect(Number(run.lines[0])).toBeGreaterThanOrEqual(49);
    expect(Number(run.lines[0])).toBeLessThanOrEqual(50);
  });

  it('7-segment counter with a variable, for every kind of display', async () => {
    const loop = [
      b('lab_display_digit', { PART: 'seg-1' }, { DIGIT: v(getVar('c')) }),
      b('lab_wait_seconds', {}, { SECONDS: n(1) }),
      b('math_change', { VAR: { id: 'c' } }, { DELTA: n(1) }),
      b('controls_if', {}, {
        IF0: v(b('logic_compare', { OP: 'GT' }, { A: v(getVar('c')), B: n(9) })),
        DO0: stack([b('variables_set', { VAR: { id: 'c' } }, { VALUE: n(0) })]),
      }),
    ];
    const kinds: PartProps[] = [{}, { common: 'anode' }, { order: 'Q7=a' }, { common: 'anode', order: 'Q7=a' }];
    for (const props of kinds) {
      const circuit = circuitBuilder()
        .add('seven-seg', { id: 'seg-1', props, wires: { data: 'D12', latch: 'D11', clock: 'D10' } })
        .build();
      const code = sketchOf(circuit, program({ variables: [{ name: 'count', id: 'c' }], loop }));
      expect(code).toContain('int count = 0;');
      expect(code).toContain('count += 1;');
      expect(code).toContain('if (count > 9) {');
      const seen: string[] = [];
      await runSketch(code, circuit, {
        stopAfterMs: 11800,
        at: [500, 1500, 2500, 9500, 10500, 11500].map((ms) => [ms, (r) => seen.push(segmentsOf(r.state('seg-1')))] as [number, (r: Run) => void]),
      });
      expect(seen, JSON.stringify(props)).toEqual([0, 1, 2, 9, 0, 1].map((d) => DIGIT_SEGMENTS[d]));
    }
  });

  it('RGB LED colours, common cathode and common anode', async () => {
    for (const common of ['cathode', 'anode'] as const) {
      // The supply leg (− or +) is wired by the builder, as the palette does.
      const circuit = circuitBuilder().add('rgb-led', { id: 'rgb-1', props: { common }, wires: { r: 'D9', g: 'D10', b: 'D11' } }).build();
      const code = sketchOf(
        circuit,
        program({
          loop: [
            b('lab_rgb_colour', { PART: 'rgb-1', COLOUR: 'RED' }),
            b('lab_wait_ms', {}, { MS: n(100) }),
            b('lab_rgb_colour', { PART: 'rgb-1', COLOUR: 'CYAN' }),
            b('lab_wait_ms', {}, { MS: n(100) }),
          ],
        }),
      );
      expect(code).toContain(common === 'cathode' ? 'analogWrite(RGB_LED_1_RED, 255);' : 'analogWrite(RGB_LED_1_RED, 0);');
      const seen: [number, number, number][] = [];
      const look = (r: Run) => {
        const s = r.state<{ r: number; g: number; b: number }>('rgb-1');
        seen.push([s.r, s.g, s.b]);
      };
      await runSketch(code, circuit, { stopAfterMs: 250, at: [[50, look], [150, look]] });
      expect(seen, common).toEqual([
        [255, 0, 0],
        [0, 255, 255],
      ]);
    }
  });

  it('buzzer: a note plays for its time, then stops', async () => {
    const circuit = circuitBuilder().add('buzzer', { id: 'bz-1', props: { kind: 'passive' }, wires: { sig: 'D8' } }).build();
    const code = sketchOf(
      circuit,
      program({
        loop: [
          b('lab_buzzer_note', { PART: 'bz-1', NOTE: 'A4' }, { MS: n(300) }),
          b('lab_buzzer_beep', { PART: 'bz-1' }, { FREQ: n(880), MS: n(200) }),
          b('lab_buzzer_stop', { PART: 'bz-1' }),
          b('lab_wait_ms', {}, { MS: n(500) }),
        ],
      }),
    );
    expect(code).toContain('tone(BUZZER_1_PIN, 440);\n  delay(300);\n  noTone(BUZZER_1_PIN);');
    const seen: (number | null)[] = [];
    const look = (r: Run) => seen.push(r.state<BuzzerState>('bz-1').freq);
    await runSketch(code, circuit, { stopAfterMs: 900, at: [[100, look], [400, look], [700, look]] });
    expect(seen).toEqual([440, 880, null]);
  });

  it('relay with a LOW trigger, and a motor at half speed', async () => {
    const circuit = circuitBuilder()
      .add('relay', { id: 'relay-1', props: { trigger: 'low' }, wires: { in: 'D7' } })
      .add('dc-motor', { id: 'motor-1', wires: { sig: 'D9' } })
      .build();
    const code = sketchOf(
      circuit,
      program({
        setup: [
          b('lab_relay_set', { PART: 'relay-1', STATE: 'ON' }),
          b('lab_motor_speed', { PART: 'motor-1' }, { SPEED: n(128) }),
          b('lab_wait_ms', {}, { MS: n(200) }),
          b('lab_relay_set', { PART: 'relay-1', STATE: 'OFF' }),
          b('lab_motor_set', { PART: 'motor-1', STATE: 'OFF' }),
        ],
      }),
    );
    expect(code).toContain('digitalWrite(RELAY_1_PIN, LOW);');
    expect(code).toContain('analogWrite(MOTOR_1_PIN, 128);');
    const seen: [boolean, number][] = [];
    const look = (r: Run) => seen.push([r.state<{ on: boolean }>('relay-1').on, r.state<MotorState>('motor-1').speed]);
    await runSketch(code, circuit, { stopAfterMs: 400, at: [[100, look], [300, look]] });
    expect(seen[0][0]).toBe(true);
    expect(seen[0][1]).toBeCloseTo(128 / 255, 2);
    expect(seen[1]).toEqual([false, 0]);
  });

  it('inputs: switch, joystick, sensors and the light sensor', async () => {
    const circuit = circuitBuilder()
      .add('slide-switch', { id: 'sw-1', wires: { sig: 'D2' } })
      .add('joystick', { id: 'joy-1', wires: { vrx: 'A0', vry: 'A1', sw: 'D3' } })
      .add('digital-sensor', { id: 'pir-1', props: { activeLevel: 'low' }, wires: { out: 'D4' } })
      .add('analog-sensor', { id: 'gas-1', wires: { out: 'A2' } })
      .add('ldr', { id: 'ldr-1', props: { direction: 'brighter-lower' }, wires: { sig: 'A3' } })
      .build();
    const line = (value: Json): Json => b('lab_println', {}, { VALUE: v(value) });
    const code = sketchOf(
      circuit,
      program({
        loop: [
          line(b('lab_switch_on', { PART: 'sw-1' })),
          line(b('lab_joystick_x', { PART: 'joy-1' })),
          line(b('lab_joystick_y', { PART: 'joy-1' })),
          line(b('lab_joystick_pressed', { PART: 'joy-1' })),
          line(b('lab_dsensor_active', { PART: 'pir-1' })),
          line(b('lab_asensor_value', { PART: 'gas-1' })),
          line(b('lab_ldr_light', { PART: 'ldr-1' })),
          b('lab_wait_seconds', {}, { SECONDS: n(10) }),
        ],
      }),
    );
    expect(code).toContain('pinMode(JOYSTICK_1_BUTTON, INPUT_PULLUP);');
    expect(code).toContain('Serial.println(digitalRead(SENSOR_1_PIN) == LOW);');
    expect(code).toContain('Serial.println(1023 - analogRead(LIGHT_SENSOR_1_PIN));');
    const run = await runSketch(code, circuit, {
      stopAfterMs: 500,
      values: {
        'sw-1': { on: true },
        'joy-1': { x: 1023, y: 0, pressed: true },
        'pir-1': { active: true },
        'gas-1': { level: 700 },
        'ldr-1': { light: 100 },
      },
    });
    expect(run.lines.slice(0, 6)).toEqual(['1', '1023', '0', '1', '1', '700']);
    expect(Number(run.lines[6])).toBeGreaterThan(900);
  });

  it('pins blocks: digitalWrite, analogWrite, digitalRead and analogRead by number', async () => {
    const circuit = circuitBuilder()
      .add('led', { id: 'led-1', wires: { sig: 'D9' } })
      .add('potentiometer', { id: 'pot-1', wires: { sig: 'A0' } })
      .add('button', { id: 'button-1', props: { wiring: 'none' }, wires: { sig: 'D2' } })
      .build();
    const code = sketchOf(
      circuit,
      program({
        setup: [b('lab_pin_write', { PIN: '13', LEVEL: 'HIGH' }), b('lab_analog_write', { PIN: '9' }, { VALUE: n(64) })],
        loop: [
          b('lab_println', {}, { VALUE: v(b('lab_analog_read', { PIN: 'A0' })) }),
          b('lab_println', {}, { VALUE: v(b('lab_pin_read', { PIN: '2' })) }),
          b('lab_wait_seconds', {}, { SECONDS: n(10) }),
        ],
      }),
    );
    expect(code).toContain('pinMode(13, OUTPUT);');
    expect(code).toContain('pinMode(9, OUTPUT);');
    // The button on pin 2 has no resistor: the lab reads it with the pull-up it needs.
    expect(code).toContain('pinMode(2, INPUT_PULLUP);');
    expect(code).not.toContain('pinMode(A0');
    const run = await runSketch(code, circuit, { stopAfterMs: 300, values: { 'pot-1': { position: 300 } } });
    expect(run.lines.slice(0, 2)).toEqual(['300', '1']);
    expect(run.state<LedState>('led-1').brightness).toBeCloseTo(64 / 255, 2);
  });
});

// ---------------------------------------------------------------------------
// Parts that are gone, not wired, or wired the wrong way
// ---------------------------------------------------------------------------

describe('a block whose part cannot be used', () => {
  const led = (partId: string) => b('lab_led_set', { PART: partId, STATE: 'ON' });

  it('writes a comment instead of code when the part is gone, and the block says why', () => {
    const circuit = circuitBuilder().add('led', { id: 'led-2', label: 'LED 2', wires: { sig: 'D8' } }).build();
    const state = program({ loop: [led('led-1')] });
    const code = sketchOf(circuit, state);
    expect(code).toContain('// The LED this block used is not in the circuit any more. Choose another one, or add an LED.');
    expect(code).not.toContain('digitalWrite');
    expect(code).not.toContain('LED_2_PIN');
    const ws = workspaceOf(state, circuit);
    const ledBlock = ws.getAllBlocks(false).find((block) => block.type === 'lab_led_set');
    expect(ledBlock?.getFieldValue('PART')).toBe('led-1');
    expect(blockProblems(ws, circuit).get(ledBlock?.id ?? '')).toMatch(/not in the circuit any more/);
    ws.dispose();
  });

  it('says what to connect when the part is not wired, or wired straight to 5V', () => {
    const unwired = circuitBuilder().add('led', { id: 'led-1' }).build();
    expect(sketchOf(unwired, program({ loop: [led('led-1')] }))).toContain(
      '// LED 1 is not ready yet. S is not connected. Wire it to a numbered pin.',
    );
    const onFive = circuitBuilder().add('led', { id: 'led-1', wires: { sig: '5V' } }).build();
    expect(sketchOf(onFive, program({ loop: [led('led-1')] }))).toContain(
      '// LED 1 is wired to 5V, so the Arduino cannot switch it. Move its S wire to a numbered pin.',
    );
  });

  it('asks for a part when the circuit has none of that kind', () => {
    const empty: Circuit = { board: 'uno', parts: [], wires: [] };
    expect(sketchOf(empty, program({ loop: [led(NO_PART)] }))).toContain('// Add an LED to the circuit, then choose it in this block.');
  });

  it('a value block puts its comment in front of the statement and gives a harmless value', () => {
    const circuit = circuitBuilder()
      .add('button', { id: 'button-1' })
      .add('led', { id: 'led-1', wires: { sig: 'D8' } })
      .add('joystick', { id: 'joy-1', wires: { vrx: 'A0', vry: 'A1' } })
      .build();
    const code = sketchOf(
      circuit,
      program({
        loop: [
          b('controls_if', {}, { IF0: v(b('lab_button_pressed', { PART: 'button-1' })), DO0: stack([led('led-1')]) }),
          b('lab_println', {}, { VALUE: v(b('lab_joystick_pressed', { PART: 'joy-1' })) }),
        ],
      }),
    );
    expect(code).toContain('  // Button 1 is not ready yet. S is not connected. Wire it to a numbered pin.\n  if (false) {\n    digitalWrite(LED_1_PIN, HIGH);\n  }');
    expect(code).toContain('  // Joystick 1: SW is not connected. Wire it to a numbered pin so this block can use it.\n  Serial.println(false);');
  });

  it('warns, but still writes the code, when brightness is asked of a pin without ~', () => {
    const circuit = circuitBuilder().add('led', { id: 'led-1', wires: { sig: 'D8' } }).build();
    const state = program({ loop: [b('lab_led_brightness', { PART: 'led-1' }, { VALUE: n(100) })] });
    expect(sketchOf(circuit, state)).toContain('analogWrite(LED_1_PIN, 100);');
    const ws = workspaceOf(state, circuit);
    const problems = [...blockProblems(ws, circuit).values()];
    expect(problems).toEqual([expect.stringMatching(/^Pin 8 has no ~, so LED 1 can only be fully on or off/)]);
    ws.dispose();
  });
});

// ---------------------------------------------------------------------------
// The part drop-down
// ---------------------------------------------------------------------------

describe('the part drop-down', () => {
  const twoLeds = () =>
    circuitBuilder()
      .add('led', { id: 'led-1', wires: { sig: 'D8' } })
      .add('led', { id: 'led-2', wires: { sig: 'D9' } })
      .add('button', { id: 'button-1', wires: { sig: 'D2' } })
      .build();

  it('offers the parts of its kind by label, and keeps a part that is gone', () => {
    setBlocksCircuit(twoLeds());
    expect(partMenu('led', 'led-1')).toEqual([
      ['LED 1', 'led-1'],
      ['LED 2', 'led-2'],
    ]);
    expect(partMenu('led', 'led-9')).toEqual([
      ['LED 1', 'led-1'],
      ['LED 2', 'led-2'],
      ['LED (removed)', 'led-9'],
    ]);
    expect(partMenu('servo', null)).toEqual([['no servo yet', NO_PART]]);
  });

  it('a block dragged out takes the first part of its kind, or none', () => {
    setBlocksCircuit(twoLeds());
    const ws = new Blockly.Workspace();
    expect(ws.newBlock('lab_led_set').getFieldValue('PART')).toBe('led-1');
    expect(ws.newBlock('lab_servo_angle').getFieldValue('PART')).toBe(NO_PART);
    ws.dispose();
  });

  it('syncPartFields fills empty drop-downs, keeps choices, and redraws labels', () => {
    const circuit = twoLeds();
    const state = program({
      loop: [
        b('lab_led_set', { PART: NO_PART, STATE: 'ON' }),
        b('lab_led_set', { PART: 'led-2', STATE: 'ON' }),
        b('lab_led_set', { PART: 'led-7', STATE: 'ON' }),
      ],
    });
    const ws = workspaceOf(state, { board: 'uno', parts: [], wires: [] });
    const fields = () => ws.getAllBlocks(true).filter((block) => block.type === 'lab_led_set').map((block) => block.getField('PART'));
    expect(fields().map((f) => f?.getValue())).toEqual([NO_PART, 'led-2', 'led-7']);
    expect(fields().map((f) => f?.getText())).toEqual(['no LED yet', 'LED (removed)', 'LED (removed)']);

    expect(syncPartFields(ws, circuit)).toBe(true);
    expect(fields().map((f) => f?.getValue())).toEqual(['led-1', 'led-2', 'led-7']);
    expect(fields().map((f) => f?.getText())).toEqual(['LED 1', 'LED 2', 'LED (removed)']);

    const renamed: Circuit = { ...circuit, parts: circuit.parts.map((p) => (p.id === 'led-2' ? { ...p, label: 'Red light' } : p)) };
    expect(syncPartFields(ws, renamed)).toBe(false);
    expect(fields().map((f) => f?.getText())).toEqual(['LED 1', 'Red light', 'LED (removed)']);
    // The generated names follow the new label.
    expect(workspaceToArduino(ws, renamed)).toContain('const int RED_LIGHT_PIN = 9;');
    ws.dispose();
  });

  it('survives a save and a load with its part', () => {
    const circuit = twoLeds();
    const ws = workspaceOf(program({ loop: [b('lab_led_set', { PART: 'led-2', STATE: 'OFF' })] }), circuit);
    const saved = Blockly.serialization.workspaces.save(ws);
    ws.dispose();
    const again = workspaceOf(saved, circuit);
    expect(workspaceToArduino(again, circuit)).toContain('digitalWrite(LED_2_PIN, LOW);');
    again.dispose();
  });
});

// ---------------------------------------------------------------------------
// Generator rules
// ---------------------------------------------------------------------------

describe('generator rules', () => {
  it('only includes what the blocks use', () => {
    const circuit = circuitBuilder()
      .add('lcd-i2c', { id: 'lcd-1', wires: { sda: 'A4', scl: 'A5' } })
      .add('servo', { id: 'servo-1', wires: { sig: 'D9' } })
      .add('led', { id: 'led-1', wires: { sig: 'D8' } })
      .build();
    const code = sketchOf(circuit, program({ loop: [b('lab_led_set', { PART: 'led-1', STATE: 'ON' })] }));
    expect(code).not.toContain('#include');
    expect(code).not.toContain('Servo');
    expect(code).not.toContain('lcd1');
    expect(code).not.toContain('SERVO_1_PIN');
  });

  it('types variables: int, long for millis, float, String and bool', () => {
    const state = program({
      variables: ['i', 'l', 'f', 's', 'q'].map((id) => ({ name: `v${id}`, id })),
      loop: [
        b('variables_set', { VAR: { id: 'i' } }, { VALUE: n(3) }),
        b('variables_set', { VAR: { id: 'l' } }, { VALUE: v(b('lab_millis')) }),
        b('variables_set', { VAR: { id: 'f' } }, { VALUE: v(b('math_arithmetic', { OP: 'DIVIDE' }, { A: n(1), B: n(3) })) }),
        b('variables_set', { VAR: { id: 's' } }, { VALUE: t('hi') }),
        b('variables_set', { VAR: { id: 'q' } }, { VALUE: v(b('logic_boolean', { BOOL: 'TRUE' })) }),
      ],
    });
    const code = sketchOf({ board: 'uno', parts: [], wires: [] }, state);
    expect(code).toContain('int vi = 0;\nlong vl = 0;\nfloat vf = 0.0;\nString vs = "";\nbool vq = false;');
    const ws = workspaceOf(state);
    expect(inferTypes(ws).variables.get('l')).toBe('long');
    ws.dispose();
  });

  it('a temperature in a variable makes it a float', () => {
    const circuit = circuitBuilder().add('dht', { id: 'dht-1', wires: { data: 'D5' } }).build();
    const code = sketchOf(
      circuit,
      program({
        variables: [{ name: 'temp', id: 't' }],
        loop: [b('variables_set', { VAR: { id: 't' } }, { VALUE: v(b('lab_dht_temperature', { PART: 'dht-1' })) })],
      }),
    );
    expect(code).toContain('float temp = 0.0;');
    expect(code).toContain('DHT dht1(DHT_1_PIN, DHT11);');
  });

  it('ignores loose blocks and warns about them', () => {
    const circuit = circuitBuilder().add('led', { id: 'led-1', wires: { sig: 'D8' } }).build();
    const state = program({ extra: [b('lab_led_set', { PART: 'led-1', STATE: 'ON' })] });
    const code = sketchOf(circuit, state);
    expect(code).not.toContain('digitalWrite');
    const ws = workspaceOf(state, circuit);
    expect([...blockProblems(ws, circuit).values()]).toEqual([LOOSE_BLOCK_WARNING]);
    ws.dispose();
  });

  it('functions with a parameter, nested repeats and the seconds wait', () => {
    const circuit = circuitBuilder().add('led', { id: 'led-1', wires: { sig: 'D8' } }).build();
    const definition = {
      type: 'procedures_defnoreturn',
      fields: { NAME: 'flash' },
      extraState: { params: [{ name: 'times', id: 'p' }] },
      inputs: {
        STACK: stack([
          b('controls_repeat_ext', {}, {
            TIMES: v(getVar('p')),
            DO: stack([
              b('controls_repeat_ext', {}, { TIMES: n(2), DO: stack([b('lab_led_set', { PART: 'led-1', STATE: 'ON' })]) }),
              b('lab_wait_seconds', {}, { SECONDS: v(getVar('p')) }),
            ]),
          }),
        ]),
      },
    };
    const call = { type: 'procedures_callnoreturn', extraState: { name: 'flash', params: ['times'] }, inputs: { ARG0: n(3) } };
    const code = sketchOf(
      circuit,
      program({ variables: [{ name: 'times', id: 'p' }], loop: [call], extra: [definition] }),
    );
    expect(code).toContain('void flash(int times) {');
    expect(code).toContain('for (int i = 0; i < times; i++) {');
    expect(code).toContain('for (int j = 0; j < 2; j++) {');
    expect(code).toContain('delay(times * 1000);');
    expect(code).toContain('flash(3);');
    expect(code).not.toMatch(/^int times/m);
  });
});

// ---------------------------------------------------------------------------
// The editor component
// ---------------------------------------------------------------------------

describe('BlocksEditor', () => {
  const circuit: Circuit = { board: 'uno', parts: [], wires: [] };

  it('renders only its container on the server: Blockly waits for the browser', () => {
    const html = renderToStaticMarkup(
      createElement(BlocksEditor, { circuit, workspace: undefined, onChange: () => {}, className: 'flex-1' }),
    );
    expect(html).toContain('Loading blocks');
    expect(html).toContain('flex-1');
    expect(html).not.toContain('blockly');
  });

  it('reloads only a workspace it did not report itself', () => {
    const mine = {};
    const theirs = {};
    const isMine = (value: unknown) => value === mine;
    expect(workspaceToLoad(mine, isMine, null)).toBe(false);
    expect(workspaceToLoad(theirs, isMine, null)).toBe(true);
    expect(workspaceToLoad(theirs, isMine, theirs)).toBe(false);
    expect(workspaceToLoad(undefined, isMine, theirs)).toBe(true);
    expect(workspaceToLoad(undefined, isMine, undefined)).toBe(false);
  });
});
