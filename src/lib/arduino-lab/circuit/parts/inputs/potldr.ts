/**
 * The potentiometer and the light sensor (LDR): each puts a voltage on one
 * analog pin, set by a knob or by how bright it is.
 */
import { PotLdrPeripheral, ldrDividerAdc, type LdrDirection } from '../../../engine/peripherals/potldr';
import { GND, VCC, rowTerminals, type TerminalSpec } from '../../layout';
import type { PartModule, PartProps } from '../../types';
import { adcOf, numberOf, wiredPin, type ControlValue } from './shared';

/** What the potentiometer view draws. */
export interface PotentiometerState {
  /** Knob position, which is also what analogRead returns: 0..1023. */
  value: number;
}

/** What the light sensor view draws. */
export interface LdrState {
  /** How bright it is around the sensor, 0..100 %. */
  light: number;
  /** What analogRead returns for that much light. */
  adc: number;
}

const POT_SIZE = { w: 64, h: 80 };
const LDR_SIZE = { w: 60, h: 76 };

/** Where the knob and the light start: the knob in the middle, a normally lit room. */
const DEFAULT_POSITION = 512;
const DEFAULT_LIGHT = 60;

/** The pin a sketch reads with analogRead. The part drives it, so it needs a pin of its own. */
const SIGNAL: TerminalSpec = { id: 'sig', label: 'S', need: 'analog', drives: true };

/** The 'direction' setting of a light sensor; anything unknown counts as the default. */
export function ldrDirectionOf(props: PartProps): LdrDirection {
  return props.direction === 'brighter-lower' ? 'brighter-lower' : 'brighter-higher';
}

/** A stored light level as a percentage within 0..100, or the default when it is not a number. */
function lightOf(value: ControlValue): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_LIGHT;
  return Math.min(100, Math.max(0, value));
}

/** Potentiometer: analogRead follows the knob, 0 at one end and 1023 at the other. */
export const potentiometerPart: PartModule<PotentiometerState> = {
  def: {
    type: 'potentiometer',
    name: 'Potentiometer',
    labelPrefix: 'Pot',
    category: 'input',
    description: 'A knob you turn to give the Arduino any number from 0 to 1023.',
    size: POT_SIZE,
    terminals: () => rowTerminals(POT_SIZE, [VCC, SIGNAL, GND]),
    props: [],
    controls: [{ key: 'position', label: 'Knob', kind: 'range', min: 0, max: 1023, default: DEFAULT_POSITION }],
  },
  build(ctx) {
    const pot = new PotLdrPeripheral(wiredPin(ctx, 'sig'), { id: ctx.part.id, source: 'pot' });
    const state: PotentiometerState = { value: pot.state.pot };
    const turn = (value: number): void => {
      pot.setPot(value);
      state.value = pot.state.pot;
    };
    turn(numberOf(ctx.values.position));
    return {
      peripherals: [pot],
      state: () => state,
      setControl(key, value) {
        if (key === 'position') turn(numberOf(value));
      },
    };
  },
  idle: (_props, values) => ({ value: adcOf(values.position, DEFAULT_POSITION) }),
};

/**
 * Light sensor: an LDR in a voltage divider. More light moves the reading up
 * ('brighter-higher') or down ('brighter-lower'), depending on which side of
 * the divider the LDR is on; it never quite reaches 0 or 1023.
 */
export const ldrPart: PartModule<LdrState> = {
  def: {
    type: 'ldr',
    name: 'Light sensor',
    labelPrefix: 'Light sensor',
    category: 'sensor',
    description: 'Measures how bright it is: the number changes when you shine a light on it or cover it.',
    size: LDR_SIZE,
    terminals: () => rowTerminals(LDR_SIZE, [VCC, SIGNAL, GND]),
    props: [
      {
        key: 'direction',
        label: 'Reading',
        kind: 'select',
        default: 'brighter-higher',
        options: [
          { value: 'brighter-higher', label: 'More light gives a higher number' },
          { value: 'brighter-lower', label: 'More light gives a lower number' },
        ],
      },
    ],
    controls: [{ key: 'light', label: 'Light', kind: 'range', min: 0, max: 100, unit: '%', default: DEFAULT_LIGHT }],
  },
  build(ctx) {
    const ldr = new PotLdrPeripheral(wiredPin(ctx, 'sig'), {
      id: ctx.part.id,
      source: 'ldr',
      ldrDirection: ldrDirectionOf(ctx.props),
    });
    const state: LdrState = { light: ldr.state.light, adc: ldr.state.adc };
    const shine = (percent: number): void => {
      ldr.setLight(percent);
      state.light = ldr.state.light;
      state.adc = ldr.state.adc;
    };
    shine(numberOf(ctx.values.light));
    return {
      peripherals: [ldr],
      state: () => state,
      setControl(key, value) {
        if (key === 'light') shine(numberOf(value));
      },
    };
  },
  idle(props, values) {
    const light = lightOf(values.light);
    return { light, adc: ldrDividerAdc(light, ldrDirectionOf(props)) };
  },
};
