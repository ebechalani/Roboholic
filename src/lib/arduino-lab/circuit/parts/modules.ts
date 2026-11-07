/**
 * Parts driven through a library: servo, DC motor, ultrasonic sensor,
 * DHT temperature and humidity sensor and the I2C LCD.
 *
 * Every module wraps the matching engine peripheral, created with the part's
 * id so that one circuit can hold several parts of a kind, each on its own
 * pins. The body sizes below go together with the drawings in
 * `components/arduino-lab/parts/modules`.
 */
import type { DhtState, LcdState, MotorState, ServoState, UltrasonicState } from '../../engine/types';
import { DhtPeripheral } from '../../engine/peripherals/dht';
import { LcdPeripheral } from '../../engine/peripherals/lcd';
import { MotorPeripheral } from '../../engine/peripherals/motor';
import { ServoPeripheral } from '../../engine/peripherals/servo';
import { UltrasonicPeripheral } from '../../engine/peripherals/ultrasonic';
import { GND, VCC, rowTerminals } from '../layout';
import type { BuildContext, CircuitIssue, ControlDef, PartModule, PartProps } from '../types';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

type RangeControl = Extract<ControlDef, { kind: 'range' }>;

/**
 * A slider position kept inside the control's limits, or null when the value
 * is not a usable number (a hand-edited project may hold anything).
 */
function rangeValue(control: RangeControl, value: number | boolean | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(control.max, Math.max(control.min, value));
}

/**
 * The engine pin a signal terminal is wired to. `build` only runs for a part
 * without wiring errors, so a terminal without a pin here is a bug; throwing
 * lets `buildCircuit` report the part as "could not be simulated".
 */
function signalPin(ctx: BuildContext, terminal: string): number {
  const pin = ctx.pin(terminal);
  if (pin === null) throw new Error(`${ctx.part.type}: terminal '${terminal}' is not wired to a numbered pin`);
  return pin;
}

// ---------------------------------------------------------------------------
// Servo
// ---------------------------------------------------------------------------

/** What the servo's drawing reads. The live object is the engine's own `ServoState`. */
export type ServoPartState = Pick<ServoState, 'attached' | 'angle' | 'target'>;

const SERVO_SIZE = { w: 84, h: 96 };
/** Where the horn rests until a sketch moves it: the centre, as in the engine. */
const SERVO_REST_ANGLE = 90;

/** An SG90 hobby servo: `Servo.attach(pin)` then `write(angle)` turns its horn. */
export const servoPart: PartModule<ServoPartState> = {
  def: {
    type: 'servo',
    name: 'Servo motor',
    labelPrefix: 'Servo',
    category: 'motion',
    description: 'A small motor that turns its arm to the exact angle you ask for, from 0 to 180 degrees.',
    size: SERVO_SIZE,
    terminals: () => rowTerminals(SERVO_SIZE, [{ id: 'sig', label: 'S', need: 'digital' }, VCC, GND]),
    props: [],
    controls: [],
    libraries: ['Servo.h'],
  },
  build(ctx) {
    const servo = new ServoPeripheral(signalPin(ctx, 'sig'), { id: ctx.part.id });
    return { peripherals: [servo], state: () => servo.state, setControl() {} };
  },
  idle: () => ({ attached: false, angle: SERVO_REST_ANGLE, target: SERVO_REST_ANGLE }),
};

// ---------------------------------------------------------------------------
// DC motor
// ---------------------------------------------------------------------------

/** What the motor's drawing reads: the engine's `MotorState`. */
export type MotorPartState = MotorState;

const MOTOR_SIZE = { w: 72, h: 92 };

/**
 * A DC motor with its driver: it runs while the IN pin is HIGH, and
 * `analogWrite` on a PWM pin sets its speed.
 */
export const dcMotorPart: PartModule<MotorPartState> = {
  def: {
    type: 'dc-motor',
    name: 'DC motor',
    labelPrefix: 'Motor',
    category: 'motion',
    description: 'A motor that spins while its pin is switched on. With analogWrite on a ~ pin you choose how fast.',
    size: MOTOR_SIZE,
    terminals: () => rowTerminals(MOTOR_SIZE, [{ id: 'sig', label: 'IN', need: 'digital' }, VCC, GND]),
    props: [],
    controls: [],
  },
  build(ctx) {
    const motor = new MotorPeripheral(signalPin(ctx, 'sig'), { id: ctx.part.id });
    return { peripherals: [motor], state: () => motor.state, setControl() {} };
  },
  idle: () => ({ running: false, speed: 0, angle: 0 }),
};

// ---------------------------------------------------------------------------
// Ultrasonic sensor
// ---------------------------------------------------------------------------

/** What the ultrasonic sensor's drawing reads. The live object is the engine's own `UltrasonicState`. */
export type UltrasonicPartState = Pick<UltrasonicState, 'distanceCm' | 'lastPingAt'>;

const ULTRASONIC_SIZE = { w: 100, h: 78 };

/** How far away the obstacle in front of the sensor is (an HC-SR04 measures 2 cm to 4 m). */
const DISTANCE: RangeControl = {
  key: 'distance',
  label: 'Distance',
  kind: 'range',
  min: 2,
  max: 400,
  step: 1,
  unit: 'cm',
  default: 50,
};

/**
 * An HC-SR04: a pulse on TRIG sends a ping, and ECHO then stays HIGH for
 * 58 microseconds per centimetre of the `distance` control.
 */
export const ultrasonicPart: PartModule<UltrasonicPartState> = {
  def: {
    type: 'ultrasonic',
    name: 'Ultrasonic sensor',
    labelPrefix: 'Ultrasonic',
    category: 'sensor',
    description: 'Measures how far away something is by sending out a sound you cannot hear and timing its echo, like a bat.',
    size: ULTRASONIC_SIZE,
    terminals: () =>
      rowTerminals(ULTRASONIC_SIZE, [
        VCC,
        { id: 'trig', label: 'TRIG', need: 'digital' },
        { id: 'echo', label: 'ECHO', need: 'digital', drives: true },
        GND,
      ]),
    props: [],
    controls: [DISTANCE],
  },
  build(ctx) {
    const sensor = new UltrasonicPeripheral(signalPin(ctx, 'trig'), signalPin(ctx, 'echo'), { id: ctx.part.id });
    sensor.setDistance(rangeValue(DISTANCE, ctx.values.distance) ?? DISTANCE.default);
    return {
      peripherals: [sensor],
      state: () => sensor.state,
      setControl(key, value) {
        const cm = key === DISTANCE.key ? rangeValue(DISTANCE, value) : null;
        if (cm !== null) sensor.setDistance(cm);
      },
    };
  },
  idle: (_props, values) => ({
    distanceCm: rangeValue(DISTANCE, values.distance) ?? DISTANCE.default,
    lastPingAt: null,
  }),
};

// ---------------------------------------------------------------------------
// DHT temperature and humidity sensor
// ---------------------------------------------------------------------------

/** What the DHT sensor's drawing reads. The live object is the engine's own `DhtState`. */
export type DhtPartState = Pick<DhtState, 'temperature' | 'humidity'>;

const DHT_SIZE = { w: 92, h: 80 };

/** How warm the air around the sensor is. */
const TEMPERATURE: RangeControl = {
  key: 'temperature',
  label: 'Temperature',
  kind: 'range',
  min: -10,
  max: 50,
  step: 0.5,
  unit: '°C',
  default: 24,
};

/** How humid the air around the sensor is. */
const HUMIDITY: RangeControl = {
  key: 'humidity',
  label: 'Humidity',
  kind: 'range',
  min: 0,
  max: 100,
  step: 1,
  unit: '%',
  default: 55,
};

/**
 * A DHT11 or DHT22 module. The `model` setting only changes what is printed
 * on the part, and with it the type a sketch has to name in
 * `DHT dht(pin, DHT11)`; the readings always come from the two controls.
 */
export const dhtPart: PartModule<DhtPartState> = {
  def: {
    type: 'dht',
    name: 'Temperature & humidity sensor',
    labelPrefix: 'DHT',
    category: 'sensor',
    description: 'Tells your sketch how warm the air is and how much moisture is in it.',
    size: DHT_SIZE,
    terminals: () => rowTerminals(DHT_SIZE, [VCC, { id: 'data', label: 'DATA', need: 'digital', drives: true }, GND]),
    props: [
      {
        key: 'model',
        label: 'Model',
        kind: 'select',
        options: [
          { value: 'DHT11', label: 'DHT11' },
          { value: 'DHT22', label: 'DHT22' },
        ],
        default: 'DHT11',
      },
    ],
    controls: [TEMPERATURE, HUMIDITY],
    libraries: ['DHT.h'],
  },
  build(ctx) {
    const sensor = new DhtPeripheral(signalPin(ctx, 'data'), { id: ctx.part.id });
    sensor.set(
      rangeValue(TEMPERATURE, ctx.values.temperature) ?? TEMPERATURE.default,
      rangeValue(HUMIDITY, ctx.values.humidity) ?? HUMIDITY.default,
    );
    return {
      peripherals: [sensor],
      state: () => sensor.state,
      setControl(key, value) {
        if (key === TEMPERATURE.key) {
          const celsius = rangeValue(TEMPERATURE, value);
          if (celsius !== null) sensor.set(celsius, sensor.state.humidity);
        } else if (key === HUMIDITY.key) {
          const percent = rangeValue(HUMIDITY, value);
          if (percent !== null) sensor.set(sensor.state.temperature, percent);
        }
      },
    };
  },
  idle: (_props, values) => ({
    temperature: rangeValue(TEMPERATURE, values.temperature) ?? TEMPERATURE.default,
    humidity: rangeValue(HUMIDITY, values.humidity) ?? HUMIDITY.default,
  }),
};

// ---------------------------------------------------------------------------
// LCD 16x2 with an I2C backpack
// ---------------------------------------------------------------------------

const LCD_SIZE = { w: 228, h: 98 };
const LCD_COLS = 16;
const LCD_ROWS = 2;
const LCD_TYPE = 'lcd-i2c';

/** The two addresses an LCD backpack is sold with (PCF8574 and PCF8574A). */
export type LcdAddress = 0x27 | 0x3f;

/**
 * The I2C address chosen in an LCD's settings, as the number a sketch passes
 * to `LiquidCrystal_I2C lcd(0x27, 16, 2)`. Anything unexpected counts as the
 * default, 0x27.
 */
export function lcdAddress(props: PartProps): LcdAddress {
  return String(props.address).toLowerCase() === '0x3f' ? 0x3f : 0x27;
}

/** An address as it is written in a sketch and in the settings: `0x27`, `0x3F`. */
export function lcdAddressName(address: LcdAddress): string {
  return `0x${address.toString(16).toUpperCase()}`;
}

/** A dark, blank display: what an LCD shows before a sketch has started it. */
const LCD_OFF: LcdState = (() => {
  const state = new LcdPeripheral(0x27, LCD_COLS, LCD_ROWS).state;
  // One object is handed out for every idle LCD, so nobody may write to it.
  for (const row of [...state.chars, ...state.customChars]) Object.freeze(row);
  Object.freeze(state.chars);
  Object.freeze(state.customChars);
  return Object.freeze(state);
})();

/**
 * A 16x2 character LCD behind an I2C backpack, driven with
 * `LiquidCrystal_I2C`. Two of them can share the bus when their addresses
 * differ; two on one address is reported by `check`.
 */
export const lcdI2cPart: PartModule<LcdState> = {
  def: {
    type: LCD_TYPE,
    name: 'LCD 16×2 (I2C)',
    labelPrefix: 'LCD',
    category: 'display',
    description: 'A small screen with two rows of 16 characters, for showing words and numbers from your sketch.',
    size: LCD_SIZE,
    terminals: () =>
      rowTerminals(LCD_SIZE, [
        GND,
        VCC,
        { id: 'sda', label: 'SDA', need: 'sda' },
        { id: 'scl', label: 'SCL', need: 'scl' },
      ]),
    props: [
      {
        key: 'address',
        label: 'I2C address',
        kind: 'select',
        options: [
          { value: '0x27', label: '0x27' },
          { value: '0x3F', label: '0x3F' },
        ],
        default: '0x27',
      },
    ],
    controls: [],
    libraries: ['LiquidCrystal_I2C.h'],
  },
  check(ctx) {
    const address = lcdAddress(ctx.props);
    const lcds = ctx.circuit.parts.filter((p) => p.type === LCD_TYPE);
    // As with pins: the first LCD on an address keeps it, the ones after it have to move.
    const holder = lcds.find((p) => lcdAddress(p.props) === address);
    if (!holder || holder.id === ctx.part.id) return [];

    const free: LcdAddress = address === 0x27 ? 0x3f : 0x27;
    const freeIsTaken = lcds.some((p) => p.id !== ctx.part.id && lcdAddress(p.props) === free);
    const advice = freeIsTaken
      ? `${lcdAddressName(free)} is taken too. One board can run two of these LCDs, so take one away.`
      : `Set ${ctx.part.label} to ${lcdAddressName(free)} in its settings, and use ${lcdAddressName(free)} for it in your sketch.`;
    const issue: CircuitIssue = {
      severity: 'error',
      message: `${ctx.part.label}: ${holder.label} already uses the address ${lcdAddressName(address)}. ${advice}`,
      partId: ctx.part.id,
    };
    return [issue];
  },
  build(ctx) {
    const lcd = new LcdPeripheral(lcdAddress(ctx.props), LCD_COLS, LCD_ROWS, { id: ctx.part.id });
    return { peripherals: [lcd], state: () => lcd.state, setControl() {} };
  },
  idle: () => LCD_OFF,
};

// ---------------------------------------------------------------------------
// The family
// ---------------------------------------------------------------------------

/** The "modules" family, in palette order. */
export const MODULE_PARTS: PartModule[] = [servoPart, dcMotorPart, ultrasonicPart, dhtPart, lcdI2cPart];
