/**
 * A lab project: the circuit, the sketch, and where every slider was left.
 * This is what autosave stores and what "Download project" writes.
 */
import type { Circuit, PartValues } from './circuit/types';

/** File format version. Bump when a change is not backwards compatible. */
export const PROJECT_VERSION = 1;

export type LabMode = 'code' | 'blocks';

export interface LabProject {
  version: typeof PROJECT_VERSION;
  name: string;
  /** Which editor is in charge. In 'blocks' mode `code` is generated from `blocks`. */
  mode: LabMode;
  /** The Arduino sketch. */
  code: string;
  /** Blockly workspace (its own JSON serialisation); absent until Blocks mode has been used. */
  blocks?: unknown;
  circuit: Circuit;
  /** Control positions per part id. */
  values: Record<string, PartValues>;
  /** ISO timestamp of the last change. */
  updatedAt: string;
}

/** The sketch a new project starts with. */
export const BLANK_SKETCH = `void setup() {
  // runs once when the board starts
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  // runs again and again
  digitalWrite(LED_BUILTIN, HIGH);
  delay(1000);
  digitalWrite(LED_BUILTIN, LOW);
  delay(1000);
}
`;

/** A new project: a bare UNO and the Blink sketch on its built-in LED. */
export function blankProject(name = 'My circuit'): LabProject {
  return {
    version: PROJECT_VERSION,
    name,
    mode: 'code',
    code: BLANK_SKETCH,
    circuit: { board: 'uno', parts: [], wires: [] },
    values: {},
    updatedAt: new Date().toISOString(),
  };
}
