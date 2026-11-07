/**
 * What Blocks mode knows about the student's own parts (docs/ARDUINO_LAB.md
 * §10, "BlocksEditor"): which parts a block may choose, the names they get in
 * the generated sketch, the pin constants and `pinMode` lines their
 * terminals need, the libraries and objects they need, and what is wrong
 * when a block cannot drive its part ("LED 1 is not wired yet").
 *
 * Nothing in this file touches Blockly: the generator, the part drop-down
 * and the editor's warnings all build on these functions.
 */
import { checkCircuit, effectiveProps, resolveTerminals, type ResolvedTerminal } from '../circuit/build';
import { partModule } from '../circuit/catalog';
import { neoPixelCount, rgbLedCommonOf } from '../circuit/parts/lights';
import { lcdAddress, lcdAddressName } from '../circuit/parts/modules';
import { PWM_NETS, netCodeName, netToPin } from '../circuit/types';
import type { Circuit, CircuitIssue, NetId, Part, PartProps } from '../circuit/types';

// ---------------------------------------------------------------------------
// Kinds of part a block can choose
// ---------------------------------------------------------------------------

/** The kinds of part a block's drop-down offers. */
export type PartKind =
  | 'led'
  | 'rgb'
  | 'neopixel'
  | 'relay'
  | 'display'
  | 'buzzer'
  | 'servo'
  | 'motor'
  | 'button'
  | 'switch'
  | 'pot'
  | 'ldr'
  | 'dsensor'
  | 'asensor'
  | 'joystick'
  | 'ultrasonic'
  | 'dht'
  | 'lcd';

/** How a kind of part is named to a student and which part types belong to it. */
export interface PartKindInfo {
  /** Part types (`PartDef.type`) the drop-down offers. */
  types: readonly string[];
  /** Short name: 'LED' gives "no LED yet". */
  name: string;
  /** With its article: 'an LED' gives "Add an LED to the circuit". */
  noun: string;
}

/** Every kind of part, with its part types and its names. */
export const PART_KINDS: Readonly<Record<PartKind, PartKindInfo>> = {
  led: { types: ['led'], name: 'LED', noun: 'an LED' },
  rgb: { types: ['rgb-led'], name: 'RGB LED', noun: 'an RGB LED' },
  neopixel: { types: ['neopixel'], name: 'NeoPixel', noun: 'a NeoPixel' },
  relay: { types: ['relay'], name: 'relay', noun: 'a relay' },
  display: { types: ['seven-seg'], name: '7-segment display', noun: 'a 7-segment display' },
  buzzer: { types: ['buzzer'], name: 'buzzer', noun: 'a buzzer' },
  servo: { types: ['servo'], name: 'servo', noun: 'a servo' },
  motor: { types: ['dc-motor'], name: 'motor', noun: 'a DC motor' },
  button: { types: ['button'], name: 'button', noun: 'a push button' },
  switch: { types: ['slide-switch'], name: 'switch', noun: 'a slide switch' },
  pot: { types: ['potentiometer'], name: 'potentiometer', noun: 'a potentiometer' },
  ldr: { types: ['ldr'], name: 'light sensor', noun: 'a light sensor' },
  dsensor: { types: ['digital-sensor'], name: 'sensor', noun: 'a digital sensor' },
  asensor: { types: ['analog-sensor'], name: 'sensor', noun: 'an analog sensor' },
  joystick: { types: ['joystick'], name: 'joystick', noun: 'a joystick' },
  ultrasonic: { types: ['ultrasonic'], name: 'ultrasonic sensor', noun: 'an ultrasonic sensor' },
  dht: { types: ['dht'], name: 'DHT sensor', noun: 'a temperature & humidity sensor' },
  lcd: { types: ['lcd-i2c'], name: 'LCD', noun: 'an LCD' },
};

/** True for a string that names a kind of part. */
export function isPartKind(value: unknown): value is PartKind {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PART_KINDS, value);
}

/** Value of a part drop-down that has no part chosen (there was none of that kind in the circuit). */
export const NO_PART = '(none)';

/** One entry of a part drop-down. */
export interface PartOption {
  id: string;
  label: string;
}

/** The parts of a kind in the circuit, in circuit order: what a part drop-down offers. */
export function partOptions(circuit: Circuit, kind: PartKind): PartOption[] {
  const types = PART_KINDS[kind].types;
  return circuit.parts.filter((p) => types.includes(p.type)).map((p) => ({ id: p.id, label: p.label }));
}

// ---------------------------------------------------------------------------
// Names in the sketch
// ---------------------------------------------------------------------------

/** How one part is named in the generated sketch. */
export interface PartCodeNames {
  /** Name of its library object: `servo1`, `lcd1`. */
  object: string;
  /** Start of its pin constants: `LED_1` gives `LED_1_PIN`. */
  constant: string;
}

/** The words of a label, accents removed: 'Feu rouge 2' → ['Feu', 'rouge', '2']. */
function labelWords(label: string): string[] {
  return label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w.length > 0);
}

/** `LED 1` → `led1`, `Light sensor 1` → `lightSensor1`. */
function camelName(words: readonly string[]): string {
  const name = words
    .map((w, i) => (i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join('');
  return /^[a-z]/.test(name) ? name : `part${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/** `LED 1` → `LED_1`. */
function constantName(words: readonly string[]): string {
  const name = words.map((w) => w.toUpperCase()).join('_');
  return /^[A-Z]/.test(name) ? name : `PART_${name}`;
}

/**
 * The names every part of the circuit has in a generated sketch, from its
 * label: `LED 1` is `led1` / `LED_1`. Names are unique and never one of
 * `reserved` (C++ keywords, Arduino functions); a clash gets `_2`, `_3`, …
 * Every part is named, used or not, so a name never changes because a block
 * was added somewhere else.
 */
export function partCodeNames(circuit: Circuit, reserved: ReadonlySet<string> = new Set()): Map<string, PartCodeNames> {
  const objects = new Set<string>();
  const constants = new Set<string>();
  const unique = (base: string, taken: Set<string>): string => {
    let name = base;
    for (let n = 2; taken.has(name) || reserved.has(name); n++) name = `${base}_${n}`;
    taken.add(name);
    return name;
  };
  const out = new Map<string, PartCodeNames>();
  for (const part of circuit.parts) {
    const words = labelWords(part.label);
    const fallback = labelWords(partModule(part.type)?.def.labelPrefix ?? 'part');
    const use = words.length > 0 ? words : fallback.length > 0 ? fallback : ['part'];
    out.set(part.id, { object: unique(camelName(use), objects), constant: unique(constantName(use), constants) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pins, modes and libraries
// ---------------------------------------------------------------------------

/** How `setup()` prepares a pin. */
export type PinModeName = 'OUTPUT' | 'INPUT' | 'INPUT_PULLUP';

/** What a terminal becomes in the sketch: the end of its pin constant's name and its `pinMode`. */
export interface TerminalCode {
  /** `PIN` for a part with one signal, else `RED`, `TRIG`, `X`, … */
  suffix: string;
  /** Null when a library or `analogRead` takes care of the pin. */
  mode: PinModeName | null;
}

/** A button or a switch without a resistor on the module needs the UNO's own pull-up. */
function contactMode(props: PartProps): PinModeName {
  return props.wiring === 'none' ? 'INPUT_PULLUP' : 'INPUT';
}

/** The pin constant suffix and pin mode of every signal terminal of every part type. */
const TERMINAL_CODE: Readonly<Record<string, Readonly<Record<string, (props: PartProps) => TerminalCode>>>> = {
  led: { sig: () => ({ suffix: 'PIN', mode: 'OUTPUT' }) },
  'rgb-led': {
    r: () => ({ suffix: 'RED', mode: 'OUTPUT' }),
    g: () => ({ suffix: 'GREEN', mode: 'OUTPUT' }),
    b: () => ({ suffix: 'BLUE', mode: 'OUTPUT' }),
  },
  neopixel: { din: () => ({ suffix: 'PIN', mode: null }) },
  buzzer: { sig: () => ({ suffix: 'PIN', mode: 'OUTPUT' }) },
  relay: { in: () => ({ suffix: 'PIN', mode: 'OUTPUT' }) },
  'seven-seg': {
    data: () => ({ suffix: 'DATA', mode: 'OUTPUT' }),
    latch: () => ({ suffix: 'LATCH', mode: 'OUTPUT' }),
    clock: () => ({ suffix: 'CLOCK', mode: 'OUTPUT' }),
  },
  button: { sig: (props) => ({ suffix: 'PIN', mode: contactMode(props) }) },
  'slide-switch': { sig: (props) => ({ suffix: 'PIN', mode: contactMode(props) }) },
  potentiometer: { sig: () => ({ suffix: 'PIN', mode: null }) },
  ldr: { sig: () => ({ suffix: 'PIN', mode: null }) },
  'digital-sensor': { out: () => ({ suffix: 'PIN', mode: 'INPUT' }) },
  'analog-sensor': { out: () => ({ suffix: 'PIN', mode: null }) },
  joystick: {
    vrx: () => ({ suffix: 'X', mode: null }),
    vry: () => ({ suffix: 'Y', mode: null }),
    sw: () => ({ suffix: 'BUTTON', mode: 'INPUT_PULLUP' }),
  },
  servo: { sig: () => ({ suffix: 'PIN', mode: null }) },
  'dc-motor': { sig: () => ({ suffix: 'PIN', mode: 'OUTPUT' }) },
  ultrasonic: {
    trig: () => ({ suffix: 'TRIG', mode: 'OUTPUT' }),
    echo: () => ({ suffix: 'ECHO', mode: 'INPUT' }),
  },
  dht: { data: () => ({ suffix: 'PIN', mode: null }) },
};

/** The pin constant suffix and `pinMode` of one terminal, or null for a terminal that is not a signal. */
export function terminalCode(part: Part, terminal: string): TerminalCode | null {
  const make = TERMINAL_CODE[part.type]?.[terminal];
  if (!make) return null;
  const def = partModule(part.type)?.def;
  return make(def ? effectiveProps(def, part) : part.props);
}

/** How a sketch names the pin a terminal is wired to (`8`, `A0`), or null when it is not on a numbered pin. */
export function terminalPin(circuit: Circuit, part: Part, terminal: string): string | null {
  const net = resolveTerminals(circuit, part).find((t) => t.def.id === terminal)?.net ?? null;
  return net !== null && netToPin(net) !== null ? netCodeName(net) : null;
}

/** The `pinMode` a part wired to this pin would want (a button without resistor wants INPUT_PULLUP), or null. */
export function circuitPinMode(circuit: Circuit, pin: string): PinModeName | null {
  for (const part of circuit.parts) {
    for (const t of resolveTerminals(circuit, part)) {
      if (t.net === null || netToPin(t.net) === null || netCodeName(t.net) !== pin) continue;
      const code = terminalCode(part, t.def.id);
      if (code?.mode) return code.mode;
    }
  }
  return null;
}

/** A library a part type needs, with how its object is declared and started. */
export interface PartLibrary {
  /** Headers, in the order they are included. */
  includes: readonly string[];
  /** The global declaration, given the object's name and its pin constants by terminal id. */
  declare(object: string, pins: Readonly<Record<string, string>>, props: PartProps): string;
  /** Lines for `setup()`. */
  setup(object: string, pins: Readonly<Record<string, string>>): string[];
}

/** The part types that are driven through a library object. */
export const PART_LIBRARIES: Readonly<Record<string, PartLibrary>> = {
  'lcd-i2c': {
    includes: ['Wire.h', 'LiquidCrystal_I2C.h'],
    declare: (object, _pins, props) => `LiquidCrystal_I2C ${object}(${lcdAddressName(lcdAddress(props))}, 16, 2);`,
    setup: (object) => [`${object}.init();`, `${object}.backlight();`],
  },
  servo: {
    includes: ['Servo.h'],
    declare: (object) => `Servo ${object};`,
    setup: (object, pins) => [`${object}.attach(${pins['sig'] ?? '0'});`],
  },
  dht: {
    includes: ['DHT.h'],
    declare: (object, pins, props) => `DHT ${object}(${pins['data'] ?? '0'}, ${props.model === 'DHT22' ? 'DHT22' : 'DHT11'});`,
    setup: (object) => [`${object}.begin();`],
  },
  neopixel: {
    includes: ['Adafruit_NeoPixel.h'],
    declare: (object, pins, props) =>
      `Adafruit_NeoPixel ${object}(${neoPixelCount(props)}, ${pins['din'] ?? '0'}, NEO_GRB + NEO_KHZ800);`,
    setup: (object) => [`${object}.begin();`, `${object}.show();`],
  },
};

/** The order headers are included in, whatever order the parts come in. */
export const INCLUDE_ORDER: readonly string[] = ['Wire.h', 'LiquidCrystal_I2C.h', 'Servo.h', 'DHT.h', 'Adafruit_NeoPixel.h'];

/** The settings of a part merged over its type's defaults. */
export function partProps(part: Part): PartProps {
  const def = partModule(part.type)?.def;
  return def ? effectiveProps(def, part) : part.props;
}

/** True when an RGB LED lights a colour with LOW (common anode). */
export function rgbIsAnode(part: Part): boolean {
  return rgbLedCommonOf(partProps(part)) === 'anode';
}

// ---------------------------------------------------------------------------
// What is wrong with a block's part
// ---------------------------------------------------------------------------

/** What a block needs from its part. */
export interface PartNeeds {
  kind: PartKind;
  /** Terminals the block reads or drives: each must be on a numbered pin. */
  terminals: readonly string[];
  /** Terminals the block uses with `analogWrite`: a pin without ~ gives a warning. */
  pwm?: readonly string[];
}

/** Something to tell the student about a block. An 'error' block generates a comment instead of code. */
export interface BlockProblem {
  severity: 'error' | 'warning';
  message: string;
}

/** "5V", "3.3V", "GND". */
function powerWords(net: NetId): string {
  return net === '3V3' ? '3.3V' : net;
}

/** The terminal of a part, resolved. */
function findTerminal(terminals: readonly ResolvedTerminal[], id: string): ResolvedTerminal | undefined {
  return terminals.find((t) => t.def.id === id);
}

/**
 * Why a block cannot drive the part chosen in its drop-down, or a warning
 * worth showing on it; null when all is well.
 *
 *  - no part chosen, or the part is gone from the circuit: error;
 *  - the part has a wiring error (it would not work in the simulator either): error;
 *  - a terminal the block needs is not on a numbered pin (an LED wired
 *    straight to 5V, a joystick whose SW pin is free): error;
 *  - `analogWrite` on a pin without ~: warning (it is only on or off).
 *
 * `issues` is `checkCircuit(circuit)`, passed in so a workspace full of
 * blocks checks the circuit once.
 */
export function partProblem(
  circuit: Circuit,
  partId: string,
  needs: PartNeeds,
  issues: readonly CircuitIssue[] = checkCircuit(circuit),
): BlockProblem | null {
  const info = PART_KINDS[needs.kind];
  if (!partId || partId === NO_PART) {
    return { severity: 'error', message: `Add ${info.noun} to the circuit, then choose it in this block.` };
  }
  const part = circuit.parts.find((p) => p.id === partId);
  if (!part || !info.types.includes(part.type)) {
    return {
      severity: 'error',
      message: `The ${info.name} this block used is not in the circuit any more. Choose another one, or add ${info.noun}.`,
    };
  }

  const error = issues.find((i) => i.partId === part.id && i.severity === 'error');
  if (error) {
    const prefix = `${part.label}: `;
    const detail = error.message.startsWith(prefix) ? error.message.slice(prefix.length) : error.message;
    return { severity: 'error', message: `${part.label} is not ready yet. ${detail}` };
  }

  const terminals = resolveTerminals(circuit, part);
  for (const id of needs.terminals) {
    const t = findTerminal(terminals, id);
    if (!t) continue;
    if (t.net === null) {
      return {
        severity: 'error',
        message: `${part.label}: ${t.def.label} is not connected. Wire it to a numbered pin so this block can use it.`,
      };
    }
    if (netToPin(t.net) === null) {
      return {
        severity: 'error',
        message: `${part.label} is wired to ${powerWords(t.net)}, so the Arduino cannot switch it. Move its ${t.def.label} wire to a numbered pin.`,
      };
    }
  }
  for (const id of needs.pwm ?? []) {
    const net = findTerminal(terminals, id)?.net ?? null;
    if (net !== null && netToPin(net) !== null && !PWM_NETS.includes(net)) {
      return {
        severity: 'warning',
        message: `Pin ${netCodeName(net)} has no ~, so ${part.label} can only be fully on or off. Use a ~ pin (3, 5, 6, 9, 10 or 11) for the steps in between.`,
      };
    }
  }
  return null;
}

/** "LED 1 is on pin 8." / "RGB LED 1: R on pin 9, G on pin 10, B on pin 11." — for tooltips. */
export function describeWiring(circuit: Circuit, partId: string): string {
  const part = circuit.parts.find((p) => p.id === partId);
  if (!part) return '';
  const signals = resolveTerminals(circuit, part).filter((t) => TERMINAL_CODE[part.type]?.[t.def.id]);
  const wired = signals.filter((t) => t.net !== null && netToPin(t.net) !== null);
  if (wired.length === 0) return signals.length > 0 ? `${part.label} is not wired to a pin yet.` : '';
  if (signals.length === 1) return `${part.label} is on pin ${netCodeName(wired[0].net as NetId)}.`;
  return `${part.label}: ${wired.map((t) => `${t.def.label} on pin ${netCodeName(t.net as NetId)}`).join(', ')}.`;
}
