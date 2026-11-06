/**
 * The shell of the Arduino Lab screen without a browser: the project reducer
 * and its history, where new parts go, reading projects back from storage or
 * a file, and the small pure helpers behind the top bar, the inspector and
 * the output panels.
 *
 * Part types, terminal ids, prop keys and control keys are the ones
 * docs/ARDUINO_LAB.md §5 fixes.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '@/lib/auth/AuthProvider';
import ArduinoLab from '@/components/arduino-lab/ArduinoLab';
import ExamplesMenu from '@/components/arduino-lab/ExamplesMenu';
import Inspector from '@/components/arduino-lab/Inspector';
import Palette from '@/components/arduino-lab/Palette';
import TopBar from '@/components/arduino-lab/TopBar';
import { badgeText, formatRunTime, plural } from '@/components/arduino-lab/shell/format';
import { CATEGORY_TITLES, groupTiles, paletteTiles, searchTiles } from '@/components/arduino-lab/shell/tiles';
import { PART_MODULES, defaultProps, partModule } from '@/lib/arduino-lab/circuit/catalog';
import { checkCircuit } from '@/lib/arduino-lab/circuit/build';
import { UNO_HEADER_PINS } from '@/lib/arduino-lab/circuit/uno';
import type { Circuit, Part, Wire } from '@/lib/arduino-lab/circuit/types';
import { BLANK_SKETCH, PROJECT_VERSION, blankProject, type LabProject } from '@/lib/arduino-lab/project';
import { EXAMPLES } from '@/lib/arduino-lab/examples';
import { blankPreset, zero1Preset } from '@/lib/arduino-lab/circuit/presets';
import {
  HISTORY_LIMIT,
  countIssues,
  initialState,
  issuesOf,
  labReducer,
  projectFromCircuit,
  selectCanRedo,
  selectCanUndo,
  selectIssues,
  selectPartLabels,
  selectSelectedPart,
  selectSelectedWire,
  type LabAction,
  type LabState,
} from '@/components/arduino-lab/store';
import {
  DEFAULT_PREFS,
  MAX_CODE_CHARS,
  MAX_PARTS,
  MAX_PROJECT_BYTES,
  PREF_LIMITS,
  autosaveKey,
  loadAutosave,
  loadPrefs,
  parsePrefs,
  parseProject,
  parseProjectText,
  projectFileName,
  readProjectFile,
  saveAutosave,
  savePrefs,
  serializeProject,
  type KeyValueStore,
} from '@/components/arduino-lab/persistence';
import { BOARD_RECT, findFreeSpot, footprint, overlaps, partFootprint } from '@/components/arduino-lab/shell/placement';
import { CONSOLE_LIMIT, OutputBuffer, SERIAL_LIMIT, appendMessages, appendSerial } from '@/components/arduino-lab/shell/buffers';
import { shortcutFor, type KeyPress } from '@/components/arduino-lab/shell/shortcuts';
import { holeName, offersPin, pinGroups, pinUsers, wireWords } from '@/components/arduino-lab/shell/pins';
import { cleanText, coerceControl, coerceProp, freeId, freeLabel, uniqueLabel } from '@/components/arduino-lab/shell/model';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Run actions one after the other. */
function run(state: LabState, ...actions: LabAction[]): LabState {
  return actions.reduce(labReducer, state);
}

const start = (): LabState => initialState(blankProject());

/** Add a part and return the new state together with the part. */
function add(state: LabState, partType: string, variant?: string): { state: LabState; part: Part } {
  const next = labReducer(state, { type: 'addPart', partType, variant });
  const part = next.project.circuit.parts[next.project.circuit.parts.length - 1];
  return { state: next, part };
}

const wiresOf = (state: LabState, partId: string): Wire[] => state.project.circuit.wires.filter((w) => w.part === partId);
const wireOn = (state: LabState, partId: string, terminal: string): Wire | undefined =>
  state.project.circuit.wires.find((w) => w.part === partId && w.terminal === terminal);
const partById = (state: LabState, partId: string): Part | undefined => state.project.circuit.parts.find((p) => p.id === partId);

function expectUnique(values: readonly string[]): void {
  expect(new Set(values).size).toBe(values.length);
}

/** Every invariant a circuit in the store must keep. */
function expectSound(circuit: Circuit): void {
  expectUnique(circuit.parts.map((p) => p.id));
  expectUnique(circuit.parts.map((p) => p.label));
  expectUnique(circuit.wires.map((w) => w.id));
  expectUnique(circuit.wires.map((w) => `${w.part}/${w.terminal}`));
  const holes = new Set(UNO_HEADER_PINS.filter((p) => p.net !== null).map((p) => p.id));
  for (const wire of circuit.wires) {
    const part = circuit.parts.find((p) => p.id === wire.part);
    expect(part, `wire ${wire.id} belongs to a part`).toBeDefined();
    const def = partModule(part!.type)!.def;
    const terminals = def.terminals({ ...defaultProps(def), ...part!.props }).map((t) => t.id);
    expect(terminals).toContain(wire.terminal);
    expect(holes.has(wire.pin), `wire ${wire.id} ends on a wirable hole`).toBe(true);
  }
}

/** A storage stand-in. */
function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

/** A valid stored project to damage in tests. */
function storedProject(): Record<string, unknown> {
  return {
    version: 1,
    name: 'Traffic light',
    mode: 'code',
    code: 'void setup() {}\nvoid loop() {}\n',
    circuit: {
      board: 'uno',
      parts: [
        { id: 'led-1', type: 'led', label: 'Red', x: 20, y: -150, props: { color: 'red' } },
        { id: 'pot-1', type: 'potentiometer', label: 'Pot 1', x: 120, y: -160, props: {} },
        { id: 'btn-1', type: 'button', label: 'Button 1', x: 220, y: -160, props: { wiring: 'none', color: 'blue' } },
      ],
      wires: [
        { id: 'w1', part: 'led-1', terminal: 'sig', pin: 'D13' },
        { id: 'w2', part: 'led-1', terminal: 'gnd', pin: 'GND.1', color: '#16A34A' },
        { id: 'w3', part: 'pot-1', terminal: 'sig', pin: 'A0' },
        { id: 'w4', part: 'btn-1', terminal: 'sig', pin: 'D2' },
      ],
    },
    values: { 'pot-1': { position: 800 } },
    updatedAt: '2026-01-02T03:04:05.000Z',
  };
}

const press = (key: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

// ---------------------------------------------------------------------------
// The catalogue these tests are written against
// ---------------------------------------------------------------------------

describe('part catalogue (docs §5)', () => {
  it('has the part types the shell tests use', () => {
    const types = PART_MODULES.map((m) => m.def.type);
    for (const type of ['led', 'rgb-led', 'button', 'potentiometer', 'servo', 'lcd-i2c', 'digital-sensor', 'dht']) {
      expect(types, `part type '${type}'`).toContain(type);
    }
  });
});

// ---------------------------------------------------------------------------
// Adding parts
// ---------------------------------------------------------------------------

describe('store: adding parts', () => {
  it('gives a new part an id, a label, its default settings and control positions, and selects it', () => {
    const { state, part } = add(start(), 'led');
    expect(state.project.circuit.parts).toHaveLength(1);
    expect(part.type).toBe('led');
    expect(part.label).toBe('LED 1');
    expect(part.props).toEqual({ color: 'red' });
    expect(state.selection).toEqual({ kind: 'part', id: part.id });
    expect(state.unsaved).toBe(true);
    expect(state.fitNonce).toBe(1);

    const pot = add(state, 'potentiometer');
    expect(pot.part.label).toBe('Pot 1');
    expect(pot.state.project.values[pot.part.id]).toEqual({ position: 512 });
  });

  it('wires every supply terminal of a new part: power to 5V, ground to GND', () => {
    const led = add(start(), 'led');
    expect(wiresOf(led.state, led.part.id).map((w) => [w.terminal, w.pin])).toEqual([['gnd', 'GND.1']]);

    const servo = add(led.state, 'servo');
    const wires = wiresOf(servo.state, servo.part.id);
    expect(wires.map((w) => [w.terminal, w.pin]).sort()).toEqual([
      ['gnd', 'GND.1'],
      ['vcc', '5V'],
    ]);
    // The signal terminal is left for the student.
    expect(wireOn(servo.state, servo.part.id, 'sig')).toBeUndefined();

    const lcd = add(servo.state, 'lcd-i2c');
    expect(wiresOf(lcd.state, lcd.part.id).map((w) => w.terminal).sort()).toEqual(['gnd', 'vcc']);
    expectSound(lcd.state.project.circuit);
  });

  it('wires the supply pins of every part type in the catalogue', () => {
    let state = start();
    for (const partMod of PART_MODULES) {
      const added = add(state, partMod.def.type);
      state = added.state;
      const terminals = partMod.def.terminals(defaultProps(partMod.def));
      for (const t of terminals) {
        const wire = wireOn(state, added.part.id, t.id);
        if (t.need === 'power') expect(wire?.pin, `${partMod.def.type}.${t.id}`).toBe('5V');
        else if (t.need === 'ground') expect(wire?.pin, `${partMod.def.type}.${t.id}`).toBe('GND.1');
        else expect(wire, `${partMod.def.type}.${t.id}`).toBeUndefined();
      }
      // With its supply wired, nothing complains about power or ground.
      const supplyIssues = checkCircuit(state.project.circuit).filter(
        (i) => i.partId === added.part.id && terminals.some((t) => t.id === i.terminal && (t.need === 'power' || t.need === 'ground')),
      );
      expect(supplyIssues).toEqual([]);
    }
    expect(state.project.circuit.parts).toHaveLength(PART_MODULES.length);
    expectSound(state.project.circuit);
  });

  it('makes a part from a palette variant: its settings on top of the defaults, its own label prefix', () => {
    const def = partModule('digital-sensor')!.def;
    const variant = def.variants!.find((v) => v.props.kind === 'tilt') ?? def.variants![1];
    const { state, part } = add(start(), 'digital-sensor', variant.name);
    expect(part.type).toBe('digital-sensor');
    expect(part.props).toEqual({ ...defaultProps(def), ...variant.props });
    expect(part.label).toBe(`${variant.labelPrefix} 1`);

    const second = add(state, 'digital-sensor', variant.name);
    expect(second.part.label).toBe(`${variant.labelPrefix} 2`);

    // A variant name the type does not have gives the plain type.
    const plain = add(second.state, 'digital-sensor', 'No such tile');
    expect(plain.part.props).toEqual(defaultProps(def));
    expect(plain.part.label).toBe(`${def.labelPrefix} 1`);
  });

  it('ignores a part type it does not know', () => {
    const state = start();
    expect(labReducer(state, { type: 'addPart', partType: 'flux-capacitor' })).toBe(state);
  });

  it('keeps ids and labels unique after deletes, reusing the lowest free number', () => {
    let state = start();
    const a = add(state, 'led');
    const b = add(a.state, 'led');
    const c = add(b.state, 'led');
    expect([a.part.label, b.part.label, c.part.label]).toEqual(['LED 1', 'LED 2', 'LED 3']);

    state = labReducer(c.state, { type: 'deletePart', partId: b.part.id });
    const d = add(state, 'led');
    expect(d.part.label).toBe('LED 2');
    const e = add(d.state, 'led');
    expect(e.part.label).toBe('LED 4');
    expectSound(e.state.project.circuit);

    // Delete everything and start again: numbering starts at 1 and nothing collides.
    state = e.state;
    for (const part of [...state.project.circuit.parts]) state = labReducer(state, { type: 'deletePart', partId: part.id });
    expect(state.project.circuit.parts).toHaveLength(0);
    expect(state.project.circuit.wires).toHaveLength(0);
    const again = add(state, 'led');
    expect(again.part.label).toBe('LED 1');
    expectSound(again.state.project.circuit);
  });

  it('never reuses a label a student gave to another part', () => {
    const a = add(start(), 'led');
    const renamed = labReducer(a.state, { type: 'renamePart', partId: a.part.id, label: 'LED 2' });
    const b = add(renamed, 'led');
    expect(b.part.label).toBe('LED 1');
    const c = add(b.state, 'led');
    expect(c.part.label).toBe('LED 3');
  });
});

// ---------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------

describe('store: where new parts go', () => {
  it('never puts a new part on top of another part or of the board', () => {
    let state = start();
    const types = PART_MODULES.map((m) => m.def.type);
    for (let i = 0; i < 40; i++) state = add(state, types[i % types.length]).state;

    const parts = state.project.circuit.parts;
    expect(parts).toHaveLength(40);
    const boxes = parts.map(partFootprint);
    for (let i = 0; i < boxes.length; i++) {
      expect(overlaps(boxes[i], BOARD_RECT), `${parts[i].label} on the board`).toBe(false);
      // Rows are above the board.
      expect(boxes[i].y + boxes[i].h).toBeLessThan(0);
      for (let j = i + 1; j < boxes.length; j++) {
        expect(overlaps(boxes[i], boxes[j]), `${parts[i].label} on ${parts[j].label}`).toBe(false);
      }
    }
  });

  it('fills the row nearest the board from the left, then starts a row above', () => {
    const a = add(start(), 'led');
    const b = add(a.state, 'led');
    expect(b.part.y).toBe(a.part.y);
    expect(b.part.x).toBeGreaterThan(a.part.x);

    let state = b.state;
    for (let i = 0; i < 12; i++) state = add(state, 'lcd-i2c').state;
    const ys = new Set(state.project.circuit.parts.map((p) => p.y));
    expect(ys.size).toBeGreaterThan(1);
  });

  it('uses the gap a deleted part leaves', () => {
    const a = add(start(), 'led');
    const b = add(a.state, 'led');
    const c = add(b.state, 'led');
    const state = labReducer(c.state, { type: 'deletePart', partId: b.part.id });
    const d = add(state, 'led');
    expect({ x: d.part.x, y: d.part.y }).toEqual({ x: b.part.x, y: b.part.y });
  });

  it('avoids parts a student moved somewhere else, also below or on the row line', () => {
    const def = partModule('led')!.def;
    const a = add(start(), 'led');
    // Drag the first LED to where the next one would go.
    const next = findFreeSpot(a.state.project.circuit, def, 'LED 2');
    const moved = labReducer(a.state, { type: 'movePart', partId: a.part.id, x: next.x + 6, y: next.y - 4 });
    const b = add(moved, 'led');
    expect(overlaps(partFootprint(partById(b.state, a.part.id)!), partFootprint(b.part))).toBe(false);
  });

  it('measures a footprint that includes the name above and the pins below the body', () => {
    const def = partModule('led')!.def;
    const box = footprint(def, 100, -200, 'LED 1');
    expect(box.y).toBeLessThan(-200);
    expect(box.y + box.h).toBeGreaterThan(-200 + def.size.h);
    expect(box.x).toBeLessThanOrEqual(100);
    expect(box.x + box.w).toBeGreaterThanOrEqual(100 + def.size.w);
  });
});

// ---------------------------------------------------------------------------
// Editing the circuit
// ---------------------------------------------------------------------------

describe('store: moving, renaming, deleting', () => {
  it('moves a part to whole pixels inside the canvas limits', () => {
    const { state, part } = add(start(), 'led');
    const moved = labReducer(state, { type: 'movePart', partId: part.id, x: 123.6, y: -77.2 });
    expect(partById(moved, part.id)).toMatchObject({ x: 124, y: -77 });

    const far = labReducer(moved, { type: 'movePart', partId: part.id, x: 1e9, y: -1e9 });
    const p = partById(far, part.id)!;
    expect(Math.abs(p.x)).toBeLessThanOrEqual(4000);
    expect(Math.abs(p.y)).toBeLessThanOrEqual(4000);

    expect(labReducer(far, { type: 'movePart', partId: part.id, x: Number.NaN, y: 0 })).toBe(far);
    expect(labReducer(far, { type: 'movePart', partId: 'nobody', x: 1, y: 1 })).toBe(far);
    // Dropping a part where it already is is not an edit.
    expect(labReducer(moved, { type: 'movePart', partId: part.id, x: 124, y: -77 })).toBe(moved);
  });

  it('renames a part, tidies the name and keeps labels unique', () => {
    const a = add(start(), 'led');
    const b = add(a.state, 'led');
    let state = labReducer(b.state, { type: 'renamePart', partId: a.part.id, label: '  Front\n light  ' });
    expect(partById(state, a.part.id)!.label).toBe('Front light');

    state = labReducer(state, { type: 'renamePart', partId: b.part.id, label: 'Front light' });
    expect(partById(state, b.part.id)!.label).toBe('Front light 2');

    const long = labReducer(state, { type: 'renamePart', partId: a.part.id, label: 'x'.repeat(500) });
    expect(partById(long, a.part.id)!.label.length).toBeLessThanOrEqual(32);

    expect(labReducer(state, { type: 'renamePart', partId: a.part.id, label: '   ' })).toBe(state);
    expect(labReducer(state, { type: 'renamePart', partId: a.part.id, label: 'Front light' })).toBe(state);
  });

  it('deleting a part removes its wires and its control values, and nothing else', () => {
    const pot = add(start(), 'potentiometer');
    const led = add(pot.state, 'led');
    let state = run(
      led.state,
      { type: 'connect', partId: pot.part.id, terminal: 'sig', pin: 'A0' },
      { type: 'connect', partId: led.part.id, terminal: 'sig', pin: 'D9' },
      { type: 'setControl', partId: pot.part.id, key: 'position', value: 900 },
      { type: 'select', selection: { kind: 'part', id: pot.part.id } },
    );
    expect(wiresOf(state, pot.part.id)).toHaveLength(3);
    const ledWires = wiresOf(state, led.part.id);

    state = labReducer(state, { type: 'deletePart', partId: pot.part.id });
    expect(partById(state, pot.part.id)).toBeUndefined();
    expect(wiresOf(state, pot.part.id)).toEqual([]);
    expect(state.project.values).not.toHaveProperty(pot.part.id);
    expect(state.selection).toBeNull();
    expect(wiresOf(state, led.part.id)).toEqual(ledWires);
    expect(partById(state, led.part.id)).toBeDefined();
    expectSound(state.project.circuit);

    expect(labReducer(state, { type: 'deletePart', partId: pot.part.id })).toBe(state);
  });

  it('deletes what is selected: a part with its wires, or just one wire', () => {
    const led = add(start(), 'led');
    let state = labReducer(led.state, { type: 'connect', partId: led.part.id, terminal: 'sig', pin: 'D13' });
    const wire = wireOn(state, led.part.id, 'sig')!;

    state = labReducer(state, { type: 'select', selection: { kind: 'wire', id: wire.id } });
    expect(selectSelectedWire(state)).toEqual(wire);
    expect(selectSelectedPart(state)).toBeNull();
    const withoutWire = labReducer(state, { type: 'deleteSelection' });
    expect(wireOn(withoutWire, led.part.id, 'sig')).toBeUndefined();
    expect(partById(withoutWire, led.part.id)).toBeDefined();
    expect(withoutWire.selection).toBeNull();

    state = labReducer(state, { type: 'select', selection: { kind: 'part', id: led.part.id } });
    expect(selectSelectedPart(state)?.id).toBe(led.part.id);
    const withoutPart = labReducer(state, { type: 'deleteSelection' });
    expect(withoutPart.project.circuit).toEqual({ board: 'uno', parts: [], wires: [] });

    const nothing = labReducer(withoutPart, { type: 'select', selection: null });
    expect(labReducer(nothing, { type: 'deleteSelection' })).toBe(nothing);
  });

  it('deleting a wire leaves a selected part selected', () => {
    const led = add(start(), 'led');
    const gnd = wireOn(led.state, led.part.id, 'gnd')!;
    const state = labReducer(led.state, { type: 'deleteWire', wireId: gnd.id });
    expect(state.project.circuit.wires).toEqual([]);
    expect(state.selection).toEqual({ kind: 'part', id: led.part.id });
    expect(labReducer(state, { type: 'deleteWire', wireId: gnd.id })).toBe(state);
  });

  it('selects only what exists', () => {
    const led = add(start(), 'led');
    const state = labReducer(led.state, { type: 'select', selection: { kind: 'part', id: 'ghost' } });
    expect(state.selection).toBeNull();
    const wire = labReducer(state, { type: 'select', selection: { kind: 'wire', id: 'ghost' } });
    expect(wire.selection).toBeNull();
    // Selecting what is already selected changes nothing.
    const selected = labReducer(state, { type: 'select', selection: { kind: 'part', id: led.part.id } });
    expect(labReducer(selected, { type: 'select', selection: { kind: 'part', id: led.part.id } })).toBe(selected);
  });
});

describe('store: wires', () => {
  it('connects a terminal to a hole', () => {
    const led = add(start(), 'led');
    const state = labReducer(led.state, { type: 'connect', partId: led.part.id, terminal: 'sig', pin: 'D13' });
    expect(wireOn(state, led.part.id, 'sig')).toMatchObject({ part: led.part.id, terminal: 'sig', pin: 'D13' });
    expectSound(state.project.circuit);
    expect(selectIssues(state).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('connecting replaces the wire already on that terminal, keeping its id and colour', () => {
    const led = add(start(), 'led');
    let state = labReducer(led.state, { type: 'connect', partId: led.part.id, terminal: 'sig', pin: 'D13' });
    const first = wireOn(state, led.part.id, 'sig')!;
    state = labReducer(state, { type: 'setWireColor', wireId: first.id, color: '#9333EA' });

    state = labReducer(state, { type: 'connect', partId: led.part.id, terminal: 'sig', pin: 'D7' });
    const wires = state.project.circuit.wires.filter((w) => w.part === led.part.id && w.terminal === 'sig');
    expect(wires).toHaveLength(1);
    expect(wires[0]).toEqual({ id: first.id, part: led.part.id, terminal: 'sig', pin: 'D7', color: '#9333EA' });
    expect(state.project.circuit.wires).toHaveLength(2);

    // The automatic ground wire is replaced the same way.
    state = labReducer(state, { type: 'connect', partId: led.part.id, terminal: 'gnd', pin: 'GND.3' });
    expect(wiresOf(state, led.part.id).map((w) => [w.terminal, w.pin]).sort()).toEqual([
      ['gnd', 'GND.3'],
      ['sig', 'D7'],
    ]);
    expectSound(state.project.circuit);

    // Plugging a wire back into the hole it is in is not an edit.
    expect(labReducer(state, { type: 'connect', partId: led.part.id, terminal: 'sig', pin: 'D7' })).toBe(state);
  });

  it('several parts may share a hole (the lab reports it, it does not forbid it)', () => {
    const a = add(start(), 'led');
    const b = add(a.state, 'led');
    const state = run(
      b.state,
      { type: 'connect', partId: a.part.id, terminal: 'sig', pin: 'D13' },
      { type: 'connect', partId: b.part.id, terminal: 'sig', pin: 'D13' },
    );
    expect(wireOn(state, a.part.id, 'sig')?.pin).toBe('D13');
    expect(wireOn(state, b.part.id, 'sig')?.pin).toBe('D13');
    expectSound(state.project.circuit);
  });

  it('refuses wires to parts, terminals or holes that do not exist', () => {
    const led = add(start(), 'led');
    const state = led.state;
    expect(labReducer(state, { type: 'connect', partId: 'ghost', terminal: 'sig', pin: 'D13' })).toBe(state);
    expect(labReducer(state, { type: 'connect', partId: led.part.id, terminal: 'vcc', pin: '5V' })).toBe(state);
    expect(labReducer(state, { type: 'connect', partId: led.part.id, terminal: 'sig', pin: 'D14' })).toBe(state);
    // Holes that cannot take a wire.
    for (const pin of ['AREF', 'IOREF', 'RESET', 'NC']) {
      expect(labReducer(state, { type: 'connect', partId: led.part.id, terminal: 'sig', pin })).toBe(state);
    }
  });

  it('disconnects a terminal', () => {
    const led = add(start(), 'led');
    let state = labReducer(led.state, { type: 'connect', partId: led.part.id, terminal: 'sig', pin: 'D13' });
    const wire = wireOn(state, led.part.id, 'sig')!;
    state = labReducer(state, { type: 'select', selection: { kind: 'wire', id: wire.id } });
    state = labReducer(state, { type: 'disconnect', partId: led.part.id, terminal: 'sig' });
    expect(wireOn(state, led.part.id, 'sig')).toBeUndefined();
    expect(wireOn(state, led.part.id, 'gnd')).toBeDefined();
    expect(state.selection).toBeNull();
    expect(labReducer(state, { type: 'disconnect', partId: led.part.id, terminal: 'sig' })).toBe(state);
  });

  it('gives a wire a colour of its own and takes it away again', () => {
    const led = add(start(), 'led');
    const wire = wireOn(led.state, led.part.id, 'gnd')!;
    let state = labReducer(led.state, { type: 'setWireColor', wireId: wire.id, color: '#2563EB' });
    expect(wireOn(state, led.part.id, 'gnd')?.color).toBe('#2563EB');
    expect(labReducer(state, { type: 'setWireColor', wireId: wire.id, color: '#2563EB' })).toBe(state);
    expect(labReducer(state, { type: 'setWireColor', wireId: wire.id, color: 'url(javascript:alert(1))' })).toBe(state);
    expect(labReducer(state, { type: 'setWireColor', wireId: 'ghost', color: '#2563EB' })).toBe(state);
    state = labReducer(state, { type: 'setWireColor', wireId: wire.id, color: null });
    expect(wireOn(state, led.part.id, 'gnd')).not.toHaveProperty('color');
  });
});

describe('store: settings', () => {
  it('changes a setting', () => {
    const { state, part } = add(start(), 'led');
    const blue = labReducer(state, { type: 'setProp', partId: part.id, key: 'color', value: 'blue' });
    expect(partById(blue, part.id)!.props.color).toBe('blue');
    // The wires are untouched (and are the very same objects).
    expect(blue.project.circuit.wires).toBe(state.project.circuit.wires);
  });

  it('refuses values a setting does not allow', () => {
    const { state, part } = add(start(), 'led');
    expect(labReducer(state, { type: 'setProp', partId: part.id, key: 'color', value: 'ultraviolet' })).toBe(state);
    expect(labReducer(state, { type: 'setProp', partId: part.id, key: 'color', value: 7 })).toBe(state);
    expect(labReducer(state, { type: 'setProp', partId: part.id, key: 'nope', value: 'red' })).toBe(state);
    expect(labReducer(state, { type: 'setProp', partId: 'ghost', key: 'color', value: 'blue' })).toBe(state);
    // Setting what is already set is not an edit.
    expect(labReducer(state, { type: 'setProp', partId: part.id, key: 'color', value: 'red' })).toBe(state);
  });

  it('brings a number setting into its range and onto whole steps', () => {
    const { state, part } = add(start(), 'neopixel');
    const many = labReducer(state, { type: 'setProp', partId: part.id, key: 'count', value: 999 });
    expect(partById(many, part.id)!.props.count).toBe(24);
    const few = labReducer(state, { type: 'setProp', partId: part.id, key: 'count', value: -3 });
    expect(partById(few, part.id)!.props.count).toBe(1);
    const odd = labReducer(state, { type: 'setProp', partId: part.id, key: 'count', value: 11.6 });
    expect(partById(odd, part.id)!.props.count).toBe(12);
    expect(labReducer(state, { type: 'setProp', partId: part.id, key: 'count', value: Number.NaN })).toBe(state);
  });

  it('a setting that removes a terminal drops the wire on it', () => {
    const { state, part } = add(start(), 'button');
    expect(wiresOf(state, part.id).map((w) => w.terminal).sort()).toEqual(['gnd', 'vcc']);
    const wired = labReducer(state, { type: 'connect', partId: part.id, terminal: 'sig', pin: 'D2' });

    const bare = labReducer(wired, { type: 'setProp', partId: part.id, key: 'wiring', value: 'none' });
    expect(partById(bare, part.id)!.props.wiring).toBe('none');
    expect(wireOn(bare, part.id, 'vcc')).toBeUndefined();
    // The wires on terminals that are still there stay as they were.
    expect(wireOn(bare, part.id, 'sig')).toEqual(wireOn(wired, part.id, 'sig'));
    expect(wireOn(bare, part.id, 'gnd')).toEqual(wireOn(wired, part.id, 'gnd'));
    expectSound(bare.project.circuit);
  });

  it('a setting that adds a supply terminal wires it', () => {
    const { state, part } = add(start(), 'button');
    const bare = labReducer(state, { type: 'setProp', partId: part.id, key: 'wiring', value: 'none' });
    expect(wireOn(bare, part.id, 'vcc')).toBeUndefined();

    const pullup = labReducer(bare, { type: 'setProp', partId: part.id, key: 'wiring', value: 'pullup' });
    expect(wireOn(pullup, part.id, 'vcc')?.pin).toBe('5V');
    expect(wireOn(pullup, part.id, 'gnd')?.pin).toBe('GND.1');
    expectSound(pullup.project.circuit);
  });

  it('swapping one supply terminal for another does both at once (RGB LED common pin)', () => {
    const { state, part } = add(start(), 'rgb-led');
    expect(wiresOf(state, part.id).map((w) => [w.terminal, w.pin])).toEqual([['gnd', 'GND.1']]);
    const wired = labReducer(state, { type: 'connect', partId: part.id, terminal: 'r', pin: 'D9' });

    const anode = labReducer(wired, { type: 'setProp', partId: part.id, key: 'common', value: 'anode' });
    expect(wireOn(anode, part.id, 'gnd')).toBeUndefined();
    expect(wireOn(anode, part.id, 'vcc')?.pin).toBe('5V');
    expect(wireOn(anode, part.id, 'r')?.pin).toBe('D9');
    expectSound(anode.project.circuit);

    // And it is one step of history.
    const back = labReducer(anode, { type: 'undo' });
    expect(back.project.circuit).toBe(wired.project.circuit);
  });

  it('does not re-add a supply wire the student removed, when an unrelated setting changes', () => {
    const { state, part } = add(start(), 'button');
    const unplugged = labReducer(state, { type: 'disconnect', partId: part.id, terminal: 'vcc' });
    const blue = labReducer(unplugged, { type: 'setProp', partId: part.id, key: 'color', value: 'blue' });
    expect(wireOn(blue, part.id, 'vcc')).toBeUndefined();
  });
});

describe('store: controls', () => {
  it('stores a control position without touching history or the unsaved flag', () => {
    const { state, part } = add(start(), 'potentiometer');
    const saved = labReducer(state, { type: 'markSaved' });
    const moved = labReducer(saved, { type: 'setControl', partId: part.id, key: 'position', value: 700 });
    expect(moved.project.values[part.id]).toEqual({ position: 700 });
    expect(moved.past).toBe(saved.past);
    expect(moved.future).toBe(saved.future);
    expect(moved.unsaved).toBe(false);
    expect(moved.project.circuit).toBe(saved.project.circuit);
    expect(labReducer(moved, { type: 'setControl', partId: part.id, key: 'position', value: 700 })).toBe(moved);
  });

  it('keeps a slider inside its range and refuses the wrong kind of value', () => {
    const { state, part } = add(start(), 'potentiometer');
    expect(labReducer(state, { type: 'setControl', partId: part.id, key: 'position', value: 5000 }).project.values[part.id].position).toBe(1023);
    expect(labReducer(state, { type: 'setControl', partId: part.id, key: 'position', value: -1 }).project.values[part.id].position).toBe(0);
    expect(labReducer(state, { type: 'setControl', partId: part.id, key: 'position', value: true })).toBe(state);
    expect(labReducer(state, { type: 'setControl', partId: part.id, key: 'position', value: Number.POSITIVE_INFINITY })).toBe(state);
    expect(labReducer(state, { type: 'setControl', partId: part.id, key: 'nope', value: 1 })).toBe(state);
    expect(labReducer(state, { type: 'setControl', partId: 'ghost', key: 'position', value: 1 })).toBe(state);
  });

  it('stores presses and switches as true or false', () => {
    const button = add(start(), 'button');
    const down = labReducer(button.state, { type: 'setControl', partId: button.part.id, key: 'pressed', value: true });
    expect(down.project.values[button.part.id].pressed).toBe(true);
    const up = labReducer(down, { type: 'setControl', partId: button.part.id, key: 'pressed', value: false });
    expect(up.project.values[button.part.id].pressed).toBe(false);
    expect(labReducer(up, { type: 'setControl', partId: button.part.id, key: 'pressed', value: 1 })).toBe(up);
  });
});

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

describe('store: undo and redo', () => {
  it('walks back and forward through circuit edits', () => {
    const s0 = start();
    const a = add(s0, 'led');
    const s2 = labReducer(a.state, { type: 'connect', partId: a.part.id, terminal: 'sig', pin: 'D13' });
    const s3 = labReducer(s2, { type: 'movePart', partId: a.part.id, x: 300, y: -200 });
    const s4 = labReducer(s3, { type: 'setProp', partId: a.part.id, key: 'color', value: 'green' });
    const s5 = labReducer(s4, { type: 'renamePart', partId: a.part.id, label: 'Go' });
    const s6 = labReducer(s5, { type: 'deletePart', partId: a.part.id });
    const circuits = [s0, a.state, s2, s3, s4, s5, s6].map((s) => s.project.circuit);
    expect(new Set(circuits).size).toBe(7);

    let state = s6;
    expect(selectCanUndo(state)).toBe(true);
    expect(selectCanRedo(state)).toBe(false);
    for (let i = 5; i >= 0; i--) {
      state = labReducer(state, { type: 'undo' });
      expect(state.project.circuit).toBe(circuits[i]);
    }
    expect(selectCanUndo(state)).toBe(false);
    expect(labReducer(state, { type: 'undo' })).toBe(state);

    for (let i = 1; i <= 6; i++) {
      state = labReducer(state, { type: 'redo' });
      expect(state.project.circuit).toBe(circuits[i]);
    }
    expect(selectCanRedo(state)).toBe(false);
    expect(labReducer(state, { type: 'redo' })).toBe(state);
  });

  it('a new edit clears what could be redone', () => {
    const a = add(start(), 'led');
    const b = add(a.state, 'led');
    let state = labReducer(b.state, { type: 'undo' });
    expect(selectCanRedo(state)).toBe(true);
    state = add(state, 'button').state;
    expect(selectCanRedo(state)).toBe(false);
    expect(state.future).toEqual([]);
    expect(labReducer(state, { type: 'redo' })).toBe(state);
    expect(state.project.circuit.parts.map((p) => p.type)).toEqual(['led', 'button']);
  });

  it('covers circuit edits only: typing, renaming the project, modes, selection and sliders are not steps', () => {
    const pot = add(start(), 'potentiometer');
    const before = pot.state;
    const state = run(
      before,
      { type: 'editCode', code: 'void setup() {}\nvoid loop() { analogRead(A0); }\n' },
      { type: 'renameProject', name: 'Dimmer' },
      { type: 'setControl', partId: pot.part.id, key: 'position', value: 100 },
      { type: 'select', selection: null },
      { type: 'setMode', mode: 'blocks' },
      { type: 'setMode', mode: 'code' },
      { type: 'markSaved' },
    );
    expect(state.past).toBe(before.past);
    expect(state.past).toHaveLength(1);

    // Undoing the one circuit edit leaves the sketch and the name alone.
    const undone = labReducer(state, { type: 'undo' });
    expect(undone.project.circuit.parts).toEqual([]);
    expect(undone.project.code).toContain('analogRead(A0)');
    expect(undone.project.name).toBe('Dimmer');
    expect(undone.unsaved).toBe(true);
  });

  it('keeps live slider positions through undo, and gives a part that comes back the positions it had', () => {
    const pot = add(start(), 'potentiometer');
    const led = add(pot.state, 'led');
    let state = labReducer(led.state, { type: 'setControl', partId: pot.part.id, key: 'position', value: 900 });
    state = labReducer(state, { type: 'deletePart', partId: led.part.id });
    state = labReducer(state, { type: 'setControl', partId: pot.part.id, key: 'position', value: 300 });

    // Undo the delete: the slider stays where it is now.
    state = labReducer(state, { type: 'undo' });
    expect(partById(state, led.part.id)).toBeDefined();
    expect(state.project.values[pot.part.id].position).toBe(300);

    // Delete the pot, undo: it comes back with the position it had.
    state = labReducer(state, { type: 'deletePart', partId: pot.part.id });
    expect(state.project.values).not.toHaveProperty(pot.part.id);
    state = labReducer(state, { type: 'undo' });
    expect(state.project.values[pot.part.id].position).toBe(300);

    // Undo back past the pot's creation: its values go with it; redo brings both back.
    state = run(state, { type: 'undo' }, { type: 'undo' });
    expect(state.project.circuit.parts).toEqual([]);
    expect(state.project.values).toEqual({});
    state = labReducer(state, { type: 'redo' });
    expect(state.project.values[pot.part.id]).toEqual({ position: 300 });
  });

  it('drops a selection that points at something an undo removed', () => {
    const a = add(start(), 'led');
    expect(a.state.selection).toEqual({ kind: 'part', id: a.part.id });
    const undone = labReducer(a.state, { type: 'undo' });
    expect(undone.selection).toBeNull();
    // And keeps one that still exists.
    const b = add(a.state, 'led');
    const state = labReducer(b.state, { type: 'select', selection: { kind: 'part', id: a.part.id } });
    expect(labReducer(state, { type: 'undo' }).selection).toEqual({ kind: 'part', id: a.part.id });
  });

  it('remembers at most 100 steps', () => {
    const { state: first, part } = add(start(), 'led');
    let state = first;
    for (let i = 0; i < HISTORY_LIMIT + 30; i++) {
      state = labReducer(state, { type: 'movePart', partId: part.id, x: i, y: -300 });
    }
    expect(state.past).toHaveLength(HISTORY_LIMIT);
    let undone = 0;
    while (selectCanUndo(state)) {
      state = labReducer(state, { type: 'undo' });
      undone++;
    }
    expect(undone).toBe(HISTORY_LIMIT);
    // The oldest steps fell off the end: the part is still there, 100 moves back.
    expect(partById(state, part.id)).toMatchObject({ x: 29, y: -300 });
  });

  it('a move is one step however far the part went', () => {
    const { state, part } = add(start(), 'led');
    const moved = labReducer(state, { type: 'movePart', partId: part.id, x: 400, y: -400 });
    expect(moved.past).toHaveLength(state.past.length + 1);
    const back = labReducer(moved, { type: 'undo' });
    expect(partById(back, part.id)).toMatchObject({ x: part.x, y: part.y });
  });
});

// ---------------------------------------------------------------------------
// Code, name, mode, loading
// ---------------------------------------------------------------------------

describe('store: sketch, name and mode', () => {
  it('edits the sketch and remembers that it was typed by hand', () => {
    const state = start();
    expect(state.codeEdited).toBe(false);
    const edited = labReducer(state, { type: 'editCode', code: 'void setup() {}\nvoid loop() {}\n' });
    expect(edited.project.code).toBe('void setup() {}\nvoid loop() {}\n');
    expect(edited.codeEdited).toBe(true);
    expect(edited.unsaved).toBe(true);
    expect(labReducer(edited, { type: 'editCode', code: edited.project.code })).toBe(edited);
  });

  it('renames the project, tidying the name', () => {
    const state = start();
    const named = labReducer(state, { type: 'renameProject', name: '  Night\tlight ' });
    expect(named.project.name).toBe('Night light');
    expect(named.unsaved).toBe(true);
    expect(labReducer(named, { type: 'renameProject', name: '' })).toBe(named);
    expect(labReducer(named, { type: 'renameProject', name: 'Night light' })).toBe(named);
    expect(labReducer(named, { type: 'renameProject', name: 'n'.repeat(300) }).project.name.length).toBeLessThanOrEqual(60);
  });

  it('switching to Blocks keeps the sketch until the blocks write one; switching back keeps the generated sketch', () => {
    const typed = labReducer(start(), { type: 'editCode', code: '// mine\nvoid setup() {}\nvoid loop() {}\n' });
    const blocks = labReducer(typed, { type: 'setMode', mode: 'blocks' });
    expect(blocks.project.mode).toBe('blocks');
    expect(blocks.project.code).toBe(typed.project.code);
    expect(blocks.codeEdited).toBe(false);

    const workspace = { blocks: { languageVersion: 0, blocks: [] } };
    const generated = labReducer(blocks, { type: 'setBlocks', workspace, code: '// from blocks\nvoid setup() {}\nvoid loop() {}\n' });
    expect(generated.project.blocks).toBe(workspace);
    expect(generated.project.code).toContain('from blocks');
    expect(generated.codeEdited).toBe(false);

    const code = labReducer(generated, { type: 'setMode', mode: 'code' });
    expect(code.project.mode).toBe('code');
    expect(code.project.code).toBe(generated.project.code);
    expect(code.project.blocks).toBe(workspace);
    expect(code.codeEdited).toBe(false);
    expect(labReducer(code, { type: 'setMode', mode: 'code' })).toBe(code);

    // Typing in Code mode marks the sketch as hand-written again.
    expect(labReducer(code, { type: 'editCode', code: `${code.project.code}// more\n` }).codeEdited).toBe(true);
  });

  it('blocks cannot write over the sketch while Code is in charge', () => {
    const typed = labReducer(start(), { type: 'editCode', code: '// mine\n' });
    expect(labReducer(typed, { type: 'setBlocks', workspace: {}, code: '// late report from the blocks editor\n' })).toBe(typed);
  });

  it('loading a project resets history and selection and asks the canvas to fit', () => {
    const a = add(start(), 'led');
    let state = labReducer(a.state, { type: 'connect', partId: a.part.id, terminal: 'sig', pin: 'D13' });
    state = labReducer(state, { type: 'undo' });
    expect(state.past.length).toBeGreaterThan(0);
    expect(state.future.length).toBeGreaterThan(0);
    expect(state.selection).not.toBeNull();

    const project: LabProject = { ...blankProject('Other'), code: '// other\nvoid setup() {}\nvoid loop() {}\n' };
    const loaded = labReducer(state, { type: 'loadProject', project });
    expect(loaded.project).toBe(project);
    expect(loaded.past).toEqual([]);
    expect(loaded.future).toEqual([]);
    expect(loaded.selection).toBeNull();
    expect(loaded.unsaved).toBe(false);
    expect(loaded.codeEdited).toBe(true);
    expect(loaded.fitNonce).toBe(state.fitNonce + 1);
    expect(selectCanUndo(loaded)).toBe(false);
    expect(selectCanRedo(loaded)).toBe(false);

    // Restoring an autosave says that the work was never saved to a file.
    expect(labReducer(state, { type: 'loadProject', project, unsaved: true }).unsaved).toBe(true);
    // The blank sketch and a blocks project do not count as hand-written code.
    expect(labReducer(state, { type: 'loadProject', project: blankProject() }).codeEdited).toBe(false);
    expect(labReducer(state, { type: 'loadProject', project: { ...project, mode: 'blocks' } }).codeEdited).toBe(false);
  });

  it('tracks whether there is work that was not saved to a file', () => {
    let state = start();
    expect(state.unsaved).toBe(false);
    state = add(state, 'led').state;
    expect(state.unsaved).toBe(true);
    state = labReducer(state, { type: 'markSaved' });
    expect(state.unsaved).toBe(false);
    expect(labReducer(state, { type: 'markSaved' })).toBe(state);
    state = labReducer(state, { type: 'undo' });
    expect(state.unsaved).toBe(true);
  });

  it('makes a project from a ready-made circuit without sharing objects with it', () => {
    const circuit: Circuit = {
      board: 'uno',
      parts: [{ id: 'led-a', type: 'led', label: 'LED 1', x: 0, y: -160, props: { color: 'green' } }],
      wires: [{ id: 'w', part: 'led-a', terminal: 'sig', pin: 'D13' }],
    };
    const project = projectFromCircuit('  Blink  ', circuit, '// blink\n', { 'led-a': {}, ghost: { position: 3 } });
    expect(project.name).toBe('Blink');
    expect(project.version).toBe(PROJECT_VERSION);
    expect(project.mode).toBe('code');
    expect(project.code).toBe('// blink\n');
    expect(project.circuit).toEqual(circuit);
    expect(project.circuit.parts[0]).not.toBe(circuit.parts[0]);
    expect(project.circuit.parts[0].props).not.toBe(circuit.parts[0].props);
    expect(project.values).toEqual({ 'led-a': {} });
    expect(projectFromCircuit('', blankPreset()).name).toBe('My circuit');
    expect(projectFromCircuit('x', blankPreset()).code).toBe(BLANK_SKETCH);
  });
});

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

describe('store: selectors', () => {
  it('selectIssues is checkCircuit, worked out once per circuit', () => {
    const led = add(start(), 'led');
    const issues = selectIssues(led.state);
    expect(issues).toEqual(checkCircuit(led.state.project.circuit));
    expect(issues.some((i) => i.partId === led.part.id && i.terminal === 'sig' && i.severity === 'error')).toBe(true);
    // Same circuit object, same array — also across states that only differ elsewhere.
    expect(selectIssues(led.state)).toBe(issues);
    const typed = labReducer(led.state, { type: 'editCode', code: '// x\n' });
    expect(selectIssues(typed)).toBe(issues);
    expect(issuesOf(led.state.project.circuit)).toBe(issues);

    const wired = labReducer(led.state, { type: 'connect', partId: led.part.id, terminal: 'sig', pin: 'D13' });
    expect(selectIssues(wired)).not.toBe(issues);
    expect(countIssues(selectIssues(wired)).errors).toBe(0);
  });

  it('counts errors and warnings', () => {
    expect(countIssues([])).toEqual({ errors: 0, warnings: 0 });
    expect(
      countIssues([
        { severity: 'error', message: 'a' },
        { severity: 'warning', message: 'b' },
        { severity: 'error', message: 'c' },
      ]),
    ).toEqual({ errors: 2, warnings: 1 });
  });

  it('lists part labels by id, memoised per circuit', () => {
    const a = add(start(), 'led');
    const b = add(a.state, 'servo');
    const labels = selectPartLabels(b.state);
    expect(labels).toEqual({ [a.part.id]: 'LED 1', [b.part.id]: 'Servo 1' });
    expect(selectPartLabels(b.state)).toBe(labels);
  });
});

// ---------------------------------------------------------------------------
// Persistence: reading projects back
// ---------------------------------------------------------------------------

describe('persistence: a saved project comes back as it was', () => {
  it('round-trips a project built in the store', () => {
    let state = start();
    const led = add(state, 'led');
    const pot = add(led.state, 'potentiometer');
    const button = add(pot.state, 'button');
    const pir = add(button.state, 'digital-sensor', partModule('digital-sensor')!.def.variants![0].name);
    state = run(
      pir.state,
      { type: 'connect', partId: led.part.id, terminal: 'sig', pin: 'D9' },
      { type: 'connect', partId: pot.part.id, terminal: 'sig', pin: 'A0' },
      { type: 'setProp', partId: button.part.id, key: 'wiring', value: 'none' },
      { type: 'setProp', partId: led.part.id, key: 'color', value: 'yellow' },
      { type: 'setControl', partId: pot.part.id, key: 'position', value: 77 },
      { type: 'renameProject', name: 'Dimmer' },
      { type: 'editCode', code: 'void setup() {}\nvoid loop() { analogWrite(9, analogRead(A0) / 4); }\n' },
    );
    const wire = wireOn(state, led.part.id, 'sig')!;
    state = labReducer(state, { type: 'setWireColor', wireId: wire.id, color: '#DB2777' });

    const text = serializeProject(state.project);
    const back = parseProjectText(text);
    expect(back).not.toBeNull();
    expect(back!.circuit).toEqual(state.project.circuit);
    expect(back!.code).toBe(state.project.code);
    expect(back!.name).toBe('Dimmer');
    expect(back!.mode).toBe('code');
    // A push button is never restored as held down; everything else is kept.
    expect(back!.values[pot.part.id]).toEqual({ position: 77 });
    expectSound(back!.circuit);
  });

  it('keeps a blocks workspace and the mode', () => {
    const project: LabProject = { ...blankProject('Blocks'), mode: 'blocks', blocks: { blocks: { blocks: [{ type: 'arduino_setup' }] } } };
    const back = parseProjectText(serializeProject(project));
    expect(back?.mode).toBe('blocks');
    expect(back?.blocks).toEqual(project.blocks);
  });

  it('round-trips the blank project, the presets and every example', () => {
    const projects: LabProject[] = [
      blankProject(),
      projectFromCircuit('Blank', blankPreset()),
      projectFromCircuit('ZERO1 Smart Board', zero1Preset()),
      ...EXAMPLES.map((e) => projectFromCircuit(e.title, e.circuit, e.code, e.values)),
    ];
    for (const project of projects) {
      const back = parseProjectText(serializeProject(project));
      expect(back, project.name).not.toBeNull();
      expect(back!.circuit, project.name).toEqual(project.circuit);
      expect(back!.code).toBe(project.code);
      expectSound(back!.circuit);
    }
  });

  it('writes a file a person can read, stamped with the time of saving', () => {
    const project = { ...blankProject('Stamp'), updatedAt: '2001-01-01T00:00:00.000Z' };
    const text = serializeProject(project);
    expect(text).toContain('\n  "name": "Stamp"');
    expect(JSON.parse(text).updatedAt).not.toBe('2001-01-01T00:00:00.000Z');
    expect(Number.isNaN(Date.parse(JSON.parse(text).updatedAt))).toBe(false);
  });
});

describe('persistence: anything can be in a file', () => {
  it('reads a good project', () => {
    const project = parseProject(storedProject());
    expect(project).not.toBeNull();
    expect(project!.name).toBe('Traffic light');
    expect(project!.circuit.parts.map((p) => p.id)).toEqual(['led-1', 'pot-1', 'btn-1']);
    expect(project!.circuit.wires).toHaveLength(4);
    expect(project!.circuit.wires[1].color).toBe('#16A34A');
    expect(project!.values).toEqual({ 'pot-1': { position: 800 } });
    expect(project!.updatedAt).toBe('2026-01-02T03:04:05.000Z');
    expect(project!.circuit.parts[2].props).toEqual({ wiring: 'none', color: 'blue' });
  });

  it('answers null for things that are not a project at all', () => {
    const notProjects: unknown[] = [
      undefined,
      null,
      0,
      42,
      'hello',
      true,
      [],
      [storedProject()],
      {},
      () => storedProject(),
      new Date(),
      Symbol('x'),
    ];
    for (const input of notProjects) expect(parseProject(input)).toBeNull();

    for (const text of ['', ' ', 'null', '[]', '{}', '{', 'not json', '"a string"', '123', 'true', '{"version":1}']) {
      expect(parseProjectText(text), JSON.stringify(text)).toBeNull();
    }
    expect(parseProjectText(undefined)).toBeNull();
    expect(parseProjectText(42)).toBeNull();
    expect(parseProjectText({ version: 1 })).toBeNull();
  });

  it('answers null for another version of the format', () => {
    for (const version of [0, 2, 99, '1', null, undefined, 1.5, [1]]) {
      expect(parseProject({ ...storedProject(), version }), String(version)).toBeNull();
    }
    const noVersion = storedProject();
    delete noVersion.version;
    expect(parseProject(noVersion)).toBeNull();
  });

  it('answers null when the sketch or the circuit has the wrong type', () => {
    expect(parseProject({ ...storedProject(), code: 12 })).toBeNull();
    expect(parseProject({ ...storedProject(), code: null })).toBeNull();
    expect(parseProject({ ...storedProject(), code: ['void setup() {}'] })).toBeNull();
    expect(parseProject({ ...storedProject(), circuit: null })).toBeNull();
    expect(parseProject({ ...storedProject(), circuit: 'uno' })).toBeNull();
    expect(parseProject({ ...storedProject(), circuit: [] })).toBeNull();
    expect(parseProject({ ...storedProject(), circuit: { board: 'uno', parts: {}, wires: [] } })).toBeNull();
    expect(parseProject({ ...storedProject(), circuit: { board: 'uno', parts: [], wires: 'none' } })).toBeNull();
    expect(parseProject({ ...storedProject(), circuit: { board: 'mega', parts: [], wires: [] } })).toBeNull();
    expect(parseProject({ ...storedProject(), circuit: { parts: [], wires: [] } })).toBeNull();
  });

  it('repairs the small things: name, mode, date, blocks', () => {
    const odd = parseProject({ ...storedProject(), name: 17, mode: 'turbo', updatedAt: 'yesterday-ish', blocks: 'not a workspace' })!;
    expect(odd.name).toBe('My circuit');
    expect(odd.mode).toBe('code');
    expect(Number.isNaN(Date.parse(odd.updatedAt))).toBe(false);
    expect(odd).not.toHaveProperty('blocks');

    const messy = parseProject({ ...storedProject(), name: `  A\u0000 name\n${'x'.repeat(500)}` })!;
    expect(messy.name.startsWith('A name')).toBe(true);
    expect(messy.name.length).toBeLessThanOrEqual(60);
    expect(parseProject({ ...storedProject(), name: '   ' })!.name).toBe('My circuit');

    const missing = storedProject();
    delete missing.values;
    delete missing.name;
    delete missing.updatedAt;
    delete missing.mode;
    const repaired = parseProject(missing)!;
    expect(repaired.values).toEqual({});
    expect(repaired.name).toBe('My circuit');
  });

  it('drops parts of an unknown type, with their wires and values', () => {
    const stored = storedProject();
    const circuit = stored.circuit as { parts: unknown[]; wires: unknown[] };
    circuit.parts.push({ id: 'laser-1', type: 'laser', label: 'Laser 1', x: 0, y: -300, props: {} });
    circuit.parts.push({ id: 'proto', type: '__proto__', label: 'P', x: 0, y: -300, props: {} });
    circuit.parts.push({ id: 'ctor', type: 'constructor', label: 'C', x: 0, y: -300, props: {} });
    circuit.wires.push({ id: 'w9', part: 'laser-1', terminal: 'sig', pin: 'D3' });
    (stored.values as Record<string, unknown>)['laser-1'] = { power: 11 };

    const project = parseProject(stored)!;
    expect(project.circuit.parts.map((p) => p.id)).toEqual(['led-1', 'pot-1', 'btn-1']);
    expect(project.circuit.wires.map((w) => w.id)).toEqual(['w1', 'w2', 'w3', 'w4']);
    expect(project.values).toEqual({ 'pot-1': { position: 800 } });
  });

  it('drops parts that are not parts', () => {
    const stored = storedProject();
    const circuit = stored.circuit as { parts: unknown[] };
    circuit.parts.push(null, 7, 'led', [], {}, { id: 5, type: 'led' }, { id: 'x', type: 5 }, { type: 'led' });
    circuit.parts.push({ id: '', type: 'led' }, { id: 'has space', type: 'led' }, { id: 'a"b', type: 'led' });
    circuit.parts.push({ id: '__proto__', type: 'led' }, { id: 'constructor', type: 'led' }, { id: 'i'.repeat(200), type: 'led' });
    const project = parseProject(stored)!;
    expect(project.circuit.parts.map((p) => p.id)).toEqual(['led-1', 'pot-1', 'btn-1']);
  });

  it('keeps the first of two parts with the same id', () => {
    const stored = storedProject();
    const circuit = stored.circuit as { parts: unknown[] };
    circuit.parts.push({ id: 'led-1', type: 'servo', label: 'Impostor', x: 0, y: -400, props: {} });
    const project = parseProject(stored)!;
    expect(project.circuit.parts.filter((p) => p.id === 'led-1')).toHaveLength(1);
    expect(project.circuit.parts.find((p) => p.id === 'led-1')!.type).toBe('led');
    // The wire to 'sig' still fits the LED; nothing is wired to the impostor's terminals.
    expectSound(project.circuit);
  });

  it('gives parts with a missing or repeated label a label of their own', () => {
    const stored = storedProject();
    const circuit = stored.circuit as { parts: Record<string, unknown>[] };
    circuit.parts.push({ id: 'led-2', type: 'led', label: 'Red', x: 300, y: -150, props: {} });
    circuit.parts.push({ id: 'led-3', type: 'led', x: 340, y: -150, props: {} });
    circuit.parts.push({ id: 'led-4', type: 'led', label: 42, x: 380, y: -150, props: {} });
    circuit.parts.push({ id: 'led-5', type: 'led', label: `Kitchen\n${'y'.repeat(100)}`, x: 420, y: -150 });
    const project = parseProject(stored)!;
    const labels = project.circuit.parts.map((p) => p.label);
    expectUnique(labels);
    expect(labels.slice(0, 3)).toEqual(['Red', 'Pot 1', 'Button 1']);
    expect(labels[3]).toBe('Red 2');
    expect(labels[4]).toBe('LED 1');
    expect(labels[5]).toBe('LED 2');
    expect(labels[6].startsWith('Kitchen y')).toBe(true);
    expect(labels[6].length).toBeLessThanOrEqual(32);
  });

  it('puts parts with absurd coordinates somewhere sensible', () => {
    const stored = storedProject();
    const circuit = stored.circuit as { parts: Record<string, unknown>[] };
    circuit.parts[0].x = 1e12;
    circuit.parts[1].y = 'top';
    circuit.parts[2].x = null;
    circuit.parts.push({ id: 'led-9', type: 'led', label: 'Far', x: -5e6, y: 5e6, props: {} });
    circuit.parts.push({ id: 'led-10', type: 'led', label: 'Odd', x: 12.4, y: -180.6, props: {} });
    // JSON has no NaN or Infinity, but a caller could pass them.
    circuit.parts.push({ id: 'led-11', type: 'led', label: 'Nan', x: Number.NaN, y: Number.POSITIVE_INFINITY, props: {} });

    const project = parseProject(stored)!;
    expect(project.circuit.parts).toHaveLength(6);
    for (const part of project.circuit.parts) {
      expect(Number.isInteger(part.x) && Number.isInteger(part.y), part.label).toBe(true);
      expect(Math.abs(part.x)).toBeLessThanOrEqual(4000);
      expect(Math.abs(part.y)).toBeLessThanOrEqual(4000);
    }
    expect(project.circuit.parts.find((p) => p.id === 'led-10')).toMatchObject({ x: 12, y: -181 });
    // The re-placed ones do not land on top of each other or on the board.
    const replaced = project.circuit.parts.filter((p) => p.id !== 'led-10').map(partFootprint);
    for (let i = 0; i < replaced.length; i++) {
      expect(overlaps(replaced[i], BOARD_RECT)).toBe(false);
      for (let j = i + 1; j < replaced.length; j++) expect(overlaps(replaced[i], replaced[j])).toBe(false);
    }
  });

  it('keeps only settings the part type has, with values it allows', () => {
    const stored = storedProject();
    const circuit = stored.circuit as { parts: Record<string, unknown>[] };
    circuit.parts[0].props = { color: 'infrared', glow: true, __proto__: { polluted: true } };
    circuit.parts[1].props = 'none';
    circuit.parts[2].props = { wiring: 7, color: 'green', extra: { deep: [1, 2, 3] } };
    circuit.parts.push({ id: 'ring', type: 'neopixel', label: 'Ring', x: 0, y: -400, props: { shape: 'ring', count: 1e9 } });
    circuit.parts.push({ id: 'ring2', type: 'neopixel', label: 'Ring 2', x: 200, y: -400, props: { shape: 'cube', count: '12' } });

    const project = parseProject(stored)!;
    const props = Object.fromEntries(project.circuit.parts.map((p) => [p.id, p.props]));
    expect(props['led-1']).toEqual({ color: 'red' });
    expect(props['pot-1']).toEqual({});
    expect(props['btn-1']).toEqual({ wiring: 'pulldown', color: 'green' });
    expect(props.ring).toEqual({ shape: 'ring', count: 24 });
    expect(props.ring2).toEqual({ shape: 'ring', count: 8 });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('drops wires to parts, terminals or holes that do not exist', () => {
    const stored = storedProject();
    const circuit = stored.circuit as { wires: unknown[] };
    circuit.wires.push(
      { id: 'x1', part: 'ghost', terminal: 'sig', pin: 'D5' },
      { id: 'x2', part: 'led-1', terminal: 'vcc', pin: '5V' },
      { id: 'x3', part: 'pot-1', terminal: 'gnd', pin: 'D99' },
      { id: 'x4', part: 'pot-1', terminal: 'gnd', pin: 'AREF' },
      { id: 'x5', part: 'pot-1', terminal: 'gnd', pin: 'RESET' },
      { id: 'x6', part: 'pot-1', terminal: 'gnd', pin: 7 },
      { id: 'x7', part: 'pot-1', terminal: null, pin: 'GND.1' },
      { id: 'x8', part: ['pot-1'], terminal: 'gnd', pin: 'GND.1' },
      // The button has no '+' pin with wiring 'none'.
      { id: 'x9', part: 'btn-1', terminal: 'vcc', pin: '5V' },
      { id: 'x10', part: 'pot-1', terminal: '__proto__', pin: 'GND.1' },
      null,
      'wire',
      42,
      [],
    );
    const project = parseProject(stored)!;
    expect(project.circuit.wires.map((w) => w.id)).toEqual(['w1', 'w2', 'w3', 'w4']);
    expectSound(project.circuit);
  });

  it('keeps one wire per terminal and gives wires with a bad or repeated id a new one', () => {
    const stored = storedProject();
    const circuit = stored.circuit as { wires: unknown[] };
    circuit.wires.push(
      { id: 'w1', part: 'pot-1', terminal: 'vcc', pin: '5V' }, // id already used
      { part: 'pot-1', terminal: 'gnd', pin: 'GND.2' }, // no id
      { id: 'bad id!', part: 'btn-1', terminal: 'gnd', pin: 'GND.3' },
      { id: 'dup', part: 'led-1', terminal: 'sig', pin: 'D2' }, // the terminal already has a wire
    );
    const project = parseProject(stored)!;
    expect(project.circuit.wires).toHaveLength(7);
    expectSound(project.circuit);
    expect(project.circuit.wires.find((w) => w.part === 'led-1' && w.terminal === 'sig')!.pin).toBe('D13');
    expect(project.circuit.wires.find((w) => w.part === 'pot-1' && w.terminal === 'vcc')!.pin).toBe('5V');
  });

  it('keeps a wire colour only when it is a plain colour', () => {
    const stored = storedProject();
    const circuit = stored.circuit as { wires: Record<string, unknown>[] };
    circuit.wires[0].color = 'red; background: url(https://example.com/x)';
    circuit.wires[2].color = 7;
    circuit.wires[3].color = '#abcdef';
    const project = parseProject(stored)!;
    expect(project.circuit.wires[0]).not.toHaveProperty('color');
    expect(project.circuit.wires[2]).not.toHaveProperty('color');
    expect(project.circuit.wires[3].color).toBe('#abcdef');
  });

  it('keeps only control positions the part has, inside their range', () => {
    const stored = storedProject();
    stored.values = {
      'pot-1': { position: 99999, bogus: 1 },
      'btn-1': { pressed: true },
      'led-1': { position: 5 },
      ghost: { position: 5 },
      __proto__: { position: 5 },
    };
    expect(parseProject(stored)!.values).toEqual({ 'pot-1': { position: 1023 } });

    for (const values of [null, 'x', 7, [], { 'pot-1': null }, { 'pot-1': 'high' }, { 'pot-1': { position: 'high' } }, { 'pot-1': { position: null } }]) {
      expect(parseProject({ ...storedProject(), values })!.values).toEqual({});
    }
  });

  it('answers null for absurd sizes', () => {
    const tooManyParts = storedProject();
    (tooManyParts.circuit as { parts: unknown[] }).parts = Array.from({ length: MAX_PARTS + 1 }, (_, i) => ({
      id: `led-${i}`,
      type: 'led',
      label: `LED ${i}`,
      x: 0,
      y: 0,
      props: {},
    }));
    expect(parseProject(tooManyParts)).toBeNull();

    const tooManyWires = storedProject();
    (tooManyWires.circuit as { wires: unknown[] }).wires = Array.from({ length: 5000 }, (_, i) => ({
      id: `w${i}`,
      part: 'led-1',
      terminal: 'sig',
      pin: 'D13',
    }));
    expect(parseProject(tooManyWires)).toBeNull();

    expect(parseProject({ ...storedProject(), code: 'x'.repeat(MAX_CODE_CHARS + 1) })).toBeNull();
    expect(parseProject({ ...storedProject(), code: 'x'.repeat(MAX_CODE_CHARS) })).not.toBeNull();

    const hugeBlocks = parseProject({ ...storedProject(), blocks: { junk: 'b'.repeat(1_100_000) } })!;
    expect(hugeBlocks).not.toHaveProperty('blocks');
  });

  it('answers null for a 5 MB file, quickly', async () => {
    const big = JSON.stringify({ ...storedProject(), padding: 'p'.repeat(5 * 1024 * 1024) });
    const began = Date.now();
    expect(parseProjectText(big)).toBeNull();
    expect(Date.now() - began).toBeLessThan(1000);

    let read = false;
    const file = {
      size: 5 * 1024 * 1024,
      text: async () => {
        read = true;
        return big;
      },
    };
    expect(await readProjectFile(file)).toBeNull();
    expect(read).toBe(false); // too big to even be read
    expect(MAX_PROJECT_BYTES).toBeLessThan(5 * 1024 * 1024);
  });

  it('reads a project file, and survives one that cannot be read', async () => {
    const text = JSON.stringify(storedProject());
    const good = await readProjectFile({ size: text.length, text: async () => text });
    expect(good?.name).toBe('Traffic light');

    const withBom = await readProjectFile({ size: text.length + 3, text: async () => String.fromCharCode(0xfeff) + text });
    expect(withBom?.name).toBe('Traffic light');

    const broken = await readProjectFile({
      size: 10,
      text: async () => {
        throw new Error('disk on fire');
      },
    });
    expect(broken).toBeNull();
    expect(await readProjectFile({ size: 9, text: async () => 'PNG\u0000\u0001\u0002' })).toBeNull();
  });

  it('never throws, whatever it is given', () => {
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error('boom');
        },
        has() {
          throw new Error('boom');
        },
        getOwnPropertyDescriptor() {
          throw new Error('boom');
        },
      },
    );
    expect(parseProject(hostile)).toBeNull();

    const cyclic: Record<string, unknown> = storedProject();
    cyclic.blocks = { self: cyclic };
    const project = parseProject(cyclic);
    expect(project).not.toBeNull();
    expect(project).not.toHaveProperty('blocks');

    // Every field of a good project replaced, one at a time, by every kind of junk.
    const junk: unknown[] = [null, undefined, 0, -1, 1e308, '', 'x', true, [], {}, [[]], { a: { b: {} } }, '__proto__'];
    const paths: (string | number)[][] = [];
    const collect = (node: unknown, path: (string | number)[]): void => {
      const keys = Array.isArray(node) ? node.map((_, i) => i) : typeof node === 'object' && node !== null ? Object.keys(node) : [];
      for (const key of keys) {
        paths.push([...path, key]);
        collect((node as Record<string | number, unknown>)[key], [...path, key]);
      }
    };
    collect(storedProject(), []);
    expect(paths.length).toBeGreaterThan(40);

    let checked = 0;
    for (const path of paths) {
      for (const value of junk) {
        const damaged = storedProject();
        let holder: Record<string | number, unknown> = damaged;
        for (const key of path.slice(0, -1)) holder = holder[key] as Record<string | number, unknown>;
        holder[path[path.length - 1]] = value;

        const result = parseProject(damaged);
        if (result !== null) {
          expectSound(result.circuit);
          expect(typeof result.code).toBe('string');
          expect(typeof result.name).toBe('string');
          expect(result.name.length).toBeGreaterThan(0);
          expect(result.version).toBe(1);
          for (const part of result.circuit.parts) {
            expect(partModule(part.type), part.type).toBeDefined();
            expect(Number.isFinite(part.x) && Number.isFinite(part.y)).toBe(true);
            expect(part.label.length).toBeGreaterThan(0);
          }
          for (const id of Object.keys(result.values)) expect(result.circuit.parts.some((p) => p.id === id)).toBe(true);
          // What it returns is usable: it checks, loads into the store and survives an edit.
          expect(() => checkCircuit(result.circuit)).not.toThrow();
          const state = labReducer(start(), { type: 'loadProject', project: result });
          expect(() => add(state, 'led')).not.toThrow();
          // And it is stable: saving and reading it again changes nothing.
          expect(parseProjectText(serializeProject(result))!.circuit).toEqual(result.circuit);
        }
        checked++;
      }
    }
    expect(checked).toBe(paths.length * junk.length);
  });
});

describe('persistence: file names', () => {
  it('names the file after the project', () => {
    expect(projectFileName('Traffic light')).toBe('Traffic light.rhlab.json');
    expect(projectFileName('a/b\\c:d*e?f"g<h>i|j')).toBe('a b c d e f g h i j.rhlab.json');
    expect(projectFileName('')).toBe('circuit.rhlab.json');
    expect(projectFileName('...')).toBe('circuit.rhlab.json');
    expect(projectFileName('  spaced   out  ')).toBe('spaced out.rhlab.json');
    expect(projectFileName('n'.repeat(500)).length).toBeLessThanOrEqual(80 + '.rhlab.json'.length);
  });
});

describe('persistence: autosave', () => {
  it('uses one key per signed-in user, and "anon" without one', () => {
    expect(autosaveKey('abc123')).toBe('roboholic.arduino-lab.project.abc123');
    expect(autosaveKey(null)).toBe('roboholic.arduino-lab.project.anon');
    expect(autosaveKey(undefined)).toBe('roboholic.arduino-lab.project.anon');
    expect(autosaveKey('')).toBe('roboholic.arduino-lab.project.anon');
    expect(autosaveKey('a b/c')).toBe('roboholic.arduino-lab.project.anon');
    expect(autosaveKey('user-A')).not.toBe(autosaveKey('user-B'));
  });

  it('saves and restores a project with its "not saved to a file" flag', () => {
    const store = memoryStore();
    const led = add(start(), 'led');
    const key = autosaveKey('u1');
    expect(saveAutosave(key, led.state.project, true, store)).toBe(true);

    const restored = loadAutosave(key, store);
    expect(restored?.unsaved).toBe(true);
    expect(restored?.project.circuit).toEqual(led.state.project.circuit);

    saveAutosave(key, led.state.project, false, store);
    expect(loadAutosave(key, store)?.unsaved).toBe(false);

    // Another user sees nothing of it.
    expect(loadAutosave(autosaveKey('u2'), store)).toBeNull();
    expect(loadAutosave(autosaveKey(null), store)).toBeNull();
  });

  it('treats a stored project without the flag as unsaved work', () => {
    const store = memoryStore({ k: JSON.stringify(storedProject()) });
    expect(loadAutosave('k', store)).toMatchObject({ unsaved: true });
  });

  it('checks what it restores like any other input', () => {
    const stored = storedProject();
    (stored.circuit as { parts: unknown[] }).parts.push({ id: 'x', type: 'warp-drive', label: 'W', x: 0, y: 0, props: {} });
    const store = memoryStore({
      good: JSON.stringify(stored),
      junk: '{{{{',
      old: JSON.stringify({ ...storedProject(), version: 0 }),
      empty: '',
    });
    expect(loadAutosave('good', store)?.project.circuit.parts).toHaveLength(3);
    expect(loadAutosave('junk', store)).toBeNull();
    expect(loadAutosave('old', store)).toBeNull();
    expect(loadAutosave('empty', store)).toBeNull();
    expect(loadAutosave('missing', store)).toBeNull();
  });

  it('does not fall over when storage is missing, full or broken', () => {
    const project = blankProject();
    expect(saveAutosave('k', project, true, null)).toBe(false);
    expect(loadAutosave('k', null)).toBeNull();

    const full: KeyValueStore = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => undefined,
    };
    expect(saveAutosave('k', project, true, full)).toBe(false);
    expect(loadAutosave('k', full)).toBeNull();
    expect(loadPrefs(full)).toEqual(DEFAULT_PREFS);
    expect(() => savePrefs(DEFAULT_PREFS, full)).not.toThrow();
  });
});

describe('persistence: screen preferences', () => {
  it('remembers the pane sizes and the mute switch', () => {
    const store = memoryStore();
    expect(loadPrefs(store)).toEqual(DEFAULT_PREFS);
    savePrefs({ codeWidth: 640, bottomHeight: 300, codeHidden: true, muted: true }, store);
    expect(loadPrefs(store)).toEqual({ codeWidth: 640, bottomHeight: 300, codeHidden: true, muted: true });
  });

  it('checks every field it reads', () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('wide')).toEqual(DEFAULT_PREFS);
    expect(parsePrefs([])).toEqual(DEFAULT_PREFS);
    expect(parsePrefs({ codeWidth: 'wide', bottomHeight: null, codeHidden: 'yes', muted: 1 })).toEqual(DEFAULT_PREFS);
    const clamped = parsePrefs({ codeWidth: 1e9, bottomHeight: -50, codeHidden: true, muted: false });
    expect(clamped.codeWidth).toBe(PREF_LIMITS.codeWidth.max);
    expect(clamped.bottomHeight).toBe(PREF_LIMITS.bottomHeight.min);
    expect(clamped.codeHidden).toBe(true);
    expect(parsePrefs({ codeWidth: 500.4 }).codeWidth).toBe(500);

    const store = memoryStore({ 'roboholic.arduino-lab.prefs': '{not json' });
    expect(loadPrefs(store)).toEqual(DEFAULT_PREFS);
  });
});

// ---------------------------------------------------------------------------
// Small helpers of the shell
// ---------------------------------------------------------------------------

describe('shell: model helpers', () => {
  it('finds free ids and labels', () => {
    expect(freeId('led-', new Set())).toBe('led-1');
    expect(freeId('led-', new Set(['led-1', 'led-2', 'led-4']))).toBe('led-3');
    expect(freeLabel('LED', new Set(['LED 1']))).toBe('LED 2');
    expect(uniqueLabel('Lamp', new Set())).toBe('Lamp');
    expect(uniqueLabel('Lamp', new Set(['Lamp', 'Lamp 2']))).toBe('Lamp 3');
  });

  it('tidies text', () => {
    expect(cleanText('  a \n b\t c  ', 20)).toBe('a b c');
    expect(cleanText('abcdef', 3)).toBe('abc');
    expect(cleanText('ab   cdef', 3)).toBe('ab');
    expect(cleanText('\u0000\u0007', 5)).toBe('');
  });

  it('coerces settings and controls', () => {
    const select = { key: 'c', label: 'C', kind: 'select', options: [{ value: 'a', label: 'A' }], default: 'a' } as const;
    expect(coerceProp({ ...select, options: [...select.options] }, 'a')).toBe('a');
    expect(coerceProp({ ...select, options: [...select.options] }, 'b')).toBeUndefined();
    const number = { key: 'n', label: 'N', kind: 'number', min: 0, max: 10, step: 0.5, default: 1 } as const;
    expect(coerceProp(number, 3.3)).toBe(3.5);
    expect(coerceProp(number, 99)).toBe(10);
    expect(coerceProp(number, '3')).toBeUndefined();
    expect(coerceProp({ key: 't', label: 'T', kind: 'toggle', default: false }, true)).toBe(true);
    expect(coerceProp({ key: 't', label: 'T', kind: 'toggle', default: false }, 'true')).toBeUndefined();

    const range = { key: 'r', label: 'R', kind: 'range', min: -10, max: 50, default: 24 } as const;
    expect(coerceControl(range, 24.5)).toBe(24.5);
    expect(coerceControl(range, -40)).toBe(-10);
    expect(coerceControl(range, false)).toBeUndefined();
    expect(coerceControl({ key: 'p', label: 'P', kind: 'momentary' }, true)).toBe(true);
    expect(coerceControl({ key: 'p', label: 'P', kind: 'momentary' }, 1)).toBeUndefined();
  });
});

describe('shell: output buffers', () => {
  it('keeps the newest serial text', () => {
    expect(appendSerial('ab', 'cd')).toBe('abcd');
    expect(appendSerial('ab', '')).toBe('ab');
    expect(appendSerial('abcdef', 'ghij', 5)).toBe('fghij');
    expect(appendSerial('', 'x'.repeat(SERIAL_LIMIT + 50)).length).toBe(SERIAL_LIMIT);
  });

  it('cuts old serial text at a line start when one is near', () => {
    const out = appendSerial('line one\nline two\nline three\n', 'line four\n', 25);
    expect(out).toBe('line three\nline four\n');
    expect(out.length).toBeLessThanOrEqual(25);
  });

  it('keeps the newest console messages', () => {
    const list = [{ level: 'info' as const, text: 'a' }];
    expect(appendMessages(list, [])).toBe(list);
    const more = Array.from({ length: CONSOLE_LIMIT + 20 }, (_, i) => ({ level: 'info' as const, text: `m${i}` }));
    const out = appendMessages(list, more);
    expect(out).toHaveLength(CONSOLE_LIMIT);
    expect(out[out.length - 1].text).toBe(`m${CONSOLE_LIMIT + 19}`);
    expect(appendMessages(list, more.slice(0, 2), 2).map((m) => m.text)).toEqual(['m0', 'm1']);
  });

  it('collects output between frames and hands it over once', () => {
    const buffer = new OutputBuffer();
    expect(buffer.empty).toBe(true);
    buffer.pushSerial('Hello ');
    buffer.pushSerial('world\n');
    buffer.pushConsole({ level: 'warn', text: 'careful' });
    expect(buffer.empty).toBe(false);
    expect(buffer.take()).toEqual({ serial: 'Hello world\n', messages: [{ level: 'warn', text: 'careful' }] });
    expect(buffer.empty).toBe(true);
    expect(buffer.take()).toEqual({ serial: '', messages: [] });
  });

  it('stays bounded when no frame comes for a long time (a tab in the background)', () => {
    const buffer = new OutputBuffer(1000, 50);
    for (let i = 0; i < 20000; i++) {
      buffer.pushSerial(`value ${i}\n`);
      buffer.pushConsole({ level: 'info', text: `m${i}` });
    }
    const out = buffer.take();
    expect(out.serial.length).toBeLessThanOrEqual(3000);
    expect(out.serial.endsWith('value 19999\n')).toBe(true);
    expect(out.messages.length).toBeLessThanOrEqual(100);
    expect(out.messages[out.messages.length - 1].text).toBe('m19999');
  });

  it('forgets what was cleared before it reached the screen', () => {
    const buffer = new OutputBuffer();
    buffer.pushSerial('old');
    buffer.pushConsole({ level: 'info', text: 'old' });
    buffer.clearSerial();
    expect(buffer.take()).toEqual({ serial: '', messages: [{ level: 'info', text: 'old' }] });
    buffer.pushSerial('new');
    buffer.pushConsole({ level: 'info', text: 'gone' });
    buffer.clearConsole();
    expect(buffer.take()).toEqual({ serial: 'new', messages: [] });
  });
});

describe('shell: keyboard shortcuts', () => {
  it('Ctrl or Cmd + Z / Shift+Z / Y undo and redo circuit edits when the student is not typing', () => {
    expect(shortcutFor(press('z', { ctrlKey: true }), false)).toBe('undo');
    expect(shortcutFor(press('z', { metaKey: true }), false)).toBe('undo');
    expect(shortcutFor(press('Z', { ctrlKey: true, shiftKey: true }), false)).toBe('redo');
    expect(shortcutFor(press('z', { metaKey: true, shiftKey: true }), false)).toBe('redo');
    expect(shortcutFor(press('y', { ctrlKey: true }), false)).toBe('redo');
  });

  it('leaves undo and redo to the text field or the editor the student is typing in', () => {
    expect(shortcutFor(press('z', { ctrlKey: true }), true)).toBeNull();
    expect(shortcutFor(press('Z', { ctrlKey: true, shiftKey: true }), true)).toBeNull();
    expect(shortcutFor(press('y', { ctrlKey: true }), true)).toBeNull();
  });

  it('Ctrl or Cmd + Enter starts or stops and Ctrl or Cmd + S saves, from anywhere', () => {
    for (const typing of [false, true]) {
      expect(shortcutFor(press('Enter', { ctrlKey: true }), typing)).toBe('toggleRun');
      expect(shortcutFor(press('Enter', { metaKey: true }), typing)).toBe('toggleRun');
      expect(shortcutFor(press('s', { ctrlKey: true }), typing)).toBe('save');
      expect(shortcutFor(press('S', { metaKey: true }), typing)).toBe('save');
    }
  });

  it('ignores plain keys and other combinations', () => {
    expect(shortcutFor(press('z'), false)).toBeNull();
    expect(shortcutFor(press('Enter'), false)).toBeNull();
    expect(shortcutFor(press('s'), false)).toBeNull();
    expect(shortcutFor(press('z', { ctrlKey: true, altKey: true }), false)).toBeNull();
    expect(shortcutFor(press('a', { ctrlKey: true }), false)).toBeNull();
    expect(shortcutFor(press('Enter', { ctrlKey: true, shiftKey: true }), false)).toBeNull();
  });
});

describe('shell: pins for the inspector', () => {
  const ids = (need: Parameters<typeof pinGroups>[0]) => pinGroups(need).flatMap((g) => g.pins.map((p) => p.id));
  const wirable = new Set(UNO_HEADER_PINS.filter((p) => p.net !== null).map((p) => p.id));

  it('offers the holes that suit each kind of terminal', () => {
    expect(ids({ need: 'power' })).toEqual(['5V', '3V3']);
    expect(ids({ need: 'ground' })).toEqual(['GND.1', 'GND.2', 'GND.3']);
    expect(ids({ need: 'analog' })).toEqual(['A0', 'A1', 'A2', 'A3', 'A4', 'A5']);
    expect(ids({ need: 'sda' })).toEqual(['A4', 'SDA']);
    expect(ids({ need: 'scl' })).toEqual(['A5', 'SCL']);

    const digital = ids({ need: 'digital' });
    expect(digital.slice(0, 12)).toEqual(['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13']);
    expect(digital).toHaveLength(20);
    expect(new Set(digital).size).toBe(20);
    expect(digital).not.toContain('5V');

    const led = ids({ need: 'digital', allowPower: true });
    expect(led).toEqual(expect.arrayContaining(['5V', '3V3', 'GND.1']));

    const pwm = ids({ need: 'pwm' });
    expect(pwm.slice(0, 6)).toEqual(['D3', 'D5', 'D6', 'D9', 'D10', 'D11']);
    expect(new Set(pwm).size).toBe(20);
  });

  it('only ever offers holes a wire can end on, each with a name', () => {
    for (const need of ['digital', 'analog', 'pwm', 'sda', 'scl', 'power', 'ground'] as const) {
      for (const group of pinGroups({ need, allowPower: true })) {
        expect(group.label.length).toBeGreaterThan(0);
        expect(group.pins.length).toBeGreaterThan(0);
        for (const pin of group.pins) {
          expect(wirable.has(pin.id), pin.id).toBe(true);
          expect(pin.label.length).toBeGreaterThan(0);
        }
      }
    }
    expect(offersPin(pinGroups({ need: 'analog' }), 'A3')).toBe(true);
    expect(offersPin(pinGroups({ need: 'analog' }), 'D3')).toBe(false);
  });

  it('names holes the way the board prints them', () => {
    expect(holeName('D7')).toBe('Pin 7');
    expect(holeName('D9')).toBe('Pin 9 ~');
    expect(holeName('D0')).toBe('Pin 0 (RX)');
    expect(holeName('A0')).toBe('A0');
    expect(holeName('5V')).toBe('5V');
    expect(holeName('3V3')).toBe('3.3V');
    expect(holeName('GND.1')).toBe('GND');
    expect(holeName('GND.3')).toBe('GND (top row)');
    expect(holeName('nowhere')).toBe('nowhere');
    // Every wirable hole has a name of its own.
    const names = [...wirable].map(holeName);
    expect(new Set(names).size).toBe(names.length);
  });

  it('says which parts already use a numbered pin, and where a wire goes', () => {
    const a = add(start(), 'led');
    const b = add(a.state, 'button');
    const state = run(
      b.state,
      { type: 'connect', partId: a.part.id, terminal: 'sig', pin: 'D13' },
      { type: 'connect', partId: b.part.id, terminal: 'sig', pin: 'D13' },
    );
    const users = pinUsers(state.project.circuit);
    expect(users.get('D13')?.map((u) => u.label)).toEqual(['LED 1', 'Button 1']);
    // Supply pins are shared by design and are not listed.
    expect(users.has('GND')).toBe(false);
    expect(users.has('5V')).toBe(false);

    const wire = wireOn(state, a.part.id, 'sig')!;
    expect(wireWords(state.project.circuit, wire)).toBe('LED 1 (S) to Pin 13');
    expect(wireWords({ board: 'uno', parts: [], wires: [] }, wire)).toBe('A part to Pin 13');
  });
});

describe('shell: palette tiles', () => {
  const tiles = paletteTiles(PART_MODULES);

  it('has one tile per part type, or one per variant for a type with variants', () => {
    const expected = PART_MODULES.reduce((n, m) => n + (m.def.variants?.length || 1), 0);
    expect(tiles).toHaveLength(expected);
    expectUnique(tiles.map((t) => t.key));
    for (const tile of tiles) {
      expect(tile.key).toMatch(/^[a-z0-9-]+$/);
      expect(tile.name.length).toBeGreaterThan(0);
      expect(tile.description.length).toBeGreaterThan(0);
    }
    const led = tiles.find((t) => t.module.def.type === 'led')!;
    expect(led).toMatchObject({ name: 'LED', props: { color: 'red' } });
    expect(led.variant).toBeUndefined();

    const sensors = tiles.filter((t) => t.module.def.type === 'digital-sensor');
    const def = partModule('digital-sensor')!.def;
    expect(sensors.map((t) => t.variant)).toEqual(def.variants!.map((v) => v.name));
    expect(sensors[0].props).toEqual({ ...defaultProps(def), ...def.variants![0].props });
  });

  it('every tile makes the part it shows', () => {
    for (const tile of tiles) {
      const { part } = add(start(), tile.module.def.type, tile.variant);
      expect(part.type, tile.name).toBe(tile.module.def.type);
      expect(part.props, tile.name).toEqual(tile.props);
    }
  });

  it('a variant only presets settings the part type really has (so a saved project keeps them)', () => {
    for (const partMod of PART_MODULES) {
      const keys = new Set(partMod.def.props.map((p) => p.key));
      for (const variant of partMod.def.variants ?? []) {
        for (const key of Object.keys(variant.props)) expect(keys.has(key), `${partMod.def.type} / ${variant.name} / ${key}`).toBe(true);
      }
    }
  });

  it('puts every tile in one of the palette groups', () => {
    const groups = groupTiles(tiles);
    expect(groups.reduce((n, g) => n + g.tiles.length, 0)).toBe(tiles.length);
    expect(groups.map((g) => g.title)).toEqual(CATEGORY_TITLES.map((c) => c.title).filter((title) => groups.some((g) => g.title === title)));
    expect(groups.map((g) => g.title)).toEqual(expect.arrayContaining(['Outputs', 'Inputs', 'Sensors', 'Displays', 'Motion']));
    expect(groupTiles([])).toEqual([]);
  });

  it('searches names and descriptions, every word counting', () => {
    expect(searchTiles(tiles, '')).toHaveLength(tiles.length);
    expect(searchTiles(tiles, '   ')).toHaveLength(tiles.length);
    expect(searchTiles(tiles, 'servo').map((t) => t.module.def.type)).toContain('servo');
    expect(searchTiles(tiles, 'SERVO').map((t) => t.module.def.type)).toContain('servo');
    expect(searchTiles(tiles, 'lcd').map((t) => t.module.def.type)).toEqual(['lcd-i2c']);
    expect(searchTiles(tiles, 'rgb led').every((t) => t.module.def.type === 'rgb-led')).toBe(true);
    expect(searchTiles(tiles, 'zzzz-no-such-part')).toEqual([]);
  });
});

describe('shell: wording', () => {
  it('shows the running clock in seconds', () => {
    expect(formatRunTime(0)).toBe('0.0 s');
    expect(formatRunTime(1234)).toBe('1.2 s');
    expect(formatRunTime(999)).toBe('0.9 s');
    expect(formatRunTime(75_350)).toBe('75.3 s');
    expect(formatRunTime(-5)).toBe('0.0 s');
    expect(formatRunTime(Number.NaN)).toBe('0.0 s');
  });

  it('counts things in words and badges', () => {
    expect(plural(1, 'problem')).toBe('1 problem');
    expect(plural(3, 'problem')).toBe('3 problems');
    expect(plural(0, 'error')).toBe('0 errors');
    expect(badgeText(0)).toBe('');
    expect(badgeText(-2)).toBe('');
    expect(badgeText(7)).toBe('7');
    expect(badgeText(99)).toBe('99');
    expect(badgeText(250)).toBe('99+');
  });
});

// ---------------------------------------------------------------------------
// The components, as far as they can be checked without a browser: their
// first render (no effects, no events).
// ---------------------------------------------------------------------------

describe('shell: first render', () => {
  const nothing = (): void => undefined;

  it('the palette lists every tile by name, as a button', () => {
    const html = renderToStaticMarkup(createElement(Palette, { disabled: false, onAdd: nothing }));
    const tiles = paletteTiles(PART_MODULES);
    expect(html.match(/<button/g)!.length).toBe(tiles.length);
    for (const tile of tiles) expect(html, tile.name).toContain(`Add ${tile.name.replace(/&/g, '&amp;')}.`);
    for (const title of ['Outputs', 'Inputs', 'Sensors', 'Displays', 'Motion']) expect(html).toContain(title);
    expect(html).toContain('Search the parts');
    expect(html).not.toContain('disabled=""');
    // The tiles draw the real parts.
    expect(html.match(/<svg/g)!.length).toBeGreaterThanOrEqual(tiles.length);

    const locked = renderToStaticMarkup(createElement(Palette, { disabled: true, onAdd: nothing }));
    expect(locked.match(/disabled=""/g)!.length).toBe(tiles.length);
    expect(locked).toContain('Stop the simulation to add parts');
  });

  const inspectorProps = (state: LabState) => ({
    circuit: state.project.circuit,
    selection: state.selection,
    issues: selectIssues(state),
    onRenamePart: nothing,
    onSetProp: nothing,
    onConnect: nothing,
    onDisconnect: nothing,
    onSetWireColor: nothing,
    onDelete: nothing,
    onClose: nothing,
  });

  it('the inspector shows a part: name, settings, one pin drop-down per terminal, what to fix', () => {
    const button = add(start(), 'button');
    const state = labReducer(button.state, { type: 'connect', partId: button.part.id, terminal: 'sig', pin: 'D2' });
    const html = renderToStaticMarkup(createElement(Inspector, inspectorProps(state)));
    expect(html).toContain('value="Button 1"');
    // Two settings and three terminals: five drop-downs.
    expect(html.match(/<select/g)!.length).toBe(5);
    expect(html).toContain('Not connected');
    expect(html).toContain('<option value="D2" selected="">Pin 2</option>');
    expect(html).toContain('<option value="5V" selected="">5V</option>');
    expect(html).toContain('<option value="GND.1" selected="">GND</option>');
    expect(html).toContain('Delete this part');
    expect(html).not.toContain('To fix');

    // Unplug the signal: the problem is listed, and the drop-down says "Not connected".
    const unplugged = labReducer(state, { type: 'disconnect', partId: button.part.id, terminal: 'sig' });
    const broken = renderToStaticMarkup(createElement(Inspector, inspectorProps(unplugged)));
    expect(broken).toContain('To fix');
    expect(broken).toContain('Problem: ');
    expect(broken).toContain('is not connected');
  });

  it('the inspector says which other part already uses a pin', () => {
    const a = add(start(), 'led');
    const b = add(a.state, 'led');
    const state = labReducer(b.state, { type: 'connect', partId: a.part.id, terminal: 'sig', pin: 'D13' });
    // LED 2 is selected (added last): its drop-down marks pin 13 as taken by LED 1.
    const html = renderToStaticMarkup(createElement(Inspector, inspectorProps(state)));
    expect(html).toContain('Pin 13 (used by LED 1)');
    // An LED may also go straight to power.
    expect(html).toContain('Always on or off');
  });

  it('the inspector tells which library a part needs', () => {
    const servo = add(start(), 'servo');
    const html = renderToStaticMarkup(createElement(Inspector, inspectorProps(servo.state)));
    expect(html).toContain('#include &lt;Servo.h&gt;');
  });

  it('the inspector shows a wire: where it goes, its colour, delete', () => {
    const led = add(start(), 'led');
    let state = labReducer(led.state, { type: 'connect', partId: led.part.id, terminal: 'sig', pin: 'D13' });
    const wire = wireOn(state, led.part.id, 'sig')!;
    state = labReducer(state, { type: 'select', selection: { kind: 'wire', id: wire.id } });
    const html = renderToStaticMarkup(createElement(Inspector, inspectorProps(state)));
    expect(html).toContain('LED 1 (S) to Pin 13');
    expect(html).toContain('Automatic');
    expect(html).toContain('aria-label="Blue"');
    expect(html).toContain('Delete this wire');
    // No colour of its own yet: "Automatic" is the pressed one, and only that.
    expect(html.match(/aria-pressed="true"/g)!.length).toBe(1);

    const blue = labReducer(state, { type: 'setWireColor', wireId: wire.id, color: '#2563EB' });
    const coloured = renderToStaticMarkup(createElement(Inspector, inspectorProps(blue)));
    expect(coloured).toMatch(/aria-label="Blue" aria-pressed="true"/);
  });

  it('the inspector shows nothing without a selection, or for a selection that is gone', () => {
    const led = add(start(), 'led');
    const none = labReducer(led.state, { type: 'select', selection: null });
    expect(renderToStaticMarkup(createElement(Inspector, inspectorProps(none)))).toBe('');
    const gone = { ...inspectorProps(none), selection: { kind: 'part' as const, id: 'ghost' } };
    expect(renderToStaticMarkup(createElement(Inspector, gone))).toBe('');
  });

  it('the examples menu starts closed, as a button', () => {
    const html = renderToStaticMarkup(createElement(ExamplesMenu, { examples: EXAMPLES, onPick: nothing }));
    expect(html).toContain('Examples');
    expect(html).toContain('aria-expanded="false"');
    expect(html.match(/<button/g)!.length).toBe(1);
  });

  const topBarProps = {
    name: 'Night light',
    onRename: nothing,
    unsaved: false,
    onNew: nothing,
    onOpen: nothing,
    onSave: nothing,
    examples: EXAMPLES,
    onPickExample: nothing,
    canUndo: false,
    canRedo: false,
    onUndo: nothing,
    onRedo: nothing,
    mode: 'code' as const,
    onMode: nothing,
    codeHidden: false,
    onToggleCode: nothing,
    running: false,
    starting: false,
    onStart: nothing,
    onStop: nothing,
    getMillis: () => 12_340,
    muted: false,
    onToggleMute: nothing,
    onUpload: nothing,
  };

  it('the top bar offers Start when stopped, and Stop with the clock when running', () => {
    const stopped = renderToStaticMarkup(createElement(TopBar, topBarProps));
    expect(stopped).toContain('Night light');
    expect(stopped).toContain('href="/dashboard"');
    expect(stopped).toContain('Start simulation');
    expect(stopped).not.toContain('>Stop<');
    expect(stopped).toContain('Upload');
    for (const label of ['New project', 'Open a project file', 'Save the project to a file', 'Mute the buzzer']) {
      expect(stopped, label).toContain(`aria-label="${label}`);
    }
    // Nothing to undo or redo yet: both buttons are disabled, and only those two.
    expect(stopped.match(/disabled=""/g)!.length).toBe(2);
    // Code is the pressed half of the Code | Blocks switch.
    expect(stopped).toMatch(/aria-pressed="true"[^>]*>(<svg.*?<\/svg>)?Code</);

    const running = renderToStaticMarkup(createElement(TopBar, { ...topBarProps, running: true, canUndo: true, canRedo: true }));
    expect(running).toContain('Stop');
    expect(running).not.toContain('Start simulation');
    expect(running).toContain('12.3 s');
    // The circuit is locked while running: no undo or redo even though there is history.
    expect(running.match(/disabled=""/g)!.length).toBe(2);

    const blocks = renderToStaticMarkup(createElement(TopBar, { ...topBarProps, mode: 'blocks' as const, unsaved: true, muted: true }));
    expect(blocks).toMatch(/aria-pressed="true"[^>]*>(<svg.*?<\/svg>)?Blocks</);
    expect(blocks).toContain('changes that are not in a file yet');
  });

  it('the whole screen draws its first frame in demo mode: top bar, palette, canvas, editor and the three output tabs', () => {
    const html = renderToStaticMarkup(createElement(AuthProvider, null, createElement(ArduinoLab)));
    expect(html).toContain('My circuit');
    expect(html).toContain('Start simulation');
    expect(html).toContain('Add LED.');
    for (const tab of ['Serial Monitor', 'Console', 'Wiring']) expect(html).toContain(tab);
    expect(html.match(/role="tab"/g)!.length).toBe(3);
    expect(html.match(/role="tabpanel"/g)!.length).toBe(3);
    expect(html.match(/role="separator"/g)!.length).toBe(2);
    expect(html.match(/aria-selected="true"/g)!.length).toBe(1);
    // Nothing is selected and nothing is open at the start.
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('Delete this part');
    expect(html).not.toContain('ran into a problem');
  });
});
