/**
 * The part drop-down of the lab's blocks: "turn [LED 1] on" offers the parts
 * of the right kind in the student's circuit, by label, and stores the
 * part's id.
 *
 * The circuit the drop-downs read is set with `setBlocksCircuit` (the editor
 * does it whenever the circuit changes; there is one block editor on the
 * page). A drop-down keeps a part that has left the circuit as its value, so
 * the block can say what is wrong instead of silently switching to another
 * part; `syncPartFields` fills in drop-downs that had no part to offer yet
 * and redraws the labels.
 */
import * as Blockly from 'blockly';
import { NO_PART, PART_KINDS, isPartKind, partOptions, type PartKind } from './parts';
import type { Circuit } from '../circuit/types';

/** Name of the field type in block JSON: `{ "type": "field_lab_part", "name": "PART", "kind": "led" }`. */
export const PART_FIELD_TYPE = 'field_lab_part';

const EMPTY_CIRCUIT: Circuit = { board: 'uno', parts: [], wires: [] };
let currentCircuit: Circuit = EMPTY_CIRCUIT;

/** Tell the part drop-downs which circuit to offer parts from. */
export function setBlocksCircuit(circuit: Circuit): void {
  currentCircuit = circuit;
}

/** The circuit the part drop-downs offer parts from. */
export function blocksCircuit(): Circuit {
  return currentCircuit;
}

/** The menu of a part drop-down: the circuit's parts of the kind, plus the current value when it is not one of them. */
export function partMenu(kind: PartKind, value: string | null): Blockly.MenuOption[] {
  const info = PART_KINDS[kind];
  const options: Blockly.MenuOption[] = partOptions(currentCircuit, kind).map((p) => [p.label, p.id]);
  if (value && !options.some((o) => o !== 'separator' && o[1] === value)) {
    options.push([value === NO_PART ? `no ${info.name} yet` : `${info.name} (removed)`, value]);
  }
  if (options.length === 0) options.push([`no ${info.name} yet`, NO_PART]);
  return options;
}

/** JSON settings of a part drop-down. */
export interface FieldLabPartFromJsonConfig extends Blockly.FieldDropdownFromJsonConfig {
  kind?: string;
}

/** A drop-down of the circuit's parts of one kind. Its value is a part id (or `NO_PART`). */
export class FieldLabPart extends Blockly.FieldDropdown {
  /** The kind of part offered. */
  readonly kind: PartKind;

  constructor(kind: PartKind, validator?: Blockly.FieldDropdownValidator, config?: Blockly.FieldDropdownConfig) {
    super(
      function (this: Blockly.FieldDropdown) {
        return partMenu(kind, this.getValue());
      },
      validator,
      config,
    );
    this.kind = kind;
  }

  /** Build the field from block JSON. */
  static override fromJson(options: FieldLabPartFromJsonConfig): FieldLabPart {
    return new FieldLabPart(isPartKind(options.kind) ? options.kind : 'led', undefined, options);
  }

  /** Any part id is accepted, also one that is not (or no longer) in the circuit. */
  protected override doClassValidation_(newValue?: string): string | null {
    return typeof newValue === 'string' && newValue.length > 0 ? newValue : null;
  }

  /** Make sure the menu knows the new value, so its label is drawn. */
  protected override doValueUpdate_(newValue: string): void {
    super.doValueUpdate_(newValue);
    if (!this.getOptions(true).some((o) => o !== 'separator' && o[1] === newValue)) {
      this.getOptions(false);
      super.doValueUpdate_(newValue);
    }
  }

  /** Read the circuit again (labels may have changed) and redraw. */
  refresh(): void {
    this.getOptions(false);
    const value = this.getValue();
    if (value !== null) super.doValueUpdate_(value);
    this.forceRerender();
  }
}

/** Register the part drop-down with Blockly (once). */
export function registerPartField(): void {
  if (!Blockly.registry.hasItem(Blockly.registry.Type.FIELD, PART_FIELD_TYPE)) {
    Blockly.fieldRegistry.register(PART_FIELD_TYPE, FieldLabPart);
  }
}

/**
 * Bring every part drop-down of a workspace up to date with a circuit: a
 * drop-down that had no part to offer takes the first part of its kind,
 * every other keeps its choice (also a part that is gone: the block shows a
 * warning), and every label is redrawn. Returns true when a choice changed.
 */
export function syncPartFields(workspace: Blockly.Workspace, circuit: Circuit): boolean {
  setBlocksCircuit(circuit);
  let changed = false;
  for (const block of workspace.getAllBlocks(false)) {
    for (const input of block.inputList) {
      for (const field of input.fieldRow) {
        if (!(field instanceof FieldLabPart)) continue;
        const first = partOptions(circuit, field.kind)[0];
        if (field.getValue() === NO_PART && first) {
          field.setValue(first.id);
          changed = true;
        }
        field.refresh();
      }
    }
  }
  return changed;
}
