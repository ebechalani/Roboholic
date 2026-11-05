/**
 * Starting circuits. First version: only the blank board; the ZERO1 Smart
 * Board preset lands with the examples (docs/ARDUINO_LAB.md §11).
 */
import type { Circuit } from './types';

/** A bare Arduino UNO. */
export function blankPreset(): Circuit {
  return { board: 'uno', parts: [], wires: [] };
}

/** The ZERO1 Smart Board as parts and wires. */
export function zero1Preset(): Circuit {
  return blankPreset();
}
