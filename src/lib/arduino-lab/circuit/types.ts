/**
 * Circuit model for the Arduino Lab: an Arduino UNO, a set of parts placed on
 * the canvas, and the wires between part terminals and the UNO's header pins.
 *
 * This file is the binding contract between the part library
 * (`circuit/parts/*`), the circuit builder (`circuit/build.ts`), the simulator
 * session and the UI. See docs/ARDUINO_LAB.md before changing it.
 */
import type { Peripheral } from '../engine/types';
import type { Board } from '../engine/runtime/board';

// ---------------------------------------------------------------------------
// Nets and header pins
// ---------------------------------------------------------------------------

/** What a wire can end on: an I/O pin of the UNO or one of its power pins. */
export type NetId =
  | 'D0' | 'D1' | 'D2' | 'D3' | 'D4' | 'D5' | 'D6' | 'D7' | 'D8' | 'D9' | 'D10' | 'D11' | 'D12' | 'D13'
  | 'A0' | 'A1' | 'A2' | 'A3' | 'A4' | 'A5'
  | '5V' | '3V3' | 'GND' | 'VIN';

/** The twenty I/O nets, in engine pin order (index = engine pin number). */
export const IO_NETS: readonly NetId[] = [
  'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13',
  'A0', 'A1', 'A2', 'A3', 'A4', 'A5',
];

/** Nets that can do `analogRead`. */
export const ANALOG_NETS: readonly NetId[] = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
/** Nets that can do `analogWrite` (hardware PWM on the UNO). */
export const PWM_NETS: readonly NetId[] = ['D3', 'D5', 'D6', 'D9', 'D10', 'D11'];
/** Nets that are not I/O pins. */
export const POWER_NETS: readonly NetId[] = ['5V', '3V3', 'GND', 'VIN'];

/** Engine pin number (0..19) of an I/O net, or null for a power net. */
export function netToPin(net: NetId): number | null {
  const i = IO_NETS.indexOf(net);
  return i < 0 ? null : i;
}

/** The I/O net of an engine pin number (0..19). */
export function pinToNet(pin: number): NetId {
  const net = IO_NETS[pin];
  if (!net) throw new RangeError(`pin ${pin} is not a pin of the UNO`);
  return net;
}

/** How a sketch names a net: `13`, `A0`. Power nets have no name in code. */
export function netCodeName(net: NetId): string {
  if (net.startsWith('D')) return net.slice(1);
  return net;
}

/** One hole of the UNO's pin headers. Several holes can share a net (three GNDs; SDA is A4). */
export interface HeaderPin {
  /** Unique id of the hole: 'D13', 'A0', '5V', '3V3', 'VIN', 'GND.1', 'GND.2', 'GND.3', 'SDA', 'SCL', 'AREF', 'IOREF', 'RESET', 'NC'. */
  id: string;
  /** Text printed on the board next to the hole. */
  label: string;
  /** Net the hole belongs to; null means it cannot take a wire (AREF, IOREF, RESET, NC). */
  net: NetId | null;
  /** Centre of the hole in board-local pixels. */
  x: number;
  y: number;
  /** Which header row the hole sits in. */
  edge: 'top' | 'bottom';
  /** The pin has hardware PWM (printed with a ~). */
  pwm?: boolean;
}

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

/**
 * What a terminal has to be wired to for the part to work.
 *  - 'digital'  any numbered pin (D0–D13 or A0–A5)
 *  - 'analog'   A0–A5 (the part is read with analogRead)
 *  - 'pwm'      any numbered pin, with a warning unless it is a ~PWM pin
 *  - 'sda'      A4 (or the SDA hole)        - 'scl'  A5 (or the SCL hole)
 *  - 'power'    5V (3V3 gives a warning)     - 'ground'  GND
 */
export type TerminalNeed = 'digital' | 'analog' | 'pwm' | 'sda' | 'scl' | 'power' | 'ground';

export interface TerminalDef {
  /** Stable id used by wires: 'sig', 'vcc', 'gnd', 'trig', … */
  id: string;
  /** Text printed above the pin: 'S', '+', '−', 'TRIG', … */
  label: string;
  need: TerminalNeed;
  /**
   * True when the PART drives the wire (a sensor output, a button); false
   * when it only listens (an LED, a servo). Two driving terminals on one pin
   * is an error; power, ground and I2C terminals ignore this.
   */
  drives?: boolean;
  /** The part works without this wire. */
  optional?: boolean;
  /**
   * The terminal may also be wired straight to 5V / 3V3 / GND instead of a
   * numbered pin (an LED wired to 5V is simply always on). Only meaningful for
   * 'digital' and 'pwm' terminals.
   */
  allowPower?: boolean;
  /** Where the wire attaches, in part-local pixels (see `rowTerminals`). */
  x: number;
  y: number;
}

export type PropValue = string | number | boolean;
/** Settings chosen when the circuit is built (LED colour, DHT model, …). */
export type PartProps = Record<string, PropValue>;
/** Positions of the live controls (slider values, pressed buttons). */
export type PartValues = Record<string, number | boolean>;

/** A setting shown in the inspector while the circuit is being edited. */
export type PropDef =
  | { key: string; label: string; kind: 'select'; options: { value: string; label: string }[]; default: string }
  | { key: string; label: string; kind: 'number'; min: number; max: number; step?: number; default: number }
  | { key: string; label: string; kind: 'toggle'; default: boolean };

/** A control the student operates while the simulation runs. */
export type ControlDef =
  | { key: string; label: string; kind: 'range'; min: number; max: number; step?: number; unit?: string; default: number }
  /** Held down with the pointer (a push button). Its value is a boolean. */
  | { key: string; label: string; kind: 'momentary' }
  /** Flipped with a click (a slide switch). */
  | { key: string; label: string; kind: 'toggle'; default: boolean };

export type PartCategory = 'output' | 'input' | 'sensor' | 'display' | 'motion';

/** A palette tile that creates a part type with preset settings. */
export interface PartVariant {
  /** Name on the tile: 'Motion sensor (PIR)'. */
  name: string;
  /** Auto-label prefix for parts made from this tile: 'PIR' gives 'PIR 1'. */
  labelPrefix: string;
  description: string;
  /** Settings the new part starts with (merged over the type's defaults). */
  props: PartProps;
  /** Control positions the new part starts with (a temperature sensor starts at room temperature, not 250 °C). */
  values?: PartValues;
}

export interface PartDef {
  /** Stable type id stored in projects: 'led', 'servo', … */
  type: string;
  /** Name in the palette: 'LED'. */
  name: string;
  /** Auto-label prefix: 'LED' gives 'LED 1', 'LED 2'. */
  labelPrefix: string;
  category: PartCategory;
  /** One sentence for the palette, written for a 12-year-old. */
  description: string;
  /** Body size in pixels. The bottom 16 px are reserved for the terminal labels. */
  size: { w: number; h: number };
  /** Terminals for the given settings (a button without a resistor has no '+' pin). */
  terminals(props: PartProps): TerminalDef[];
  props: PropDef[];
  controls: ControlDef[];
  /** Libraries a sketch needs for this part, for hints: ['Servo.h']. */
  libraries?: string[];
  /**
   * Palette tiles that create this type with preset settings (the digital
   * sensor appears as "Motion sensor (PIR)", "Tilt switch", …). When present
   * the palette shows these instead of a single tile for the type.
   */
  variants?: PartVariant[];
}

/** A part placed on the canvas. */
export interface Part {
  id: string;
  type: string;
  /** Name shown under the part: 'LED 1'. */
  label: string;
  /** Top-left corner of the body on the canvas. */
  x: number;
  y: number;
  props: PartProps;
}

/** A wire from one part terminal to one hole of the UNO's headers. */
export interface Wire {
  id: string;
  part: string;
  terminal: string;
  /** `HeaderPin.id` of the hole. */
  pin: string;
  /** CSS colour; when absent the canvas picks one from the net. */
  color?: string;
}

export interface Circuit {
  board: 'uno';
  parts: Part[];
  wires: Wire[];
}

// ---------------------------------------------------------------------------
// Checking and building
// ---------------------------------------------------------------------------

export type IssueSeverity = 'error' | 'warning';

/** Something wrong (or worth knowing) about the wiring, in words a student can act on. */
export interface CircuitIssue {
  severity: IssueSeverity;
  message: string;
  partId?: string;
  terminal?: string;
  /** `HeaderPin.id` involved, when there is one. */
  pin?: string;
}

/** What `PartModule.build` receives. */
export interface BuildContext {
  board: Board;
  part: Part;
  /** `part.props` merged over the defaults from `def.props`. */
  props: PartProps;
  /** Control positions for this part merged over the defaults from `def.controls`. */
  values: PartValues;
  /** Engine pin (0..19) the terminal is wired to; null when unwired or wired to a power pin. */
  pin(terminal: string): number | null;
  /** Net the terminal is wired to; null when unwired. */
  net(terminal: string): NetId | null;
}

/** What `PartModule.check` receives (no board yet: this runs while editing). */
export interface CheckContext {
  circuit: Circuit;
  part: Part;
  props: PartProps;
  pin(terminal: string): number | null;
  net(terminal: string): NetId | null;
}

/** The live side of one part while the simulation runs. */
export interface PartRuntime<S = unknown> {
  /** Engine peripherals for this part; `buildCircuit` adds them to the board. */
  peripherals: Peripheral[];
  /** What the view draws. Called every animation frame: return the live state object, do not allocate. */
  state(): S;
  /** A control moved. `key` is a `ControlDef.key`. */
  setControl(key: string, value: number | boolean): void;
}

/** Everything the lab knows about one part type. */
export interface PartModule<S = unknown> {
  def: PartDef;
  /** Extra checks beyond the generic wiring rules (optional). */
  check?(ctx: CheckContext): CircuitIssue[];
  /** Build the runtime. Only called when the part has no 'error' issue. */
  build(ctx: BuildContext): PartRuntime<S>;
  /** State to draw while the simulation is stopped or the part is not working. */
  idle(props: PartProps, values: PartValues): S;
}

/** One part after `buildCircuit`. */
export interface BuiltPart {
  part: Part;
  module: PartModule;
  /** False when a required wire is missing or wrong: the part is drawn but does nothing. */
  working: boolean;
  runtime: PartRuntime | null;
}

export interface BuiltCircuit {
  board: Board;
  parts: Map<string, BuiltPart>;
  issues: CircuitIssue[];
}
