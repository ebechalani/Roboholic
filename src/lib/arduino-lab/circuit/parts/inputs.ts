/**
 * Parts the student operates or that sense the world with one signal pin:
 * push button, slide switch, potentiometer, light sensor, the generic
 * digital and analog sensor modules and the joystick.
 *
 * Each module lives in `inputs/*`; this file gathers them for the catalogue
 * and is the one place the views and the tests import the family from.
 */
import type { PartModule } from '../types';
import { buttonPart, slideSwitchPart } from './inputs/button';
import { joystickPart } from './inputs/joystick';
import { ldrPart, potentiometerPart } from './inputs/potldr';
import { analogSensorPart, digitalSensorPart } from './inputs/sensors';

export { BUTTON_COLORS, buttonPart, slideSwitchPart, wiringOf } from './inputs/button';
export type { ButtonState, SlideSwitchState } from './inputs/button';
export { ldrDirectionOf, ldrPart, potentiometerPart } from './inputs/potldr';
export type { LdrState, PotentiometerState } from './inputs/potldr';
export {
  ANALOG_SENSOR_KINDS,
  DIGITAL_SENSOR_KINDS,
  activeLevelOf,
  analogSensorKind,
  analogSensorPart,
  digitalSensorKind,
  digitalSensorPart,
  lm35Celsius,
} from './inputs/sensors';
export type {
  ActiveLevel,
  AnalogSensorKind,
  AnalogSensorKindInfo,
  AnalogSensorState,
  DigitalSensorKind,
  DigitalSensorKindInfo,
  DigitalSensorState,
} from './inputs/sensors';
export { joystickPart } from './inputs/joystick';
export type { JoystickState } from './inputs/joystick';

/** The "inputs" family, in palette order. */
export const INPUT_PARTS: PartModule[] = [
  buttonPart,
  slideSwitchPart,
  potentiometerPart,
  ldrPart,
  digitalSensorPart,
  analogSensorPart,
  joystickPart,
];
