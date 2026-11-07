/**
 * The 21 lessons of the ZERO1 Smart Board as lab examples: every sketch
 * from `zero1/*.ino` (embedded by `sketches.ts`) on the ZERO1 preset
 * circuit, grouped as the ZERO1 simulator groups them.
 */
import { zero1Preset, type Zero1PresetOptions } from '../circuit/presets';
import { ZERO1_SKETCHES, type Zero1SketchId } from './sketches';
import type { LabExample } from './types';

/** The ZERO1 menu groups, in display order. */
export const ZERO1_GROUPS = ['Outputs', 'Inputs', 'Display', 'Projects'] as const;
export type Zero1Group = (typeof ZERO1_GROUPS)[number];

/** One lesson on the ZERO1 preset (a fresh circuit for every example, so editing one never touches another). */
function lesson(
  id: Zero1SketchId,
  group: Zero1Group,
  title: string,
  description: string,
  preset: Zero1PresetOptions = {},
): LabExample {
  return { id, title, group, description, circuit: zero1Preset(preset), code: ZERO1_SKETCHES[id] };
}

/** The ZERO1 lessons, in lesson order (grouped by `ZERO1_GROUPS`). */
export const ZERO1_EXAMPLES: LabExample[] = [
  // --- Outputs -------------------------------------------------------------
  lesson(
    '01_blink_red',
    'Outputs',
    'Blink the red LED',
    'The first program: the red LED on A1 blinks once a second and the Serial Monitor prints ON and OFF. Try a shorter BLINK_TIME.',
  ),
  lesson(
    '02_traffic_lights',
    'Outputs',
    'Traffic lights',
    'The red and green LEDs take turns every 2 seconds, with the L light on the board; a function with parameters switches both at once. Try making the green blink five times.',
  ),
  lesson(
    '03_buzzer_melody',
    'Outputs',
    'Buzzer melody',
    'Plays Frere Jacques on the buzzer with tone() and a table of notes. Try changing the durations, or writing your own tune.',
  ),
  lesson(
    '04_rgb_rainbow',
    'Outputs',
    'RGB rainbow',
    'The RGB LED on pin 9 is a NeoPixel; it cycles through the rainbow with ColorHSV(). Try a bigger HUE_STEP to spin faster.',
  ),
  lesson(
    '05_seven_segment_counter',
    'Outputs',
    '7-segment counter',
    'Counts 0 to 9 on the display, one digit a second, through the 74HC595 with shiftOut(). Try counting down instead.',
  ),
  lesson(
    '06_servo_sweep',
    'Outputs',
    'Servo sweep',
    'The servo on pin 4 sweeps from 0 to 180 degrees and back with the Servo library. Try sweeping only between 45 and 135.',
  ),
  lesson(
    '07_dc_motor',
    'Outputs',
    'DC motor on and off',
    'The motor on A0 runs 2 seconds and stops 2 seconds using millis(), while the L light keeps blinking. Try replacing millis() by delay() and see the L light stop.',
  ),

  // --- Inputs --------------------------------------------------------------
  lesson(
    '10_button_led',
    'Inputs',
    'Buttons and LEDs',
    'Button 1 lights the red LED and Button 2 the green LED while they are held down. Try lighting the red LED only when both are pressed.',
  ),
  lesson(
    '11_button_toggle',
    'Inputs',
    'Button toggle (debounce)',
    'Each press of Button 1 switches the red LED on or off, with debouncing so one press counts once. Try using Button 2 to reset the press count.',
  ),
  lesson(
    '12_potentiometer_serial',
    'Inputs',
    'Potentiometer to Serial',
    'Reads the potentiometer on A3 and prints the raw value, the voltage and a percentage with map(). Turn the knob and watch the three numbers.',
  ),
  lesson(
    '13_ldr_night_light',
    'Inputs',
    'LDR night light',
    'The red LED turns on when the light sensor on A3 reads below a threshold, like a street light. Move the light slider below 40 % to turn it on.',
    { a3: 'ldr' },
  ),
  lesson(
    '14_dht22_serial',
    'Inputs',
    'DHT22 temperature and humidity',
    'Prints the temperature and the humidity from the DHT22 on pin 5 every 2 seconds, checking the reading with isnan(). Try printing the temperature in Fahrenheit.',
  ),
  lesson(
    '15_ultrasonic_distance',
    'Inputs',
    'Ultrasonic distance',
    'Measures a distance with the HC-SR04 using pulseIn() and the speed of sound. Move the distance slider while it runs.',
  ),
  lesson(
    '16_serial_echo',
    'Inputs',
    'Serial echo and commands',
    'Reads lines typed in the Serial Monitor, repeats them, and switches the red LED with on and off. Try adding a blink command.',
  ),

  // --- Display -------------------------------------------------------------
  lesson(
    '20_lcd_hello',
    'Display',
    'LCD hello',
    'Shows a greeting and a seconds counter on the I2C LCD, refreshed with millis(). Try writing your name on the first row.',
  ),
  lesson(
    '21_lcd_custom_char',
    'Display',
    'LCD custom characters',
    'Draws a beating heart with createChar() and shows the DHT22 temperature with the degree symbol. Try drawing a smiley instead of the heart.',
  ),

  // --- Projects ------------------------------------------------------------
  lesson(
    '30_parking_sensor',
    'Projects',
    'Parking sensor',
    'The distance from the ultrasonic sensor sets the RGB colour and a beep that gets faster as something comes closer. Move the distance slider through the three zones.',
  ),
  lesson(
    '31_greenhouse',
    'Projects',
    'Smart greenhouse',
    'DHT22 readings on the LCD; the motor works as a fan above 28 degrees and the red LED blinks above 35. Move the temperature slider to see each stage.',
  ),
  lesson(
    '32_reaction_game',
    'Projects',
    'Reaction game',
    'Press Button 1 to start a countdown on the display, then press Button 2 as fast as you can when the green LED lights. Your time is printed to the Serial Monitor.',
  ),
  lesson(
    '33_dimmer',
    'Projects',
    'Dimmer',
    'The potentiometer sets the servo angle, the RGB brightness and a 0 to 9 level on the display, all at once. Turn the knob slowly from end to end.',
  ),
  lesson(
    '34_i2c_scanner',
    'Projects',
    'I2C scanner',
    'Scans the I2C bus with Wire and prints every address that answers: the LCD at 0x27. Try setting the LCD to 0x3F and scanning again.',
  ),
];
