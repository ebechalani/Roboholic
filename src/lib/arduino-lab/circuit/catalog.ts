/**
 * The part catalogue: every part type the lab knows, in palette order.
 * Part families live in `circuit/parts/*`; this file only gathers them.
 */
import type { PartDef, PartModule, PartProps, PartValues } from './types';
import { LIGHT_PARTS } from './parts/lights';
import { INPUT_PARTS } from './parts/inputs';
import { MODULE_PARTS } from './parts/modules';

/** Every part type, in the order the palette lists them. */
export const PART_MODULES: readonly PartModule[] = [...LIGHT_PARTS, ...INPUT_PARTS, ...MODULE_PARTS];

const BY_TYPE = new Map(PART_MODULES.map((m) => [m.def.type, m]));

/** The module of a part type, or undefined for a type this version does not know. */
export function partModule(type: string): PartModule | undefined {
  return BY_TYPE.get(type);
}

/** The settings a new part of this type starts with. */
export function defaultProps(def: PartDef): PartProps {
  const out: PartProps = {};
  for (const p of def.props) out[p.key] = p.default;
  return out;
}

/** The control positions a new part of this type starts with. */
export function defaultValues(def: PartDef): PartValues {
  const out: PartValues = {};
  for (const c of def.controls) out[c.key] = c.kind === 'momentary' ? false : c.default;
  return out;
}
