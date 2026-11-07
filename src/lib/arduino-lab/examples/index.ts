/**
 * Example projects for the lab (docs/ARDUINO_LAB.md §11): a circuit, a
 * sketch, and what it shows. "First steps" come first, on small circuits
 * of their own; then the 21 ZERO1 Smart Board lessons on the ZERO1 preset.
 *
 * The sketches are real `.ino` files (`first-steps/`, `zero1/`) embedded by
 * the generated `sketches.ts`; see `generate-sketches.mjs`.
 */
import { FIRST_STEPS_EXAMPLES, FIRST_STEPS_GROUP } from './first-steps';
import { ZERO1_EXAMPLES, ZERO1_GROUPS } from './zero1';
import type { LabExample } from './types';

export type { LabExample } from './types';
export { FIRST_STEPS_EXAMPLES, FIRST_STEPS_GROUP, FIRST_STEPS_PARTS } from './first-steps';
export { ZERO1_EXAMPLES, ZERO1_GROUPS } from './zero1';

/** Menu groups in the order they are shown. */
export const EXAMPLE_GROUPS: readonly string[] = [FIRST_STEPS_GROUP, ...ZERO1_GROUPS];

/** Every example, in menu order. */
export const EXAMPLES: LabExample[] = [...FIRST_STEPS_EXAMPLES, ...ZERO1_EXAMPLES];

/** The example with this id, or undefined when there is none. */
export function findExample(id: string): LabExample | undefined {
  return EXAMPLES.find((example) => example.id === id);
}
