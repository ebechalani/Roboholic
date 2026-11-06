/**
 * The thumb joystick module: two analog axes and a click button.
 */
import { JoystickPeripheral, type JoystickState } from '../../../engine/peripherals/joystick';
import { GND, VCC, rowTerminals, type TerminalSpec } from '../../layout';
import type { PartModule } from '../../types';
import { adcOf, flagOf, numberOf, wiredPin } from './shared';

export type { JoystickState };

const SIZE = { w: 96, h: 104 };

/** Where an axis rests when nobody touches the stick. */
const CENTRE = 512;

/** The pins in the order they sit on the real module. Each output needs a pin of its own. */
const TERMINALS: readonly TerminalSpec[] = [
  GND,
  VCC,
  { id: 'vrx', label: 'VRx', need: 'analog', drives: true },
  { id: 'vry', label: 'VRy', need: 'analog', drives: true },
  // The button is a bonus: the two axes work without it.
  { id: 'sw', label: 'SW', need: 'digital', drives: true, optional: true },
];

/**
 * Joystick: analogRead on VRx and VRy follows the stick (512 in the middle).
 * Pushing the stick down pulls SW to GND; released, SW floats, so the sketch
 * reads it with INPUT_PULLUP and sees LOW while it is pushed.
 */
export const joystickPart: PartModule<JoystickState> = {
  def: {
    type: 'joystick',
    name: 'Joystick',
    labelPrefix: 'Joystick',
    category: 'input',
    description: 'A thumb stick like the one on a game controller: push it in any direction, or press it down to click.',
    size: SIZE,
    terminals: () => rowTerminals(SIZE, TERMINALS),
    props: [],
    controls: [
      { key: 'x', label: 'X', kind: 'range', min: 0, max: 1023, default: CENTRE },
      { key: 'y', label: 'Y', kind: 'range', min: 0, max: 1023, default: CENTRE },
      { key: 'pressed', label: 'Press', kind: 'momentary' },
    ],
  },
  build(ctx) {
    const stick = new JoystickPeripheral(ctx.part.id, wiredPin(ctx, 'vrx'), wiredPin(ctx, 'vry'), ctx.pin('sw'));
    stick.setX(numberOf(ctx.values.x));
    stick.setY(numberOf(ctx.values.y));
    if (flagOf(ctx.values.pressed)) stick.press();
    return {
      peripherals: [stick],
      state: () => stick.state,
      setControl(key, value) {
        if (key === 'x') stick.setX(numberOf(value));
        else if (key === 'y') stick.setY(numberOf(value));
        else if (key === 'pressed') {
          if (flagOf(value)) stick.press();
          else stick.release();
        }
      },
    };
  },
  idle: (_props, values) => ({
    x: adcOf(values.x, CENTRE),
    y: adcOf(values.y, CENTRE),
    pressed: flagOf(values.pressed),
  }),
};
