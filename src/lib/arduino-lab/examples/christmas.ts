/**
 * The Christmas example: the project of the 13–15 group at the Christmas
 * camp. The same sketch is printed in the coach plan (/christmas/coach).
 */
import { circuitBuilder } from '../circuit/presets';
import type { Circuit } from '../circuit/types';
import { CHRISTMAS_SKETCHES } from './sketches';
import type { LabExample } from './types';

/** Menu group of this example. */
export const CHRISTMAS_GROUP = 'Christmas';

/** Pins of the five lights, from left to right. */
export const TREE_LIGHT_PINS = ['D8', 'D9', 'D10', 'D11', 'D12'] as const;

const COLOURS = ['red', 'yellow', 'green', 'blue', 'white'] as const;

/** Five LEDs on pins 8 to 12 and a passive buzzer on pin 4. */
function musicalTreeCircuit(): Circuit {
  const builder = circuitBuilder();
  TREE_LIGHT_PINS.forEach((pin, i) => {
    builder.add('led', { id: `light-${i + 1}`, label: `Light ${i + 1}`, props: { color: COLOURS[i] }, wires: { sig: pin } });
  });
  return builder.add('buzzer', { id: 'buzzer', label: 'Buzzer', props: { kind: 'passive' }, wires: { sig: 'D4' } }).build();
}

export const CHRISTMAS_EXAMPLES: LabExample[] = [
  {
    id: 'musical-tree',
    title: 'The musical Christmas tree',
    group: CHRISTMAS_GROUP,
    description: 'Five lights swap places on every note while the buzzer plays Jingle Bells. Change the speed, or invent your own light pattern.',
    circuit: musicalTreeCircuit(),
    code: CHRISTMAS_SKETCHES['musical-tree'],
  },
];
