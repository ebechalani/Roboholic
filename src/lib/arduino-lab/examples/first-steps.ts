/**
 * The "First steps" examples: eight small circuits, each with one or two
 * parts and a sketch written for a student who has never seen Arduino code.
 * The sketches are the `.ino` files in `first-steps/`, embedded by
 * `sketches.ts`; the circuits are written here with the circuit builder.
 */
import { circuitBuilder } from '../circuit/presets';
import type { Circuit } from '../circuit/types';
import { FIRST_STEPS_SKETCHES, type FirstStepsSketchId } from './sketches';
import type { LabExample } from './types';

/** Menu group of these examples. */
export const FIRST_STEPS_GROUP = 'First steps';

/** Part ids of the "First steps" circuits, for tests and for the `values` of an example. */
export const FIRST_STEPS_PARTS = {
  LED: 'led',
  BUTTON: 'button',
  POT: 'pot',
  SERVO: 'servo',
  ULTRASONIC: 'ultrasonic',
  DHT: 'dht',
  LCD: 'lcd',
  RED: 'led-red',
  YELLOW: 'led-yellow',
  GREEN: 'led-green',
  RING: 'ring',
} as const;

const P = FIRST_STEPS_PARTS;

/** One LED on pin 8. */
function blinkCircuit(): Circuit {
  return circuitBuilder()
    .add('led', { id: P.LED, label: 'LED', props: { color: 'red' }, wires: { sig: 'D8' } })
    .build();
}

/** A push button on pin 2 and an LED on pin 8. */
function buttonLedCircuit(): Circuit {
  return circuitBuilder()
    .add('button', { id: P.BUTTON, label: 'Button', props: { wiring: 'pulldown', color: 'red' }, wires: { sig: 'D2' } })
    .add('led', { id: P.LED, label: 'LED', props: { color: 'yellow' }, wires: { sig: 'D8' } })
    .build();
}

/** A potentiometer on A0 and an LED on the PWM pin 9. */
function dimmerCircuit(): Circuit {
  return circuitBuilder()
    .add('potentiometer', { id: P.POT, label: 'Knob', wires: { sig: 'A0' } })
    .add('led', { id: P.LED, label: 'LED', props: { color: 'white' }, wires: { sig: 'D9' } })
    .build();
}

/** A servo on pin 9. */
function servoSweepCircuit(): Circuit {
  return circuitBuilder().add('servo', { id: P.SERVO, label: 'Servo', wires: { sig: 'D9' } }).build();
}

/** An ultrasonic sensor with TRIG on pin 3 and ECHO on pin 2. */
function distanceCircuit(): Circuit {
  return circuitBuilder()
    .add('ultrasonic', { id: P.ULTRASONIC, label: 'Ultrasonic', wires: { trig: 'D3', echo: 'D2' } })
    .build();
}

/** A DHT11 on pin 2 and the I2C LCD at 0x27. */
function temperatureLcdCircuit(): Circuit {
  return circuitBuilder()
    .add('dht', { id: P.DHT, label: 'DHT11', props: { model: 'DHT11' }, wires: { data: 'D2' } })
    .add('lcd-i2c', { id: P.LCD, label: 'LCD', props: { address: '0x27' }, wires: { sda: 'A4', scl: 'A5' } })
    .build();
}

/** Red, yellow and green LEDs on pins 4, 3 and 2. */
function trafficLightCircuit(): Circuit {
  return circuitBuilder()
    .add('led', { id: P.RED, label: 'Red', props: { color: 'red' }, wires: { sig: 'D4' } })
    .add('led', { id: P.YELLOW, label: 'Yellow', props: { color: 'yellow' }, wires: { sig: 'D3' } })
    .add('led', { id: P.GREEN, label: 'Green', props: { color: 'green' }, wires: { sig: 'D2' } })
    .build();
}

/** A ring of eight NeoPixels on pin 6. */
function neoPixelRainbowCircuit(): Circuit {
  return circuitBuilder()
    .add('neopixel', { id: P.RING, label: 'Ring', props: { shape: 'ring', count: 8 }, wires: { din: 'D6' } })
    .build();
}

/** One example of the group. */
function example(id: FirstStepsSketchId, title: string, description: string, circuit: Circuit): LabExample {
  return { id, title, group: FIRST_STEPS_GROUP, description, circuit, code: FIRST_STEPS_SKETCHES[id] };
}

/** The eight "First steps" examples, in teaching order. */
export const FIRST_STEPS_EXAMPLES: LabExample[] = [
  example(
    'blink',
    'Blink an LED',
    'The LED on pin 8 goes on and off every half second. Change WAIT to make it blink faster or slower.',
    blinkCircuit(),
  ),
  example(
    'button-led',
    'Button and LED',
    'Hold the button down and the LED lights; let go and it goes off. Try lighting the LED when the button is not pressed instead.',
    buttonLedCircuit(),
  ),
  example(
    'dimmer',
    'Dimmer with a potentiometer',
    'Turn the knob and the LED gets brighter or dimmer; the Serial Monitor shows the numbers. Try turning the knob slowly from one end to the other.',
    dimmerCircuit(),
  ),
  example(
    'servo-sweep',
    'Servo sweep',
    'The servo arm turns from 0 to 180 degrees and back, one degree at a time. Try a shorter delay to make it faster.',
    servoSweepCircuit(),
  ),
  example(
    'distance-serial',
    'Distance to the Serial Monitor',
    'The ultrasonic sensor measures how far away something is and prints it twice a second. Move the distance slider while it runs.',
    distanceCircuit(),
  ),
  example(
    'temperature-lcd',
    'Temperature on the LCD',
    'The screen shows the temperature and the humidity from the DHT11 every 2 seconds. Move the sensor sliders and watch the screen follow.',
    temperatureLcdCircuit(),
  ),
  example(
    'traffic-light',
    'Traffic light',
    'Three LEDs play a traffic light: red, red and yellow, green, yellow. Try changing how long each step lasts.',
    trafficLightCircuit(),
  ),
  example(
    'neopixel-rainbow',
    'NeoPixel rainbow',
    'A rainbow slowly turns around the ring of eight lights. Try a bigger STEP to make it spin faster.',
    neoPixelRainbowCircuit(),
  ),
];
