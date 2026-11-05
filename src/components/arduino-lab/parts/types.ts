import type { ReactElement } from 'react';
import type { Part, PartDef, PartProps, PartValues } from '@/lib/arduino-lab/circuit/types';

/**
 * What a part's drawing receives. The view draws ONLY the body, as SVG
 * children in part-local pixels inside 0..def.size.w by 0..def.size.h; the
 * canvas wraps it in a positioned <g> and adds the terminals, their labels,
 * the name, the selection outline and the range sliders
 * (docs/ARDUINO_LAB.md §6).
 */
export interface PartViewProps<S = unknown> {
  part: Part;
  def: PartDef;
  /** `part.props` merged over the defaults. */
  props: PartProps;
  /** Live state while running and working, otherwise the module's idle state. */
  state: S;
  /** Current control positions. */
  values: PartValues;
  /** The simulation is running: pointer events on the body belong to the view (press, flip). */
  running: boolean;
  /** False when the part is mis-wired: draw it switched off. */
  working: boolean;
  /** Report a control change (momentary and toggle controls are operated on the body itself). */
  onControl(key: string, value: number | boolean): void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each view narrows the state it draws
export type PartView<S = any> = (props: PartViewProps<S>) => ReactElement | null;
