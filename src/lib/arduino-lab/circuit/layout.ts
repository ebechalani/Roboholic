/**
 * Shared geometry of a part: every part is drawn as a small module whose
 * terminals hang in one row under its body, so wires always leave downwards
 * and the canvas can draw pins and labels the same way for every part.
 */
import type { TerminalDef } from './types';

/** Distance between neighbouring terminals (same as the UNO header pitch). */
export const TERMINAL_PITCH = 18;
/** Length of the metal pin that sticks out under the body; wires attach to its tip. */
export const TERMINAL_STUB = 10;
/** Height of the strip at the bottom of the body that the canvas uses for terminal labels. */
export const TERMINAL_LABEL_BAND = 16;

/** A terminal before it has been given a position. */
export type TerminalSpec = Omit<TerminalDef, 'x' | 'y'>;

/** Lay terminals out in one centred row under a body of the given size. */
export function rowTerminals(size: { w: number; h: number }, specs: readonly TerminalSpec[]): TerminalDef[] {
  const span = (specs.length - 1) * TERMINAL_PITCH;
  const x0 = (size.w - span) / 2;
  return specs.map((spec, i) => ({ ...spec, x: x0 + i * TERMINAL_PITCH, y: size.h + TERMINAL_STUB }));
}

/** The 5V supply pin of a module. */
export const VCC: TerminalSpec = { id: 'vcc', label: '+', need: 'power' };
/** The ground pin of a module. */
export const GND: TerminalSpec = { id: 'gnd', label: '−', need: 'ground' };
