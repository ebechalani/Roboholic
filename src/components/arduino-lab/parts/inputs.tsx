import type { PartView } from './types';
import { AnalogSensorView } from './inputs/analog-sensor';
import { ButtonView, SlideSwitchView } from './inputs/button';
import { DigitalSensorView } from './inputs/digital-sensor';
import { JoystickView } from './inputs/joystick';
import { LdrView, PotentiometerView } from './inputs/potldr';

export { AnalogSensorView, ButtonView, DigitalSensorView, JoystickView, LdrView, PotentiometerView, SlideSwitchView };

/** Drawings of the "inputs" part family, keyed by part type. */
export const INPUT_VIEWS: Record<string, PartView> = {
  button: ButtonView,
  'slide-switch': SlideSwitchView,
  potentiometer: PotentiometerView,
  ldr: LdrView,
  'digital-sensor': DigitalSensorView,
  'analog-sensor': AnalogSensorView,
  joystick: JoystickView,
};
