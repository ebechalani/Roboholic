/**
 * The two generic sensor modules. Dozens of real sensor boards behave the
 * same way on the wire: three pins, and an output that is either a level
 * (HIGH / LOW) or a voltage. One part type covers each case; its 'kind'
 * setting picks the name, the picture and the wording, and the palette shows
 * one tile per kind (`PartDef.variants`).
 */
import { AnalogSensorPeripheral, type AnalogSensorState } from '../../../engine/peripherals/analog-sensor';
import {
  DigitalSensorPeripheral,
  type ActiveLevel,
  type DigitalSensorState,
} from '../../../engine/peripherals/digital-sensor';
import { GND, VCC, rowTerminals, type TerminalSpec } from '../../layout';
import type { PartModule, PartProps } from '../../types';
import { adcOf, flagOf, numberOf, wiredPin } from './shared';

export type { ActiveLevel, AnalogSensorState, DigitalSensorState };

// ---------------------------------------------------------------------------
// Digital sensor
// ---------------------------------------------------------------------------

export type DigitalSensorKind = 'pir' | 'tilt' | 'obstacle' | 'touch' | 'hall' | 'flame' | 'sound' | 'vibration' | 'line';

/** What the lab knows about one kind of digital sensor module. */
export interface DigitalSensorKindInfo {
  kind: DigitalSensorKind;
  /** Name of its palette tile. */
  name: string;
  /** Auto-label prefix of parts made from that tile. */
  labelPrefix: string;
  /** One sentence for the palette. */
  description: string;
  /** Output level the real module usually has while it senses something. */
  activeLevel: ActiveLevel;
  /** Wording of the 'active' control while the sensor senses its thing... */
  active: string;
  /** ...and while it does not. */
  idle: string;
}

/** Every kind of digital sensor, in palette order. The first one is the default. */
export const DIGITAL_SENSOR_KINDS: readonly DigitalSensorKindInfo[] = [
  {
    kind: 'pir',
    name: 'Motion sensor (PIR)',
    labelPrefix: 'Motion sensor',
    description: 'Notices when a person or a pet moves nearby.',
    activeLevel: 'high',
    active: 'Motion detected',
    idle: 'No motion',
  },
  {
    kind: 'tilt',
    name: 'Tilt switch',
    labelPrefix: 'Tilt switch',
    description: 'Knows when it is tipped over: a little ball inside rolls off its contacts.',
    activeLevel: 'high',
    active: 'Tilted',
    idle: 'Upright',
  },
  {
    kind: 'obstacle',
    name: 'Obstacle sensor (IR)',
    labelPrefix: 'Obstacle sensor',
    description: 'Shines invisible infrared light and notices when something close by bounces it back.',
    activeLevel: 'low',
    active: 'Obstacle ahead',
    idle: 'Path clear',
  },
  {
    kind: 'touch',
    name: 'Touch sensor',
    labelPrefix: 'Touch sensor',
    description: 'A pad that feels your finger, with no moving parts.',
    activeLevel: 'high',
    active: 'Touched',
    idle: 'Not touched',
  },
  {
    kind: 'hall',
    name: 'Magnet sensor (Hall)',
    labelPrefix: 'Magnet sensor',
    description: 'Notices when a magnet comes close.',
    activeLevel: 'low',
    active: 'Magnet near',
    idle: 'No magnet',
  },
  {
    kind: 'flame',
    name: 'Flame sensor',
    labelPrefix: 'Flame sensor',
    description: 'Sees the infrared light a flame gives off.',
    activeLevel: 'low',
    active: 'Flame detected',
    idle: 'No flame',
  },
  {
    kind: 'sound',
    name: 'Sound sensor',
    labelPrefix: 'Sound sensor',
    description: 'Hears a clap or any other loud noise.',
    activeLevel: 'low',
    active: 'Sound detected',
    idle: 'Quiet',
  },
  {
    kind: 'vibration',
    name: 'Vibration sensor',
    labelPrefix: 'Vibration sensor',
    description: 'Feels a knock or a shake.',
    activeLevel: 'high',
    active: 'Shaking',
    idle: 'Still',
  },
  {
    kind: 'line',
    name: 'Line tracker',
    labelPrefix: 'Line tracker',
    description: 'Looks down at the floor and tells a dark line from a light surface, the way line-following robots do.',
    activeLevel: 'high',
    active: 'On the line',
    idle: 'Off the line',
  },
];

/** What the 'kind' setting of a digital sensor stands for; anything unknown counts as the default kind. */
export function digitalSensorKind(props: PartProps): DigitalSensorKindInfo {
  return DIGITAL_SENSOR_KINDS.find((k) => k.kind === props.kind) ?? DIGITAL_SENSOR_KINDS[0];
}

/** The 'activeLevel' setting of a digital sensor; anything unknown counts as the default 'high'. */
export function activeLevelOf(props: PartProps): ActiveLevel {
  return props.activeLevel === 'low' ? 'low' : 'high';
}

const DIGITAL_SIZE = { w: 80, h: 92 };

/** The output a sketch reads with digitalRead. The module drives it, so it needs a pin of its own. */
const DIGITAL_OUT: TerminalSpec = { id: 'out', label: 'OUT', need: 'digital', drives: true };

/**
 * Digital sensor: the output takes `activeLevel` for as long as the sensor
 * senses its thing and the opposite level otherwise. The 'kind' changes
 * nothing about that; it is there for the name, the picture and the words.
 */
export const digitalSensorPart: PartModule<DigitalSensorState> = {
  def: {
    type: 'digital-sensor',
    name: 'Digital sensor',
    labelPrefix: 'Sensor',
    category: 'sensor',
    description: 'A sensor that answers yes or no: its output is either HIGH or LOW.',
    size: DIGITAL_SIZE,
    terminals: () => rowTerminals(DIGITAL_SIZE, [VCC, GND, DIGITAL_OUT]),
    props: [
      {
        key: 'kind',
        label: 'Kind of sensor',
        kind: 'select',
        default: 'pir',
        options: DIGITAL_SENSOR_KINDS.map((k) => ({ value: k.kind, label: k.name })),
      },
      {
        key: 'activeLevel',
        label: 'Output while it senses something',
        kind: 'select',
        default: 'high',
        options: [
          { value: 'high', label: 'HIGH' },
          { value: 'low', label: 'LOW' },
        ],
      },
    ],
    controls: [{ key: 'active', label: 'Sensing something', kind: 'toggle', default: false }],
    variants: DIGITAL_SENSOR_KINDS.map((k) => ({
      name: k.name,
      labelPrefix: k.labelPrefix,
      description: k.description,
      props: { kind: k.kind, activeLevel: k.activeLevel },
    })),
  },
  build(ctx) {
    const sensor = new DigitalSensorPeripheral(ctx.part.id, wiredPin(ctx, 'out'), {
      activeLevel: activeLevelOf(ctx.props),
    });
    sensor.setActive(flagOf(ctx.values.active));
    return {
      peripherals: [sensor],
      state: () => sensor.state,
      setControl(key, value) {
        if (key === 'active') sensor.setActive(flagOf(value));
      },
    };
  },
  idle: (_props, values) => ({ active: flagOf(values.active) }),
};

// ---------------------------------------------------------------------------
// Analog sensor
// ---------------------------------------------------------------------------

export type AnalogSensorKind = 'generic' | 'temperature' | 'sound' | 'gas' | 'soil' | 'water' | 'flame';

/** What the lab knows about one kind of analog sensor module. */
export interface AnalogSensorKindInfo {
  kind: AnalogSensorKind;
  /** Name of its palette tile (and of the kind in the inspector). */
  name: string;
  /** Auto-label prefix of parts made from that tile. */
  labelPrefix: string;
  /** One sentence for the palette. */
  description: string;
}

/**
 * Every kind of analog sensor. The first one, the plain module, is the
 * default and has no palette tile of its own; the others follow in palette order.
 */
export const ANALOG_SENSOR_KINDS: readonly AnalogSensorKindInfo[] = [
  {
    kind: 'generic',
    name: 'Analog sensor',
    labelPrefix: 'Sensor',
    description: 'A sensor that measures how much of something there is: analogRead gives a number from 0 to 1023.',
  },
  {
    kind: 'temperature',
    name: 'Temperature sensor (LM35)',
    labelPrefix: 'Temperature sensor',
    description: 'Measures how warm it is: its output rises by 10 millivolts for every degree.',
  },
  {
    kind: 'sound',
    name: 'Sound sensor (analog)',
    labelPrefix: 'Sound level',
    description: 'A microphone that tells how loud it is.',
  },
  {
    kind: 'gas',
    name: 'Gas sensor',
    labelPrefix: 'Gas sensor',
    description: 'Sniffs the air for smoke and gas: the more there is, the higher the number.',
  },
  {
    kind: 'soil',
    name: 'Soil moisture sensor',
    labelPrefix: 'Soil sensor',
    description: 'Goes into a plant pot and measures how wet the soil is.',
  },
  {
    kind: 'water',
    name: 'Water level sensor',
    labelPrefix: 'Water sensor',
    description: 'Measures how deep it stands in water.',
  },
  {
    kind: 'flame',
    name: 'Flame sensor (analog)',
    labelPrefix: 'Flame level',
    description: 'Tells how strong or how close a flame is.',
  },
];

/** What the 'kind' setting of an analog sensor stands for; anything unknown counts as the plain module. */
export function analogSensorKind(props: PartProps): AnalogSensorKindInfo {
  return ANALOG_SENSOR_KINDS.find((k) => k.kind === props.kind) ?? ANALOG_SENSOR_KINDS[0];
}

/** Voltage the UNO measures against, in millivolts, and the number of steps it divides it into. */
const ADC_REFERENCE_MV = 5000;
const ADC_STEPS = 1024;
/** An LM35 puts out 10 mV for every degree C. */
const LM35_MV_PER_DEGREE = 10;

/**
 * The temperature, in degrees C, an LM35 is reporting when analogRead gives
 * `adc`: the usual `analogRead(pin) * 5.0 / 1024 * 100` of LM35 sketches, so
 * one step of the reading is about half a degree.
 */
export function lm35Celsius(adc: number): number {
  return (adc * ADC_REFERENCE_MV) / ADC_STEPS / LM35_MV_PER_DEGREE;
}

const ANALOG_SIZE = { w: 80, h: 84 };

/** Where the level starts: the middle of the range. */
const DEFAULT_LEVEL = 512;

/** The output a sketch reads with analogRead. The module drives it, so it needs a pin of its own. */
const ANALOG_OUT: TerminalSpec = { id: 'out', label: 'AO', need: 'analog', drives: true };

/**
 * Analog sensor: analogRead returns the level, 0..1023, whatever the 'kind'.
 * What the number means (degrees, loudness, moisture) is for the sketch to
 * work out, as with the real modules.
 */
export const analogSensorPart: PartModule<AnalogSensorState> = {
  def: {
    type: 'analog-sensor',
    name: ANALOG_SENSOR_KINDS[0].name,
    labelPrefix: ANALOG_SENSOR_KINDS[0].labelPrefix,
    category: 'sensor',
    description: ANALOG_SENSOR_KINDS[0].description,
    size: ANALOG_SIZE,
    terminals: () => rowTerminals(ANALOG_SIZE, [VCC, GND, ANALOG_OUT]),
    props: [
      {
        key: 'kind',
        label: 'Kind of sensor',
        kind: 'select',
        default: 'generic',
        options: ANALOG_SENSOR_KINDS.map((k) => ({ value: k.kind, label: k.name })),
      },
    ],
    controls: [{ key: 'level', label: 'Level', kind: 'range', min: 0, max: 1023, default: DEFAULT_LEVEL }],
    variants: ANALOG_SENSOR_KINDS.slice(1).map((k) => ({
      name: k.name,
      labelPrefix: k.labelPrefix,
      description: k.description,
      props: { kind: k.kind },
      // An LM35 at room temperature reads about 0.25 V: level 51 is 24.9 °C.
      ...(k.kind === 'temperature' ? { values: { level: 51 } } : {}),
    })),
  },
  build(ctx) {
    const sensor = new AnalogSensorPeripheral(ctx.part.id, wiredPin(ctx, 'out'));
    sensor.setLevel(numberOf(ctx.values.level));
    return {
      peripherals: [sensor],
      state: () => sensor.state,
      setControl(key, value) {
        if (key === 'level') sensor.setLevel(numberOf(value));
      },
    };
  },
  idle: (_props, values) => ({ value: adcOf(values.level, DEFAULT_LEVEL) }),
};
