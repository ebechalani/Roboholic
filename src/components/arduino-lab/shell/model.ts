/**
 * Small pure helpers over the circuit model that the store and the project
 * reader share: what a setting or a control may hold, how new ids and labels
 * are chosen, and how text typed by a student is tidied up.
 */
import { effectiveProps } from '@/lib/arduino-lab/circuit/build';
import { partModule } from '@/lib/arduino-lab/circuit/catalog';
import { defaultHoleForNet, headerPin } from '@/lib/arduino-lab/circuit/uno';
import type {
  ControlDef,
  Part,
  PropDef,
  PropValue,
  TerminalDef,
  TerminalNeed,
} from '@/lib/arduino-lab/circuit/types';

/** Longest name a part can be given. */
export const MAX_LABEL_LENGTH = 32;
/** Longest name a project can be given. */
export const MAX_NAME_LENGTH = 60;
/** A part's corner stays within this many pixels of the board's corner, in every direction. */
export const COORD_LIMIT = 4000;

/** The terminals a placed part has with its current settings; none for a type this version does not know. */
export function terminalsOf(part: Part): TerminalDef[] {
  const def = partModule(part.type)?.def;
  if (!def) return [];
  return def.terminals(effectiveProps(def, part));
}

/** The hole the lab wires a supply terminal to by itself, or null for a terminal that is not a supply pin. */
export function supplyHole(need: TerminalNeed): string | null {
  if (need === 'power') return defaultHoleForNet('5V');
  if (need === 'ground') return defaultHoleForNet('GND');
  return null;
}

/** True when a wire can end on the header hole with this id. */
export function isWirableHole(pin: unknown): pin is string {
  return typeof pin === 'string' && (headerPin(pin)?.net ?? null) !== null;
}

/** Keep a number inside a range. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Snap a number to the steps of a range that starts at `min`, without the 0.30000000000000004 kind of noise. */
function snap(value: number, min: number, max: number, step: number): number {
  const stepped = min + Math.round((value - min) / step) * step;
  return clamp(Number(stepped.toFixed(6)), min, max);
}

/**
 * What a setting holds when it is given `value`: the value itself when the
 * setting allows it (numbers are brought into range and onto the step), or
 * undefined when it does not.
 */
export function coerceProp(def: PropDef, value: unknown): PropValue | undefined {
  switch (def.kind) {
    case 'select':
      return typeof value === 'string' && def.options.some((o) => o.value === value) ? value : undefined;
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
      const step = def.step !== undefined && def.step > 0 ? def.step : 1;
      return snap(value, def.min, def.max, step);
    }
    case 'toggle':
      return typeof value === 'boolean' ? value : undefined;
  }
}

/**
 * What a control holds when it is given `value`: a number inside the range
 * for a slider, true or false for a press or a switch, or undefined when the
 * value is of the wrong kind.
 */
export function coerceControl(def: ControlDef, value: unknown): number | boolean | undefined {
  if (def.kind === 'range') {
    return typeof value === 'number' && Number.isFinite(value) ? clamp(value, def.min, def.max) : undefined;
  }
  return typeof value === 'boolean' ? value : undefined;
}

/** The first of `prefix1`, `prefix2`, … that is not taken yet. */
export function freeId(prefix: string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) {
    const id = `${prefix}${n}`;
    if (!taken.has(id)) return id;
  }
}

/** The label `<prefix> <n>` with the lowest n that is not taken yet: 'LED 1', 'LED 2', … */
export function freeLabel(prefix: string, taken: ReadonlySet<string>): string {
  return freeId(`${prefix} `, taken);
}

/** `wanted` when no other part carries it, otherwise `wanted 2`, `wanted 3`, … */
export function uniqueLabel(wanted: string, taken: ReadonlySet<string>): string {
  if (!taken.has(wanted)) return wanted;
  for (let n = 2; ; n++) {
    const label = `${wanted} ${n}`;
    if (!taken.has(label)) return label;
  }
}

/** Text as it is stored: one line, no control characters, no space at the ends, at most `max` characters. */
export function cleanText(value: string, max: number): string {
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is being removed
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

/** A wire colour the lab accepts: `#rrggbb`. */
export function isWireColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}
