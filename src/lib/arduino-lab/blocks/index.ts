/**
 * Block programming for the Arduino Lab (docs/ARDUINO_LAB.md §10,
 * "BlocksEditor"): blocks about the student's own parts that turn into a
 * real Arduino sketch, which runs in the simulator and uploads to an UNO.
 *
 * Works headless in Node as well as in the browser:
 *
 * ```ts
 * import * as Blockly from 'blockly';
 * import { registerLabBlocks, workspaceToArduino, newWorkspaceState } from '@/lib/arduino-lab/blocks';
 * registerLabBlocks();
 * const ws = new Blockly.Workspace();
 * Blockly.serialization.workspaces.load(newWorkspaceState(), ws);
 * const sketch = workspaceToArduino(ws, circuit);
 * ```
 */
import * as Blockly from 'blockly';
import { checkCircuit } from '../circuit/build';
import type { Circuit } from '../circuit/types';
import { LOOP_HAT_TYPE, PART_BLOCKS, SETUP_HAT_TYPE, registerLabBlocks } from './blocks';
import { ArduinoGenerator } from './generator';
import { installBuiltinGenerators } from './generator-builtin';
import { installLabGenerators } from './generator-lab';
import { partProblem } from './parts';

export {
  BLOCK_COLOURS,
  LAB_BLOCK_TYPES,
  LIGHT_COLOURS,
  LOOP_HAT_TYPE,
  NOTES,
  PART_BLOCKS,
  SETUP_HAT_TYPE,
  registerLabBlocks,
} from './blocks';
export { FieldLabPart, PART_FIELD_TYPE, blocksCircuit, partMenu, setBlocksCircuit, syncPartFields } from './fields';
export { ArduinoGenerator, Order, RESERVED_WORDS } from './generator';
export { NO_PART, PART_KINDS, describeWiring, partCodeNames, partOptions, partProblem, type PartKind } from './parts';
export { LAB_TOOLBOX } from './toolbox';
export { GRID_COLOUR, labTheme } from './theme';
export { inferTypes, type CType, type TypingResult } from './typing';

let generator: ArduinoGenerator | null = null;

/** The shared generator, with the code of every block installed. */
export function labGenerator(): ArduinoGenerator {
  if (!generator) {
    generator = new ArduinoGenerator();
    installBuiltinGenerators(generator);
    installLabGenerators(generator);
  }
  return generator;
}

/** Define the lab blocks (if not done yet) and generate the sketch of a workspace for a circuit. */
export function workspaceToArduino(workspace: Blockly.Workspace, circuit: Circuit): string {
  registerLabBlocks();
  return labGenerator().generate(workspace, circuit);
}

/**
 * What the code panel shows when the blocks could not be turned into a
 * sketch. That is a fault in the lab, not in the student's blocks; the
 * sketch says so and does nothing, so nothing runs by accident.
 */
export function blocksErrorSketch(message: string): string {
  return [
    '// The lab could not turn these blocks into code.',
    `// (${message.replace(/[\r\n]+/g, ' ')})`,
    '// This is a problem in the lab, not in your blocks. Please tell your teacher.',
    '',
    'void setup() {',
    '}',
    '',
    'void loop() {',
    '}',
    '',
  ].join('\n');
}

/** A new workspace: "when the Arduino starts" and "forever", ready to fill. */
export function newWorkspaceState(): Record<string, unknown> {
  return {
    blocks: {
      languageVersion: 0,
      blocks: [
        { type: SETUP_HAT_TYPE, x: 24, y: 24 },
        { type: LOOP_HAT_TYPE, x: 24, y: 168 },
      ],
    },
  };
}

/** True for something that can be a saved workspace (a plain object). */
export function isWorkspaceState(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Load a saved workspace, or a new one when `state` is missing. A saved
 * workspace that cannot be read (a block type this version does not know, a
 * damaged file) leaves a new workspace and returns false.
 */
export function loadWorkspaceState(workspace: Blockly.Workspace, state: unknown): boolean {
  registerLabBlocks();
  if (state === undefined || state === null) {
    Blockly.serialization.workspaces.load(newWorkspaceState(), workspace);
    return true;
  }
  if (isWorkspaceState(state)) {
    try {
      Blockly.serialization.workspaces.load(state, workspace);
      return true;
    } catch {
      // Fall through to a fresh workspace.
    }
  }
  workspace.clear();
  Blockly.serialization.workspaces.load(newWorkspaceState(), workspace);
  return false;
}

/** Block types that run from the top level of the workspace. */
const ROOT_TYPES: ReadonlySet<string> = new Set([SETUP_HAT_TYPE, LOOP_HAT_TYPE, 'procedures_defnoreturn', 'procedures_defreturn']);

/** The warning on a block that is not inside a hat or a function. */
export const LOOSE_BLOCK_WARNING =
  'This block is not inside "when the Arduino starts" or "forever", so it does not run. Snap it inside one of them.';

/**
 * What to tell the student about each block, by block id: the part blocks
 * whose part is gone or not wired (they generate a comment instead of code)
 * or only works on/off, and loose blocks that do not run.
 */
export function blockProblems(workspace: Blockly.Workspace, circuit: Circuit): Map<string, string> {
  const issues = checkCircuit(circuit);
  const out = new Map<string, string>();
  for (const block of workspace.getAllBlocks(false)) {
    if (block.isShadow()) continue;
    const messages: string[] = [];
    const needs = PART_BLOCKS[block.type];
    if (needs) {
      const problem = partProblem(circuit, String(block.getFieldValue('PART') ?? ''), needs, issues);
      if (problem) messages.push(problem.message);
    }
    if (!block.getParent() && !ROOT_TYPES.has(block.type)) messages.push(LOOSE_BLOCK_WARNING);
    if (messages.length > 0) out.set(block.id, messages.join('\n\n'));
  }
  return out;
}
