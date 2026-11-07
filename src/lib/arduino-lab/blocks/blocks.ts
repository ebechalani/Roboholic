/**
 * Definitions of the lab's own blocks (docs/ARDUINO_LAB.md §10,
 * "BlocksEditor"): the two hats, and blocks about the student's own parts
 * ("turn [LED 1] on", "[Button 1] is pressed?"), the Serial Monitor and the
 * UNO's pins. Logic, loops, maths, text, variables and functions are
 * Blockly's own blocks.
 *
 * Every block is defined with JSON so it works in the browser and headless
 * in Node. The tables here (colours, notes, which part each block uses) are
 * shared with the generator, the toolbox and the editor's warnings.
 */
import * as Blockly from 'blockly';
import { PART_FIELD_TYPE, blocksCircuit, registerPartField } from './fields';
import { describeWiring, type PartKind, type PartNeeds } from './parts';

/** Colour of each toolbox category and its blocks (hex, or a Blockly hue for Blockly's own blocks). */
export const BLOCK_COLOURS = {
  arduino: '#00878F',
  lights: '#C2410C',
  sound: '#BE185D',
  motion: '#7C3AED',
  inputs: '#2563EB',
  sensors: '#0E7490',
  display: '#4338CA',
  serial: '#475569',
  pins: '#334155',
  logic: '210',
  loops: '120',
  math: '230',
  text: '160',
  variables: '330',
  functions: '290',
} as const;

/** The colours a light can be set to, with the red, green and blue amounts generated for each. */
export const LIGHT_COLOURS: ReadonlyArray<{ label: string; value: string; rgb: readonly [number, number, number] }> = [
  { label: 'red', value: 'RED', rgb: [255, 0, 0] },
  { label: 'orange', value: 'ORANGE', rgb: [255, 100, 0] },
  { label: 'yellow', value: 'YELLOW', rgb: [255, 200, 0] },
  { label: 'green', value: 'GREEN', rgb: [0, 255, 0] },
  { label: 'cyan', value: 'CYAN', rgb: [0, 255, 255] },
  { label: 'blue', value: 'BLUE', rgb: [0, 0, 255] },
  { label: 'purple', value: 'PURPLE', rgb: [128, 0, 255] },
  { label: 'pink', value: 'PINK', rgb: [255, 0, 128] },
  { label: 'white', value: 'WHITE', rgb: [255, 255, 255] },
  { label: 'off', value: 'OFF', rgb: [0, 0, 0] },
];

/** Notes of the "play note" drop-down (C4 … C6) with their frequency in Hz. */
export const NOTES: ReadonlyArray<{ label: string; value: string; hz: number }> = [
  { label: 'C4', value: 'C4', hz: 262 },
  { label: 'D4', value: 'D4', hz: 294 },
  { label: 'E4', value: 'E4', hz: 330 },
  { label: 'F4', value: 'F4', hz: 349 },
  { label: 'G4', value: 'G4', hz: 392 },
  { label: 'A4', value: 'A4', hz: 440 },
  { label: 'B4', value: 'B4', hz: 494 },
  { label: 'C5', value: 'C5', hz: 523 },
  { label: 'D5', value: 'D5', hz: 587 },
  { label: 'E5', value: 'E5', hz: 659 },
  { label: 'F5', value: 'F5', hz: 698 },
  { label: 'G5', value: 'G5', hz: 784 },
  { label: 'A5', value: 'A5', hz: 880 },
  { label: 'B5', value: 'B5', hz: 988 },
  { label: 'C6', value: 'C6', hz: 1047 },
];

/** Pins of the "set pin" and "read pin" drop-downs, as a sketch names them. */
export const DIGITAL_PIN_NAMES: readonly string[] = [
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5',
];
/** Pins of the "read analog" drop-down. */
export const ANALOG_PIN_NAMES: readonly string[] = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
/** Pins of the "write analog" drop-down (the ~ pins). */
export const PWM_PIN_NAMES: readonly string[] = ['3', '5', '6', '9', '10', '11'];

const need = (kind: PartKind, terminals: readonly string[], pwm?: readonly string[]): PartNeeds =>
  pwm ? { kind, terminals, pwm } : { kind, terminals };

/** What each part block needs from the part chosen in its `PART` drop-down. */
export const PART_BLOCKS: Readonly<Record<string, PartNeeds>> = {
  lab_led_set: need('led', ['sig']),
  lab_led_brightness: need('led', ['sig'], ['sig']),
  lab_rgb_colour: need('rgb', ['r', 'g', 'b'], ['r', 'g', 'b']),
  lab_neopixel_pixel: need('neopixel', ['din']),
  lab_neopixel_fill: need('neopixel', ['din']),
  lab_neopixel_show: need('neopixel', ['din']),
  lab_relay_set: need('relay', ['in']),
  lab_display_digit: need('display', ['data', 'latch', 'clock']),
  lab_buzzer_beep: need('buzzer', ['sig']),
  lab_buzzer_note: need('buzzer', ['sig']),
  lab_buzzer_stop: need('buzzer', ['sig']),
  lab_servo_angle: need('servo', ['sig']),
  lab_motor_set: need('motor', ['sig']),
  lab_motor_speed: need('motor', ['sig'], ['sig']),
  lab_button_pressed: need('button', ['sig']),
  lab_switch_on: need('switch', ['sig']),
  lab_pot_value: need('pot', ['sig']),
  lab_ldr_light: need('ldr', ['sig']),
  lab_dsensor_active: need('dsensor', ['out']),
  lab_asensor_value: need('asensor', ['out']),
  lab_joystick_x: need('joystick', ['vrx']),
  lab_joystick_y: need('joystick', ['vry']),
  lab_joystick_pressed: need('joystick', ['sw']),
  lab_ultrasonic_cm: need('ultrasonic', ['trig', 'echo']),
  lab_dht_temperature: need('dht', ['data']),
  lab_dht_humidity: need('dht', ['data']),
  lab_lcd_write: need('lcd', []),
  lab_lcd_clear: need('lcd', []),
  lab_lcd_backlight: need('lcd', []),
};

/** The "when the Arduino starts" hat (its blocks go into `setup()`). */
export const SETUP_HAT_TYPE = 'lab_setup';
/** The "forever" hat (its blocks go into `loop()`). */
export const LOOP_HAT_TYPE = 'lab_loop';

const EXT = {
  hatCap: 'lab_hat_cap',
  partTooltip: 'lab_part_tooltip',
} as const;

const ON_OFF = [
  ['on', 'ON'],
  ['off', 'OFF'],
];

const HIGH_LOW = [
  ['HIGH', 'HIGH'],
  ['LOW', 'LOW'],
];

const pinOptions = (names: readonly string[]) => names.map((n) => [n, n]);

type Json = Record<string, unknown>;

function statement(colour: string, def: Json): Json {
  return { previousStatement: null, nextStatement: null, inputsInline: true, colour, ...def };
}

function value(check: string, colour: string, def: Json): Json {
  return { output: check, inputsInline: true, colour, ...def };
}

/** A part block: its drop-down offers the circuit's parts, its tooltip says where the chosen one is wired. */
function partStatement(colour: string, def: Json): Json {
  return statement(colour, { extensions: [EXT.partTooltip], ...def });
}

function partValue(check: string, colour: string, def: Json): Json {
  return value(check, colour, { extensions: [EXT.partTooltip], ...def });
}

const part = (kind: PartKind): Json => ({ type: PART_FIELD_TYPE, name: 'PART', kind });
const num = (name: string): Json => ({ type: 'input_value', name, check: 'Number' });
const anyValue = (name: string): Json => ({ type: 'input_value', name });
const dropdown = (name: string, options: unknown[]): Json => ({ type: 'field_dropdown', name, options });
const colourDropdown = (): Json => dropdown('COLOUR', LIGHT_COLOURS.map((c) => [c.label, c.value]));

const C = BLOCK_COLOURS;

/** JSON definitions of every lab block. */
const BLOCK_DEFINITIONS: Json[] = [
  // --- Arduino ---------------------------------------------------------------
  {
    type: SETUP_HAT_TYPE,
    message0: 'when the Arduino starts',
    message1: '%1',
    args1: [{ type: 'input_statement', name: 'DO' }],
    colour: C.arduino,
    tooltip: 'The blocks inside run once, when the Arduino starts or is reset.',
    extensions: [EXT.hatCap],
  },
  {
    type: LOOP_HAT_TYPE,
    message0: 'forever',
    message1: '%1',
    args1: [{ type: 'input_statement', name: 'DO' }],
    colour: C.arduino,
    tooltip: 'The blocks inside run again and again, for as long as the Arduino is on.',
    extensions: [EXT.hatCap],
  },
  statement(C.arduino, {
    type: 'lab_wait_seconds',
    message0: 'wait %1 seconds',
    args0: [num('SECONDS')],
    tooltip: 'Waits for some seconds before the next block.',
  }),
  statement(C.arduino, {
    type: 'lab_wait_ms',
    message0: 'wait %1 milliseconds',
    args0: [num('MS')],
    tooltip: 'Waits for some milliseconds before the next block. 1000 milliseconds are 1 second.',
  }),
  value('Number', C.arduino, {
    type: 'lab_millis',
    message0: 'time since start (ms)',
    tooltip: 'How many milliseconds have passed since the Arduino started.',
  }),

  // --- Lights ----------------------------------------------------------------
  partStatement(C.lights, {
    type: 'lab_led_set',
    message0: 'turn %1 %2',
    args0: [part('led'), dropdown('STATE', ON_OFF)],
    tooltip: 'Switches an LED on or off.',
  }),
  partStatement(C.lights, {
    type: 'lab_led_brightness',
    message0: 'set %1 brightness to %2',
    args0: [part('led'), num('VALUE')],
    tooltip: 'Makes an LED dim or bright: 0 is off, 255 is fully on. The LED needs a ~ pin for this.',
  }),
  partStatement(C.lights, {
    type: 'lab_rgb_colour',
    message0: 'set %1 colour to %2',
    args0: [part('rgb'), colourDropdown()],
    tooltip: 'Lights an RGB LED in a colour, or switches it off.',
  }),
  partStatement(C.lights, {
    type: 'lab_neopixel_pixel',
    message0: 'set %1 pixel %2 to %3',
    args0: [part('neopixel'), num('INDEX'), colourDropdown()],
    tooltip: 'Chooses the colour of one light. The first light is number 0. Use "show" to light them up.',
  }),
  partStatement(C.lights, {
    type: 'lab_neopixel_fill',
    message0: 'set all %1 pixels to %2',
    args0: [part('neopixel'), colourDropdown()],
    tooltip: 'Chooses one colour for every light. Use "show" to light them up.',
  }),
  partStatement(C.lights, {
    type: 'lab_neopixel_show',
    message0: 'show %1',
    args0: [part('neopixel')],
    tooltip: 'Sends the colours you chose to the lights, so you can see them.',
  }),
  partStatement(C.lights, {
    type: 'lab_relay_set',
    message0: 'turn %1 %2',
    args0: [part('relay'), dropdown('STATE', ON_OFF)],
    tooltip: 'Switches a relay on or off. A relay is a switch the Arduino can flip.',
  }),
  partStatement(C.lights, {
    type: 'lab_display_digit',
    message0: 'show digit %1 on %2',
    args0: [num('DIGIT'), part('display')],
    tooltip: 'Shows a digit from 0 to 9 on a 7-segment display. Any other number makes it blank.',
  }),
  statement(C.lights, {
    type: 'lab_builtin_led',
    message0: 'built-in LED %1',
    args0: [dropdown('STATE', ON_OFF)],
    tooltip: 'Switches the small L light on the Arduino, on pin 13.',
  }),

  // --- Sound -----------------------------------------------------------------
  partStatement(C.sound, {
    type: 'lab_buzzer_beep',
    message0: 'beep %1 at %2 Hz for %3 ms',
    args0: [part('buzzer'), num('FREQ'), num('MS')],
    tooltip: 'Plays a sound for some milliseconds. More Hz is a higher sound.',
  }),
  partStatement(C.sound, {
    type: 'lab_buzzer_note',
    message0: 'play note %1 on %2 for %3 ms',
    args0: [dropdown('NOTE', NOTES.map((n) => [n.label, n.value])), part('buzzer'), num('MS')],
    tooltip: 'Plays a musical note for some milliseconds.',
  }),
  partStatement(C.sound, {
    type: 'lab_buzzer_stop',
    message0: 'stop %1',
    args0: [part('buzzer')],
    tooltip: 'Stops the sound of a buzzer.',
  }),

  // --- Motion ----------------------------------------------------------------
  partStatement(C.motion, {
    type: 'lab_servo_angle',
    message0: 'turn %1 to %2 degrees',
    args0: [part('servo'), num('ANGLE')],
    tooltip: 'Turns a servo arm to an angle from 0 to 180 degrees.',
  }),
  partStatement(C.motion, {
    type: 'lab_motor_set',
    message0: 'turn %1 %2',
    args0: [part('motor'), dropdown('STATE', ON_OFF)],
    tooltip: 'Starts or stops a DC motor.',
  }),
  partStatement(C.motion, {
    type: 'lab_motor_speed',
    message0: 'set %1 speed to %2',
    args0: [part('motor'), num('SPEED')],
    tooltip: 'Sets how fast a DC motor spins: 0 is stopped, 255 is full speed. The motor needs a ~ pin for this.',
  }),

  // --- Inputs ----------------------------------------------------------------
  partValue('Boolean', C.inputs, {
    type: 'lab_button_pressed',
    message0: '%1 is pressed?',
    args0: [part('button')],
    tooltip: 'True while the button is held down.',
  }),
  partValue('Boolean', C.inputs, {
    type: 'lab_switch_on',
    message0: '%1 is on?',
    args0: [part('switch')],
    tooltip: 'True while the slide switch is in the ON position.',
  }),
  partValue('Number', C.inputs, {
    type: 'lab_pot_value',
    message0: '%1 value (0-1023)',
    args0: [part('pot')],
    tooltip: 'Where the knob of a potentiometer is turned: 0 at one end, 1023 at the other.',
  }),
  partValue('Number', C.inputs, {
    type: 'lab_ldr_light',
    message0: '%1 light (0-1023)',
    args0: [part('ldr')],
    tooltip: 'How much light the sensor sees: 0 is dark, 1023 is very bright.',
  }),
  partValue('Boolean', C.inputs, {
    type: 'lab_dsensor_active',
    message0: '%1 detects something?',
    args0: [part('dsensor')],
    tooltip: 'True while the sensor detects something: movement, a tilt, an obstacle, a touch …',
  }),
  partValue('Number', C.inputs, {
    type: 'lab_asensor_value',
    message0: '%1 value',
    args0: [part('asensor')],
    tooltip: 'What an analog sensor measures, as a number from 0 to 1023.',
  }),
  partValue('Number', C.inputs, {
    type: 'lab_joystick_x',
    message0: '%1 x',
    args0: [part('joystick')],
    tooltip: 'Where the joystick is pushed, left to right: 0 to 1023, about 512 in the middle.',
  }),
  partValue('Number', C.inputs, {
    type: 'lab_joystick_y',
    message0: '%1 y',
    args0: [part('joystick')],
    tooltip: 'Where the joystick is pushed, up and down: 0 to 1023, about 512 in the middle.',
  }),
  partValue('Boolean', C.inputs, {
    type: 'lab_joystick_pressed',
    message0: '%1 pressed?',
    args0: [part('joystick')],
    tooltip: 'True while the joystick is pressed down like a button. Its SW pin must be wired.',
  }),

  // --- Sensors ---------------------------------------------------------------
  partValue('Number', C.sensors, {
    type: 'lab_ultrasonic_cm',
    message0: '%1 distance (cm)',
    args0: [part('ultrasonic')],
    tooltip: 'How far away the thing in front of the sensor is, in centimetres. 0 means nothing answered.',
  }),
  partValue('Number', C.sensors, {
    type: 'lab_dht_temperature',
    message0: '%1 temperature (°C)',
    args0: [part('dht')],
    tooltip: 'The temperature the sensor measures, in degrees Celsius.',
  }),
  partValue('Number', C.sensors, {
    type: 'lab_dht_humidity',
    message0: '%1 humidity (%%)',
    args0: [part('dht')],
    tooltip: 'How damp the air is, in percent.',
  }),

  // --- Display ---------------------------------------------------------------
  partStatement(C.display, {
    type: 'lab_lcd_write',
    message0: '%1 write %2 at column %3 row %4',
    args0: [part('lcd'), anyValue('TEXT'), num('COL'), num('ROW')],
    tooltip: 'Writes text or a number on the screen. Columns go from 0 to 15, rows are 0 (top) and 1 (bottom).',
  }),
  partStatement(C.display, {
    type: 'lab_lcd_clear',
    message0: 'clear %1',
    args0: [part('lcd')],
    tooltip: 'Wipes everything off the screen.',
  }),
  partStatement(C.display, {
    type: 'lab_lcd_backlight',
    message0: '%1 backlight %2',
    args0: [part('lcd'), dropdown('STATE', ON_OFF)],
    tooltip: 'Switches the light behind the screen on or off.',
  }),

  // --- Serial ----------------------------------------------------------------
  statement(C.serial, {
    type: 'lab_print',
    message0: 'print %1',
    args0: [anyValue('VALUE')],
    tooltip: 'Sends text or a number to the Serial Monitor, on the same line.',
  }),
  statement(C.serial, {
    type: 'lab_println',
    message0: 'print %1 and new line',
    args0: [anyValue('VALUE')],
    tooltip: 'Sends text or a number to the Serial Monitor, then starts a new line.',
  }),

  // --- Pins (advanced) ---------------------------------------------------------
  statement(C.pins, {
    type: 'lab_pin_write',
    message0: 'set pin %1 %2',
    args0: [dropdown('PIN', pinOptions(DIGITAL_PIN_NAMES)), dropdown('LEVEL', HIGH_LOW)],
    tooltip: 'Sets a pin to HIGH (5 volts) or LOW (0 volts), with digitalWrite.',
  }),
  value('Number', C.pins, {
    type: 'lab_pin_read',
    message0: 'read pin %1',
    args0: [dropdown('PIN', pinOptions(DIGITAL_PIN_NAMES))],
    tooltip: 'Reads a pin with digitalRead: 1 for HIGH, 0 for LOW.',
  }),
  value('Number', C.pins, {
    type: 'lab_analog_read',
    message0: 'read analog %1',
    args0: [dropdown('PIN', pinOptions(ANALOG_PIN_NAMES))],
    tooltip: 'Reads the voltage on an analog pin with analogRead: 0 (0 volts) to 1023 (5 volts).',
  }),
  statement(C.pins, {
    type: 'lab_analog_write',
    message0: 'write analog %1 to pin %2',
    args0: [num('VALUE'), dropdown('PIN', pinOptions(PWM_PIN_NAMES))],
    tooltip: 'Makes a ~ pin partly on with analogWrite: 0 is off, 255 is fully on.',
  }),

  // --- Math (extra) ------------------------------------------------------------
  value('Number', C.math, {
    type: 'lab_map',
    message0: 'map %1 from %2 – %3 to %4 – %5',
    args0: [num('VALUE'), num('FROM_LOW'), num('FROM_HIGH'), num('TO_LOW'), num('TO_HIGH')],
    tooltip: 'Changes a number from one range to another, like 0–1023 from a knob to 0–180 for a servo.',
  }),
];

/** Every lab block type, in definition order. */
export const LAB_BLOCK_TYPES: readonly string[] = BLOCK_DEFINITIONS.map((d) => d['type'] as string);

/**
 * Define every lab block (and the part drop-down and extensions they use).
 * Safe to call more than once.
 */
export function registerLabBlocks(): void {
  registerPartField();
  if (!Blockly.Extensions.isRegistered(EXT.hatCap)) {
    Blockly.Extensions.register(EXT.hatCap, function (this: Blockly.Block) {
      this.hat = 'cap';
    });
  }
  if (!Blockly.Extensions.isRegistered(EXT.partTooltip)) {
    Blockly.Extensions.register(EXT.partTooltip, function (this: Blockly.Block) {
      const base = typeof this.tooltip === 'string' ? this.tooltip : '';
      this.setTooltip(() => {
        const wiring = describeWiring(blocksCircuit(), String(this.getFieldValue('PART') ?? ''));
        return wiring ? `${base} ${wiring}` : base;
      });
    });
  }
  if (Blockly.Blocks[SETUP_HAT_TYPE]) return;
  Blockly.common.defineBlocksWithJsonArray(BLOCK_DEFINITIONS);
}
