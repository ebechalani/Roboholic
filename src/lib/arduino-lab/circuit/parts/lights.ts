/**
 * Parts that light up or make sound: LED, RGB LED, NeoPixel, buzzer, relay
 * and the 7-segment display.
 *
 * None of them has a control to operate: they only show what the sketch does
 * to their pins. Every module wires a peripheral, created with the part's id
 * so that one circuit can hold several parts of a kind, to the pins the
 * part's terminals are on, and hands the view that peripheral's live state.
 * The body sizes below go together with the drawings in
 * `components/arduino-lab/parts/lights`.
 */
import type { BuzzerState, LedState, RgbState, SevenSegState } from '../../engine/types';
import { BuzzerPeripheral } from '../../engine/peripherals/buzzer';
import { LedPeripheral } from '../../engine/peripherals/led';
import { RgbPeripheral } from '../../engine/peripherals/rgb';
import { RgbLedPeripheral, type RgbLedCommon, type RgbLedState } from '../../engine/peripherals/rgbled';
import { SevenSegPeripheral } from '../../engine/peripherals/sevenseg';
import { GND, VCC, rowTerminals } from '../layout';
import { netCodeName } from '../types';
import type { BuildContext, CircuitIssue, NetId, PartModule, PartProps } from '../types';
import { RelayPeripheral, type RelayState } from './lights/relay';

export type { BuzzerState, LedState, RgbLedCommon, RgbLedState, RelayState };

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * Engine pin of a signal terminal. `build` only runs for a part without a
 * wiring error, so every signal terminal that needs a numbered pin is on
 * one; if one somehow is not, throwing makes `buildCircuit` report the part
 * as "could not be simulated" instead of letting it listen to the wrong pin.
 */
function signalPin(ctx: BuildContext, terminal: string): number {
  const pin = ctx.pin(terminal);
  if (pin === null) throw new Error(`${ctx.part.type}: terminal '${terminal}' is not wired to a numbered pin`);
  return pin;
}

/** The lights have no controls, so there is nothing for the canvas to move. */
function noControls(): void {}

// ---------------------------------------------------------------------------
// LED
// ---------------------------------------------------------------------------

const LED_SIZE = { w: 44, h: 70 };
/** How bright an LED is on the 3.3V pin, compared with 5V. */
const LED_ON_3V3 = 0.6;

/**
 * What an LED shows when its S pin is wired straight to a supply pin instead
 * of a numbered one. The sketch has no say in it, so it never changes.
 */
function suppliedLed(net: NetId | null): LedState {
  if (net === '5V') return { on: true, brightness: 1 };
  if (net === '3V3') return { on: true, brightness: LED_ON_3V3 };
  return { on: false, brightness: 0 };
}

/**
 * A single-colour LED with its series resistor on the module: on while its
 * pin is HIGH, dimmed by `analogWrite` on a PWM pin. Wired to 5V or 3.3V
 * instead of a numbered pin it simply stays on.
 */
export const ledPart: PartModule<LedState> = {
  def: {
    type: 'led',
    name: 'LED',
    labelPrefix: 'LED',
    category: 'output',
    description: 'A small light that shines while its pin is HIGH. With analogWrite on a ~ pin you choose how bright.',
    size: LED_SIZE,
    terminals: () => rowTerminals(LED_SIZE, [{ id: 'sig', label: 'S', need: 'digital', allowPower: true }, GND]),
    props: [
      {
        key: 'color',
        label: 'Colour',
        kind: 'select',
        default: 'red',
        options: [
          { value: 'red', label: 'Red' },
          { value: 'green', label: 'Green' },
          { value: 'yellow', label: 'Yellow' },
          { value: 'blue', label: 'Blue' },
          { value: 'white', label: 'White' },
        ],
      },
    ],
    controls: [],
  },
  build(ctx) {
    const pin = ctx.pin('sig');
    if (pin === null) {
      // On a supply pin there is no engine pin to follow, hence no peripheral either.
      const state = suppliedLed(ctx.net('sig'));
      return { peripherals: [], state: () => state, setControl: noControls };
    }
    const led = new LedPeripheral(ctx.part.id, pin);
    return { peripherals: [led], state: () => led.state, setControl: noControls };
  },
  idle: () => ({ on: false, brightness: 0 }),
};

// ---------------------------------------------------------------------------
// RGB LED
// ---------------------------------------------------------------------------

const RGB_LED_SIZE = { w: 76, h: 70 };

/** The 'common' setting of an RGB LED; anything unknown counts as the default common cathode. */
export function rgbLedCommonOf(props: PartProps): RgbLedCommon {
  return props.common === 'anode' ? 'anode' : 'cathode';
}

/**
 * A four-legged RGB LED. Common cathode: the fourth leg goes to GND and a
 * HIGH pin lights its colour. Common anode: the fourth leg goes to 5V and a
 * LOW pin lights its colour.
 */
export const rgbLedPart: PartModule<RgbLedState> = {
  def: {
    type: 'rgb-led',
    name: 'RGB LED',
    labelPrefix: 'RGB LED',
    category: 'output',
    description: 'A red, a green and a blue light in one. Mix the three to make any colour you like.',
    size: RGB_LED_SIZE,
    terminals: (props) =>
      rowTerminals(RGB_LED_SIZE, [
        { id: 'r', label: 'R', need: 'digital' },
        { id: 'g', label: 'G', need: 'digital' },
        { id: 'b', label: 'B', need: 'digital' },
        rgbLedCommonOf(props) === 'anode' ? VCC : GND,
      ]),
    props: [
      {
        key: 'common',
        label: 'Type',
        kind: 'select',
        default: 'cathode',
        options: [
          { value: 'cathode', label: 'Common cathode (HIGH lights a colour)' },
          { value: 'anode', label: 'Common anode (LOW lights a colour)' },
        ],
      },
    ],
    controls: [],
  },
  build(ctx) {
    const pins = { r: signalPin(ctx, 'r'), g: signalPin(ctx, 'g'), b: signalPin(ctx, 'b') };
    const led = new RgbLedPeripheral(ctx.part.id, pins, { common: rgbLedCommonOf(ctx.props) });
    return { peripherals: [led], state: () => led.state, setControl: noControls };
  },
  idle: () => ({ r: 0, g: 0, b: 0 }),
};

// ---------------------------------------------------------------------------
// NeoPixel
// ---------------------------------------------------------------------------

const NEOPIXEL_SIZE = { w: 96, h: 100 };
/** The most pixels one NeoPixel part can have (what still fits in its body). */
export const NEOPIXEL_MAX_PIXELS = 24;
const NEOPIXEL_DEFAULT_PIXELS = 8;

/** What the NeoPixel view draws. The live object is the engine's own `RgbState`. */
export interface NeoPixelState {
  /** Colour of every pixel of the part, packed 0xRRGGBB, first pixel first. */
  pixels: number[];
}

/** How the pixels of a NeoPixel part are laid out. */
export type NeoPixelShape = 'single' | 'ring' | 'strip';

/** The 'shape' setting of a NeoPixel part; anything unknown counts as the default ring. */
export function neoPixelShapeOf(props: PartProps): NeoPixelShape {
  return props.shape === 'single' || props.shape === 'strip' ? props.shape : 'ring';
}

/**
 * How many pixels a NeoPixel part has: one for the 'single' shape, otherwise
 * its 'count' setting kept within 1..24.
 */
export function neoPixelCount(props: PartProps): number {
  if (neoPixelShapeOf(props) === 'single') return 1;
  const count = Math.round(Number(props.count));
  if (!Number.isFinite(count)) return NEOPIXEL_DEFAULT_PIXELS;
  return Math.min(NEOPIXEL_MAX_PIXELS, Math.max(1, count));
}

/**
 * WS2812 pixels on one data wire, as a single pixel, a ring or a strip. The
 * sketch drives them with `Adafruit_NeoPixel`; every `show()` on the DIN pin
 * sets the colour of each pixel the part has.
 */
export const neoPixelPart: PartModule<NeoPixelState> = {
  def: {
    type: 'neopixel',
    name: 'NeoPixel',
    labelPrefix: 'NeoPixel',
    category: 'output',
    description: 'Colour lights that all share one data wire. Your sketch gives every pixel its own colour.',
    size: NEOPIXEL_SIZE,
    terminals: () => rowTerminals(NEOPIXEL_SIZE, [VCC, { id: 'din', label: 'DIN', need: 'digital' }, GND]),
    props: [
      {
        key: 'shape',
        label: 'Shape',
        kind: 'select',
        default: 'ring',
        options: [
          { value: 'single', label: 'Single pixel' },
          { value: 'ring', label: 'Ring' },
          { value: 'strip', label: 'Strip' },
        ],
      },
      {
        key: 'count',
        label: 'Pixels',
        kind: 'number',
        min: 1,
        max: NEOPIXEL_MAX_PIXELS,
        step: 1,
        default: NEOPIXEL_DEFAULT_PIXELS,
      },
    ],
    controls: [],
    libraries: ['Adafruit_NeoPixel.h'],
  },
  build(ctx) {
    const rgb = new RgbPeripheral(signalPin(ctx, 'din'), { id: ctx.part.id, pixels: neoPixelCount(ctx.props) });
    // Created with a pixel count, so its state carries the pixel array the view draws.
    const state = rgb.state as RgbState & NeoPixelState;
    return { peripherals: [rgb], state: () => state, setControl: noControls };
  },
  idle: (props) => ({ pixels: new Array<number>(neoPixelCount(props)).fill(0) }),
};

// ---------------------------------------------------------------------------
// Buzzer
// ---------------------------------------------------------------------------

const BUZZER_SIZE = { w: 64, h: 76 };

/**
 * A buzzer. The active kind beeps by itself while its pin is HIGH and also
 * follows `tone()`; the passive kind only sounds with `tone()`.
 */
export const buzzerPart: PartModule<BuzzerState> = {
  def: {
    type: 'buzzer',
    name: 'Buzzer',
    labelPrefix: 'Buzzer',
    category: 'output',
    description:
      'Makes sound. An active buzzer beeps while its pin is HIGH; a passive one plays the notes you send with tone().',
    size: BUZZER_SIZE,
    terminals: () => rowTerminals(BUZZER_SIZE, [{ id: 'sig', label: 'S', need: 'digital' }, GND]),
    props: [
      {
        key: 'kind',
        label: 'Type',
        kind: 'select',
        default: 'active',
        options: [
          { value: 'active', label: 'Active (beeps while its pin is HIGH)' },
          { value: 'passive', label: 'Passive (only plays tone())' },
        ],
      },
    ],
    controls: [],
  },
  build(ctx) {
    const buzzer = new BuzzerPeripheral(signalPin(ctx, 'sig'), {
      id: ctx.part.id,
      type: ctx.props.kind === 'passive' ? 'passive' : 'active',
    });
    return { peripherals: [buzzer], state: () => buzzer.state, setControl: noControls };
  },
  idle: () => ({ freq: null, level: 0 }),
};

// ---------------------------------------------------------------------------
// Relay
// ---------------------------------------------------------------------------

const RELAY_SIZE = { w: 64, h: 84 };

/**
 * A relay module: on while its IN pin is an output at the trigger level,
 * HIGH by default or LOW for a low-level-trigger module.
 */
export const relayPart: PartModule<RelayState> = {
  def: {
    type: 'relay',
    name: 'Relay',
    labelPrefix: 'Relay',
    category: 'output',
    description: 'A switch your sketch can flip, for turning something bigger on and off, like a lamp or a pump.',
    size: RELAY_SIZE,
    terminals: () => rowTerminals(RELAY_SIZE, [VCC, GND, { id: 'in', label: 'IN', need: 'digital' }]),
    props: [
      {
        key: 'trigger',
        label: 'Trigger',
        kind: 'select',
        default: 'high',
        options: [
          { value: 'high', label: 'HIGH switches it on' },
          { value: 'low', label: 'LOW switches it on' },
        ],
      },
    ],
    controls: [],
  },
  build(ctx) {
    const relay = new RelayPeripheral(ctx.part.id, signalPin(ctx, 'in'), {
      trigger: ctx.props.trigger === 'low' ? 'low' : 'high',
    });
    return { peripherals: [relay], state: () => relay.state, setControl: noControls };
  },
  idle: () => ({ on: false }),
};

// ---------------------------------------------------------------------------
// 7-segment display
// ---------------------------------------------------------------------------

const SEVEN_SEG_SIZE = { w: 96, h: 100 };
/** Segments a..g plus the decimal point. */
const SEGMENT_COUNT = 8;

/** What the 7-segment view draws. The live object is the engine's own `SevenSegState`. */
export type SevenSegPartState = Pick<SevenSegState, 'segments'>;

/** The three inputs of the display's 74HC595 shift register, in the order they sit on the part. */
const SHIFT_REGISTER_INPUTS = [
  { id: 'data', label: 'DS' },
  { id: 'latch', label: 'ST' },
  { id: 'clock', label: 'SH' },
] as const;

/**
 * A one-digit 7-segment display behind a 74HC595 shift register: the sketch
 * clocks a byte in with `shiftOut()` and a rising edge on the latch pin shows
 * it. The 'common' and 'order' settings say whether a 1 or a 0 lights a
 * segment and which bit belongs to segment a.
 */
export const sevenSegPart: PartModule<SevenSegPartState> = {
  def: {
    type: 'seven-seg',
    name: '7-segment display',
    labelPrefix: 'Display',
    category: 'display',
    description: 'Shows one digit with seven light bars and a dot. Your sketch sends the pattern with shiftOut().',
    size: SEVEN_SEG_SIZE,
    terminals: () =>
      rowTerminals(SEVEN_SEG_SIZE, [
        VCC,
        GND,
        ...SHIFT_REGISTER_INPUTS.map(({ id, label }) => ({ id, label, need: 'digital' as const })),
      ]),
    props: [
      {
        key: 'common',
        label: 'Type',
        kind: 'select',
        default: 'cathode',
        options: [
          { value: 'cathode', label: 'Common cathode (a 1 lights a segment)' },
          { value: 'anode', label: 'Common anode (a 0 lights a segment)' },
        ],
      },
      {
        key: 'order',
        label: 'Bit order',
        kind: 'select',
        default: 'Q0=a',
        options: [
          { value: 'Q0=a', label: 'Q0 = a (bit 0 is segment a, bit 7 the dot)' },
          { value: 'Q7=a', label: 'Q7 = a (bit 7 is segment a, bit 0 the dot)' },
        ],
      },
    ],
    controls: [],
  },
  check(ctx) {
    // The generic rules let listening terminals share a pin (an LED and a
    // buzzer may), but a shift register with two of its own inputs tied
    // together shows nothing, and nothing on the canvas would say why.
    const issues: CircuitIssue[] = [];
    SHIFT_REGISTER_INPUTS.forEach((input, i) => {
      const net = ctx.net(input.id);
      if (net === null || ctx.pin(input.id) === null) return;
      const twin = SHIFT_REGISTER_INPUTS.slice(0, i).find((earlier) => ctx.net(earlier.id) === net);
      if (!twin) return;
      const wire = ctx.circuit.wires.find((w) => w.part === ctx.part.id && w.terminal === input.id);
      issues.push({
        severity: 'error',
        message: `${ctx.part.label}: ${twin.label} and ${input.label} are both on pin ${netCodeName(net)}. Move one of them to a pin of its own.`,
        partId: ctx.part.id,
        terminal: input.id,
        ...(wire ? { pin: wire.pin } : {}),
      });
    });
    return issues;
  },
  build(ctx) {
    const display = new SevenSegPeripheral(signalPin(ctx, 'data'), signalPin(ctx, 'latch'), signalPin(ctx, 'clock'), {
      id: ctx.part.id,
      common: ctx.props.common === 'anode' ? 'anode' : 'cathode',
      order: ctx.props.order === 'Q7=a' ? 'Q7=a' : 'Q0=a',
    });
    return { peripherals: [display], state: () => display.state, setControl: noControls };
  },
  idle: () => ({ segments: new Array<boolean>(SEGMENT_COUNT).fill(false) }),
};

// ---------------------------------------------------------------------------
// The family
// ---------------------------------------------------------------------------

/** The "lights" family, in palette order. */
export const LIGHT_PARTS: PartModule[] = [ledPart, rgbLedPart, neoPixelPart, buzzerPart, relayPart, sevenSegPart];
