/**
 * The block editor's toolbox: Arduino, Lights, Sound, Motion, Inputs,
 * Sensors, Display, Serial, Pins, then Blockly's Logic, Loops, Math, Text,
 * Variables and Functions. Number and text inputs carry shadow blocks so
 * that every block dragged out is complete.
 */
import type * as Blockly from 'blockly';
import { BLOCK_COLOURS, LOOP_HAT_TYPE, SETUP_HAT_TYPE } from './blocks';

type Shadow = { shadow: { type: string; fields: Record<string, unknown> } };
type Inputs = Record<string, Shadow>;

interface BlockItem {
  kind: 'block';
  type: string;
  fields?: Record<string, unknown>;
  inputs?: Inputs;
}

function num(n: number): Shadow {
  return { shadow: { type: 'math_number', fields: { NUM: n } } };
}

function str(text: string): Shadow {
  return { shadow: { type: 'text', fields: { TEXT: text } } };
}

function block(type: string, inputs?: Inputs, fields?: Record<string, unknown>): BlockItem {
  const item: BlockItem = { kind: 'block', type };
  if (inputs) item.inputs = inputs;
  if (fields) item.fields = fields;
  return item;
}

function category(name: string, colour: string, contents: BlockItem[]): Record<string, unknown> {
  return { kind: 'category', name, colour, contents };
}

/** The toolbox definition handed to `Blockly.inject`. */
export const LAB_TOOLBOX: Blockly.utils.toolbox.ToolboxDefinition = {
  kind: 'categoryToolbox',
  contents: [
    category('Arduino', BLOCK_COLOURS.arduino, [
      block(SETUP_HAT_TYPE),
      block(LOOP_HAT_TYPE),
      block('lab_wait_seconds', { SECONDS: num(1) }),
      block('lab_wait_ms', { MS: num(100) }),
      block('lab_millis'),
    ]),
    category('Lights', BLOCK_COLOURS.lights, [
      block('lab_led_set'),
      block('lab_led_brightness', { VALUE: num(128) }),
      block('lab_rgb_colour'),
      block('lab_neopixel_pixel', { INDEX: num(0) }),
      block('lab_neopixel_fill'),
      block('lab_neopixel_show'),
      block('lab_relay_set'),
      block('lab_display_digit', { DIGIT: num(8) }),
      block('lab_builtin_led'),
    ]),
    category('Sound', BLOCK_COLOURS.sound, [
      block('lab_buzzer_beep', { FREQ: num(440), MS: num(200) }),
      block('lab_buzzer_note', { MS: num(300) }),
      block('lab_buzzer_stop'),
    ]),
    category('Motion', BLOCK_COLOURS.motion, [
      block('lab_servo_angle', { ANGLE: num(90) }),
      block('lab_motor_set'),
      block('lab_motor_speed', { SPEED: num(255) }),
    ]),
    category('Inputs', BLOCK_COLOURS.inputs, [
      block('lab_button_pressed'),
      block('lab_switch_on'),
      block('lab_pot_value'),
      block('lab_ldr_light'),
      block('lab_dsensor_active'),
      block('lab_asensor_value'),
      block('lab_joystick_x'),
      block('lab_joystick_y'),
      block('lab_joystick_pressed'),
    ]),
    category('Sensors', BLOCK_COLOURS.sensors, [
      block('lab_ultrasonic_cm'),
      block('lab_dht_temperature'),
      block('lab_dht_humidity'),
    ]),
    category('Display', BLOCK_COLOURS.display, [
      block('lab_lcd_write', { TEXT: str('Hello!'), COL: num(0), ROW: num(0) }),
      block('lab_lcd_clear'),
      block('lab_lcd_backlight'),
    ]),
    category('Serial', BLOCK_COLOURS.serial, [
      block('lab_println', { VALUE: str('Hello!') }),
      block('lab_print', { VALUE: str('Hello!') }),
    ]),
    category('Pins', BLOCK_COLOURS.pins, [
      block('lab_pin_write', undefined, { PIN: '13', LEVEL: 'HIGH' }),
      block('lab_pin_read', undefined, { PIN: '2' }),
      block('lab_analog_read', undefined, { PIN: 'A0' }),
      block('lab_analog_write', { VALUE: num(128) }, { PIN: '9' }),
    ]),
    category('Logic', BLOCK_COLOURS.logic, [
      block('controls_if'),
      block('logic_compare'),
      block('logic_operation'),
      block('logic_negate'),
      block('logic_boolean'),
      block('logic_ternary'),
    ]),
    category('Loops', BLOCK_COLOURS.loops, [
      block('controls_repeat_ext', { TIMES: num(10) }),
      block('controls_whileUntil'),
      block('controls_for', { FROM: num(1), TO: num(10), BY: num(1) }),
      block('controls_flow_statements'),
    ]),
    category('Math', BLOCK_COLOURS.math, [
      block('math_number', undefined, { NUM: 0 }),
      block('math_arithmetic', { A: num(1), B: num(1) }),
      block('lab_map', { VALUE: num(512), FROM_LOW: num(0), FROM_HIGH: num(1023), TO_LOW: num(0), TO_HIGH: num(180) }),
      block('math_random_int', { FROM: num(1), TO: num(6) }),
      block('math_modulo', { DIVIDEND: num(10), DIVISOR: num(3) }),
      block('math_round', { NUM: num(3.1) }),
      block('math_single', { NUM: num(9) }),
      block('math_trig', { NUM: num(45) }),
      block('math_constant'),
      block('math_number_property', { NUMBER_TO_CHECK: num(0) }),
      block('math_constrain', { VALUE: num(50), LOW: num(0), HIGH: num(100) }),
      block('math_random_float'),
    ]),
    category('Text', BLOCK_COLOURS.text, [
      block('text'),
      block('text_join'),
      block('text_length', { VALUE: str('abc') }),
      block('text_isEmpty', { VALUE: str('') }),
      block('text_append', { TEXT: str('') }),
      block('text_changeCase', { TEXT: str('abc') }),
      block('text_trim', { TEXT: str(' abc ') }),
    ]),
    { kind: 'category', name: 'Variables', colour: BLOCK_COLOURS.variables, custom: 'VARIABLE' },
    { kind: 'category', name: 'Functions', colour: BLOCK_COLOURS.functions, custom: 'PROCEDURE' },
  ],
} as unknown as Blockly.utils.toolbox.ToolboxInfo;
