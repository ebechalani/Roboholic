/**
 * Arduino code for the lab's own blocks (`lab_*`, see `blocks.ts`).
 *
 * A part block asks the generator for its part with `usePart`; when the part
 * cannot be used (gone, not wired, wired to 5V…) it generates nothing and
 * the generator writes a comment line saying what to connect instead. Value
 * blocks then give a harmless default (`false`, `0`) so the sketch still
 * compiles.
 */
// These are Blockly code generators, not React components: a statement block
// that only collects code returns null, which the React lint rule misreads.
/* eslint-disable react/display-name */
import type * as Blockly from 'blockly';
import { LIGHT_COLOURS, LOOP_HAT_TYPE, NOTES, PART_BLOCKS, SETUP_HAT_TYPE } from './blocks';
import { Order, formatNumber, type ArduinoGenerator, type PartHandle } from './generator';
import { partProps, rgbIsAnode } from './parts';

type Block = Blockly.Block;
type Value = [string, Order];

/** HIGH for an "on" drop-down, LOW for "off". */
function level(block: Block, field = 'STATE'): 'HIGH' | 'LOW' {
  return block.getFieldValue(field) === 'OFF' ? 'LOW' : 'HIGH';
}

/** The red, green and blue amounts of the colour chosen in a `COLOUR` drop-down. */
function colourOf(block: Block): readonly [number, number, number] {
  const value = String(block.getFieldValue('COLOUR'));
  return (LIGHT_COLOURS.find((c) => c.value === value) ?? LIGHT_COLOURS[LIGHT_COLOURS.length - 1]).rgb;
}

/** The part of a part block (null when it cannot be used: the generator has noted why). */
function partOf(block: Block, gen: ArduinoGenerator): PartHandle | null {
  const needs = PART_BLOCKS[block.type];
  return needs ? gen.usePart(block, needs) : null;
}

/** `tone(pin, f); delay(ms); noTone(pin);` — the sound plays for the whole time, like a note. */
function playFor(pin: string, frequency: string, duration: string): string {
  return `tone(${pin}, ${frequency});\ndelay(${duration});\nnoTone(${pin});\n`;
}

/** `digitalRead(pin) == HIGH` or `== LOW`: what "pressed", "on" or "detects" means for this wiring. */
function readsActive(pin: string, activeHigh: boolean): Value {
  return [`digitalRead(${pin}) == ${activeHigh ? 'HIGH' : 'LOW'}`, Order.EQUALITY];
}

/** Install the `forBlock` entries for the lab blocks on a generator. */
export function installLabGenerators(g: ArduinoGenerator): void {
  const f = g.forBlock;

  // --- Arduino -----------------------------------------------------------------

  f[SETUP_HAT_TYPE] = (block: Block, gen: ArduinoGenerator): null => {
    gen.addSetupCode(gen.statementToCode(block, 'DO'));
    return null;
  };

  f[LOOP_HAT_TYPE] = (block: Block, gen: ArduinoGenerator): null => {
    gen.addLoopCode(gen.statementToCode(block, 'DO'));
    return null;
  };

  f['lab_wait_seconds'] = (block: Block, gen: ArduinoGenerator): string => {
    const literal = gen.literalNumber(block, 'SECONDS');
    if (literal !== null) return `delay(${formatNumber(Math.round(literal * 1000))});\n`;
    return `delay(${gen.value(block, 'SECONDS', Order.MULTIPLICATIVE, '0')} * 1000);\n`;
  };

  f['lab_wait_ms'] = (block: Block, gen: ArduinoGenerator): string => {
    return `delay(${gen.value(block, 'MS', Order.NONE, '0')});\n`;
  };

  f['lab_millis'] = (): Value => ['millis()', Order.UNARY_POSTFIX];

  // --- Lights ------------------------------------------------------------------

  f['lab_led_set'] = (block: Block, gen: ArduinoGenerator): string => {
    const led = partOf(block, gen);
    return led ? `digitalWrite(${led.pin('sig')}, ${level(block)});\n` : '';
  };

  f['lab_led_brightness'] = (block: Block, gen: ArduinoGenerator): string => {
    const led = partOf(block, gen);
    const value = gen.value(block, 'VALUE', Order.NONE, '0');
    return led ? `analogWrite(${led.pin('sig')}, ${value});\n` : '';
  };

  f['lab_rgb_colour'] = (block: Block, gen: ArduinoGenerator): string => {
    const rgb = partOf(block, gen);
    if (!rgb) return '';
    // A common-anode LED lights a colour with LOW, so every amount is turned round.
    const amounts = colourOf(block).map((v) => (rgbIsAnode(rgb.part) ? 255 - v : v));
    return ['r', 'g', 'b'].map((t, i) => `analogWrite(${rgb.pin(t)}, ${amounts[i]});\n`).join('');
  };

  f['lab_neopixel_pixel'] = (block: Block, gen: ArduinoGenerator): string => {
    const strip = partOf(block, gen);
    const index = gen.value(block, 'INDEX', Order.NONE, '0');
    if (!strip) return '';
    const [r, gr, b] = colourOf(block);
    return `${strip.object}.setPixelColor(${index}, ${strip.object}.Color(${r}, ${gr}, ${b}));\n`;
  };

  f['lab_neopixel_fill'] = (block: Block, gen: ArduinoGenerator): string => {
    const strip = partOf(block, gen);
    if (!strip) return '';
    const [r, gr, b] = colourOf(block);
    return `${strip.object}.fill(${strip.object}.Color(${r}, ${gr}, ${b}));\n`;
  };

  f['lab_neopixel_show'] = (block: Block, gen: ArduinoGenerator): string => {
    const strip = partOf(block, gen);
    return strip ? `${strip.object}.show();\n` : '';
  };

  f['lab_relay_set'] = (block: Block, gen: ArduinoGenerator): string => {
    const relay = partOf(block, gen);
    if (!relay) return '';
    // A relay with trigger "low" switches on while its pin is LOW.
    const on = level(block) === 'HIGH';
    const activeLow = partProps(relay.part).trigger === 'low';
    return `digitalWrite(${relay.pin('in')}, ${on !== activeLow ? 'HIGH' : 'LOW'});\n`;
  };

  f['lab_display_digit'] = (block: Block, gen: ArduinoGenerator): string => {
    const digit = gen.value(block, 'DIGIT', Order.NONE, '0');
    const display = partOf(block, gen);
    if (!display) return '';
    const props = partProps(display.part);
    const bitOrder = props.order === 'Q7=a' ? 'LSBFIRST' : 'MSBFIRST';
    const anode = props.common === 'anode' ? 'true' : 'false';
    const pins = `${display.pin('data')}, ${display.pin('latch')}, ${display.pin('clock')}`;
    return `${gen.useHelper('showDigit')}(${digit}, ${pins}, ${bitOrder}, ${anode});\n`;
  };

  f['lab_builtin_led'] = (block: Block, gen: ArduinoGenerator): string => {
    return `digitalWrite(${gen.useBuiltinLed()}, ${level(block)});\n`;
  };

  // --- Sound -------------------------------------------------------------------

  f['lab_buzzer_beep'] = (block: Block, gen: ArduinoGenerator): string => {
    const buzzer = partOf(block, gen);
    const frequency = gen.value(block, 'FREQ', Order.NONE, '440');
    const duration = gen.value(block, 'MS', Order.NONE, '0');
    return buzzer ? playFor(buzzer.pin('sig'), frequency, duration) : '';
  };

  f['lab_buzzer_note'] = (block: Block, gen: ArduinoGenerator): string => {
    const buzzer = partOf(block, gen);
    const value = String(block.getFieldValue('NOTE'));
    const note = NOTES.find((n) => n.value === value) ?? NOTES[0];
    const duration = gen.value(block, 'MS', Order.NONE, '0');
    return buzzer ? playFor(buzzer.pin('sig'), String(note.hz), duration) : '';
  };

  f['lab_buzzer_stop'] = (block: Block, gen: ArduinoGenerator): string => {
    const buzzer = partOf(block, gen);
    return buzzer ? `noTone(${buzzer.pin('sig')});\n` : '';
  };

  // --- Motion ------------------------------------------------------------------

  f['lab_servo_angle'] = (block: Block, gen: ArduinoGenerator): string => {
    const servo = partOf(block, gen);
    const angle = gen.value(block, 'ANGLE', Order.NONE, '0');
    return servo ? `${servo.object}.write(${angle});\n` : '';
  };

  f['lab_motor_set'] = (block: Block, gen: ArduinoGenerator): string => {
    const motor = partOf(block, gen);
    return motor ? `digitalWrite(${motor.pin('sig')}, ${level(block)});\n` : '';
  };

  f['lab_motor_speed'] = (block: Block, gen: ArduinoGenerator): string => {
    const motor = partOf(block, gen);
    const speed = gen.value(block, 'SPEED', Order.NONE, '0');
    return motor ? `analogWrite(${motor.pin('sig')}, ${speed});\n` : '';
  };

  // --- Inputs ------------------------------------------------------------------

  /** A button or a switch: with a pull-down resistor the contact reads HIGH when closed, otherwise LOW. */
  const contact = (block: Block, gen: ArduinoGenerator): Value => {
    const p = partOf(block, gen);
    if (!p) return ['false', Order.ATOMIC];
    const wiring = partProps(p.part).wiring;
    return readsActive(p.pin('sig'), wiring !== 'pullup' && wiring !== 'none');
  };
  f['lab_button_pressed'] = contact;
  f['lab_switch_on'] = contact;

  /** `analogRead` of one terminal, or 0 when the part cannot be read. */
  const analog = (terminal: string) => (block: Block, gen: ArduinoGenerator): Value => {
    const p = partOf(block, gen);
    return p ? [`analogRead(${p.pin(terminal)})`, Order.UNARY_POSTFIX] : ['0', Order.ATOMIC];
  };
  f['lab_pot_value'] = analog('sig');
  f['lab_asensor_value'] = analog('out');
  f['lab_joystick_x'] = analog('vrx');
  f['lab_joystick_y'] = analog('vry');

  f['lab_ldr_light'] = (block: Block, gen: ArduinoGenerator): Value => {
    const p = partOf(block, gen);
    if (!p) return ['0', Order.ATOMIC];
    const read = `analogRead(${p.pin('sig')})`;
    // Wired the other way round, more light gives a lower reading: turn it round so the block still means "light".
    if (partProps(p.part).direction === 'brighter-lower') return [`1023 - ${read}`, Order.ADDITIVE];
    return [read, Order.UNARY_POSTFIX];
  };

  f['lab_dsensor_active'] = (block: Block, gen: ArduinoGenerator): Value => {
    const p = partOf(block, gen);
    if (!p) return ['false', Order.ATOMIC];
    return readsActive(p.pin('out'), partProps(p.part).activeLevel !== 'low');
  };

  f['lab_joystick_pressed'] = (block: Block, gen: ArduinoGenerator): Value => {
    const p = partOf(block, gen);
    return p ? readsActive(p.pin('sw'), false) : ['false', Order.ATOMIC];
  };

  // --- Sensors -----------------------------------------------------------------

  f['lab_ultrasonic_cm'] = (block: Block, gen: ArduinoGenerator): Value => {
    const p = partOf(block, gen);
    if (!p) return ['0', Order.ATOMIC];
    return [`${gen.useHelper('readDistanceCm')}(${p.pin('trig')}, ${p.pin('echo')})`, Order.UNARY_POSTFIX];
  };

  f['lab_dht_temperature'] = (block: Block, gen: ArduinoGenerator): Value => {
    const p = partOf(block, gen);
    return p ? [`${p.object}.readTemperature()`, Order.UNARY_POSTFIX] : ['0', Order.ATOMIC];
  };

  f['lab_dht_humidity'] = (block: Block, gen: ArduinoGenerator): Value => {
    const p = partOf(block, gen);
    return p ? [`${p.object}.readHumidity()`, Order.UNARY_POSTFIX] : ['0', Order.ATOMIC];
  };

  // --- Display -----------------------------------------------------------------

  f['lab_lcd_write'] = (block: Block, gen: ArduinoGenerator): string => {
    const lcd = partOf(block, gen);
    const text = gen.value(block, 'TEXT', Order.NONE, '""');
    const col = gen.value(block, 'COL', Order.NONE, '0');
    const row = gen.value(block, 'ROW', Order.NONE, '0');
    return lcd ? `${lcd.object}.setCursor(${col}, ${row});\n${lcd.object}.print(${text});\n` : '';
  };

  f['lab_lcd_clear'] = (block: Block, gen: ArduinoGenerator): string => {
    const lcd = partOf(block, gen);
    return lcd ? `${lcd.object}.clear();\n` : '';
  };

  f['lab_lcd_backlight'] = (block: Block, gen: ArduinoGenerator): string => {
    const lcd = partOf(block, gen);
    if (!lcd) return '';
    return level(block) === 'LOW' ? `${lcd.object}.noBacklight();\n` : `${lcd.object}.backlight();\n`;
  };

  // --- Serial ------------------------------------------------------------------

  f['lab_print'] = (block: Block, gen: ArduinoGenerator): string => {
    gen.useSerial();
    return `Serial.print(${gen.value(block, 'VALUE', Order.NONE, '""')});\n`;
  };

  f['lab_println'] = (block: Block, gen: ArduinoGenerator): string => {
    gen.useSerial();
    return `Serial.println(${gen.value(block, 'VALUE', Order.NONE, '""')});\n`;
  };

  // --- Pins --------------------------------------------------------------------

  f['lab_pin_write'] = (block: Block, gen: ArduinoGenerator): string => {
    const pin = gen.usePin(String(block.getFieldValue('PIN')), 'OUTPUT');
    return `digitalWrite(${pin}, ${block.getFieldValue('LEVEL') === 'LOW' ? 'LOW' : 'HIGH'});\n`;
  };

  f['lab_pin_read'] = (block: Block, gen: ArduinoGenerator): Value => {
    const pin = gen.usePin(String(block.getFieldValue('PIN')), 'INPUT');
    return [`digitalRead(${pin})`, Order.UNARY_POSTFIX];
  };

  f['lab_analog_read'] = (block: Block, gen: ArduinoGenerator): Value => {
    const pin = gen.usePin(String(block.getFieldValue('PIN')), null);
    return [`analogRead(${pin})`, Order.UNARY_POSTFIX];
  };

  f['lab_analog_write'] = (block: Block, gen: ArduinoGenerator): string => {
    const pin = gen.usePin(String(block.getFieldValue('PIN')), 'OUTPUT');
    return `analogWrite(${pin}, ${gen.value(block, 'VALUE', Order.NONE, '0')});\n`;
  };

  // --- Math --------------------------------------------------------------------

  f['lab_map'] = (block: Block, gen: ArduinoGenerator): Value => {
    const args = ['VALUE', 'FROM_LOW', 'FROM_HIGH', 'TO_LOW', 'TO_HIGH'].map((name) => gen.value(block, name, Order.NONE, '0'));
    return [`map(${args.join(', ')})`, Order.UNARY_POSTFIX];
  };
}
