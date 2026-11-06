/**
 * Small helpers shared by the part modules of the "inputs" family.
 */
import type { BuildContext } from '../../types';

/** A control position as it arrives from the canvas or from a stored project. */
export type ControlValue = number | boolean | undefined;

const ADC_MAX = 1023;

/**
 * Engine pin of a signal terminal. `build` only runs for a part without a
 * wiring error, so every required signal terminal is on a numbered pin; if
 * one somehow is not, throwing makes `buildCircuit` report the part as
 * broken instead of letting it drive a pin it was never wired to.
 */
export function wiredPin(ctx: BuildContext, terminal: string): number {
  const pin = ctx.pin(terminal);
  if (pin === null) {
    throw new Error(`${ctx.part.type} '${ctx.part.id}': terminal '${terminal}' is not wired to a numbered pin`);
  }
  return pin;
}

/** A control position as a number; NaN when it is not one (the engine parts ignore NaN). */
export function numberOf(value: ControlValue): number {
  return typeof value === 'number' ? value : Number.NaN;
}

/** A control position as on / off: `true`, or any number other than 0. */
export function flagOf(value: ControlValue): boolean {
  return Boolean(value);
}

/** A control position as an ADC reading: rounded and kept within 0..1023, or `fallback` when it is not a number. */
export function adcOf(value: ControlValue, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.round(Math.min(ADC_MAX, Math.max(0, value)));
}
