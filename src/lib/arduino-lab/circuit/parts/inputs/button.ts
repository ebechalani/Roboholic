/**
 * The push button and the slide switch: one contact between a pin and a
 * supply rail, with or without a resistor on the module.
 */
import { ButtonPeripheral, type ButtonWiring } from '../../../engine/peripherals/button';
import type { ButtonState } from '../../../engine/types';
import { GND, VCC, rowTerminals, type TerminalSpec } from '../../layout';
import type { PartModule, PartProps, PropDef, TerminalDef } from '../../types';
import { flagOf, wiredPin } from './shared';

export type { ButtonState };

/** What the slide switch view draws. */
export interface SlideSwitchState {
  /** The lever is in the ON position (the contact is closed). */
  on: boolean;
}

const BUTTON_SIZE = { w: 60, h: 76 };
const SWITCH_SIZE = { w: 60, h: 68 };

/** The pin a sketch reads. The contact drives it, so it needs a pin of its own. */
const SIGNAL: TerminalSpec = { id: 'sig', label: 'S', need: 'digital', drives: true };

/** Cap colours a push button comes in. */
export const BUTTON_COLORS = ['red', 'blue', 'green', 'yellow', 'black'] as const;

const COLOR_LABELS: Record<(typeof BUTTON_COLORS)[number], string> = {
  red: 'Red',
  blue: 'Blue',
  green: 'Green',
  yellow: 'Yellow',
  black: 'Black',
};

/**
 * The 'wiring' setting of a button or a slide switch. `closed` is the word
 * for the contact being closed: a button is "pressed", a switch is "on".
 */
function wiringProp(closed: string): PropDef {
  return {
    key: 'wiring',
    label: 'Wiring',
    kind: 'select',
    default: 'pulldown',
    options: [
      { value: 'pulldown', label: `Pull-down resistor (${closed} reads HIGH)` },
      { value: 'pullup', label: `Pull-up resistor (${closed} reads LOW)` },
      { value: 'none', label: `No resistor (${closed} reads LOW, needs INPUT_PULLUP)` },
    ],
  };
}

/** The 'wiring' setting of a part; anything unknown counts as the default pull-down. */
export function wiringOf(props: PartProps): ButtonWiring {
  const wiring = props.wiring;
  return wiring === 'pullup' || wiring === 'none' ? wiring : 'pulldown';
}

/** A module with a resistor needs 5V as well; a bare contact only joins its pin to GND. */
function contactTerminals(size: { w: number; h: number }, props: PartProps): TerminalDef[] {
  return rowTerminals(size, wiringOf(props) === 'none' ? [SIGNAL, GND] : [VCC, SIGNAL, GND]);
}

/**
 * Push button: closed only while it is held down. With a pull-down resistor
 * a press reads HIGH, with a pull-up it reads LOW, and without a resistor a
 * press reads LOW and the released pin floats (the sketch needs INPUT_PULLUP).
 */
export const buttonPart: PartModule<ButtonState> = {
  def: {
    type: 'button',
    name: 'Push button',
    labelPrefix: 'Button',
    category: 'input',
    description: 'A button that is on only while you hold it down, like a doorbell.',
    size: BUTTON_SIZE,
    terminals: (props) => contactTerminals(BUTTON_SIZE, props),
    props: [
      wiringProp('pressed'),
      {
        key: 'color',
        label: 'Colour',
        kind: 'select',
        default: 'red',
        options: BUTTON_COLORS.map((value) => ({ value, label: COLOR_LABELS[value] })),
      },
    ],
    controls: [{ key: 'pressed', label: 'Press', kind: 'momentary' }],
  },
  build(ctx) {
    const button = new ButtonPeripheral(ctx.part.id, wiredPin(ctx, 'sig'), { wiring: wiringOf(ctx.props) });
    if (flagOf(ctx.values.pressed)) button.press();
    return {
      peripherals: [button],
      state: () => button.state,
      setControl(key, value) {
        if (key !== 'pressed') return;
        if (flagOf(value)) button.press();
        else button.release();
      },
    };
  },
  idle: (_props, values) => ({ pressed: flagOf(values.pressed) }),
};

/**
 * Slide switch: a button that stays pressed for as long as the lever is in
 * the ON position, so the same three wirings apply.
 */
export const slideSwitchPart: PartModule<SlideSwitchState> = {
  def: {
    type: 'slide-switch',
    name: 'Slide switch',
    labelPrefix: 'Switch',
    category: 'input',
    description: 'A switch that stays where you slide it: on or off.',
    size: SWITCH_SIZE,
    terminals: (props) => contactTerminals(SWITCH_SIZE, props),
    props: [wiringProp('on')],
    controls: [{ key: 'on', label: 'On', kind: 'toggle', default: false }],
  },
  build(ctx) {
    const contact = new ButtonPeripheral(ctx.part.id, wiredPin(ctx, 'sig'), { wiring: wiringOf(ctx.props) });
    const state: SlideSwitchState = { on: false };
    const slide = (on: boolean): void => {
      state.on = on;
      if (on) contact.press();
      else contact.release();
    };
    slide(flagOf(ctx.values.on));
    return {
      peripherals: [contact],
      state: () => state,
      setControl(key, value) {
        if (key === 'on') slide(flagOf(value));
      },
    };
  },
  idle: (_props, values) => ({ on: flagOf(values.on) }),
};
