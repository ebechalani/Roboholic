/**
 * Example projects for the lab: a circuit, a sketch, and what it shows.
 * First version: the list is empty until the examples land
 * (docs/ARDUINO_LAB.md §11).
 */
import type { Circuit, PartValues } from '../circuit/types';

export interface LabExample {
  /** Stable id, usable in a link. */
  id: string;
  title: string;
  /** Menu group: 'First steps', 'Outputs', 'Inputs', 'Display', 'Projects'. */
  group: string;
  /** One or two sentences: what it does and what to try. */
  description: string;
  circuit: Circuit;
  /** The Arduino sketch. */
  code: string;
  /** Control positions to start with, per part id. */
  values?: Record<string, PartValues>;
}

/** Every example, in menu order. */
export const EXAMPLES: LabExample[] = [];
