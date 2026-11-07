/**
 * State of the Arduino Lab screen: the project being worked on, what is
 * selected on the canvas, and the undo history of the circuit.
 *
 * Everything a student can do to the project is an action of `labReducer`.
 * The reducer is pure (no React, no clock, no storage) so that every rule of
 * the editor can be tested without a browser. See docs/ARDUINO_LAB.md §10.
 */
import { checkCircuit } from '@/lib/arduino-lab/circuit/build';
import { defaultProps, defaultValues, partModule } from '@/lib/arduino-lab/circuit/catalog';
import type {
  Circuit,
  CircuitIssue,
  Part,
  PartDef,
  PartProps,
  PartValues,
  PropValue,
  TerminalDef,
  Wire,
} from '@/lib/arduino-lab/circuit/types';
import {
  BLANK_SKETCH,
  PROJECT_VERSION,
  blankProject,
  type LabMode,
  type LabProject,
} from '@/lib/arduino-lab/project';
import type { Selection } from './types';
import { findFreeSpot } from './shell/placement';
import {
  COORD_LIMIT,
  MAX_LABEL_LENGTH,
  MAX_NAME_LENGTH,
  clamp,
  cleanText,
  coerceControl,
  coerceProp,
  freeId,
  freeLabel,
  isWirableHole,
  isWireColor,
  supplyHole,
  terminalsOf,
  uniqueLabel,
} from './shell/model';

/** How many circuit edits can be undone. */
export const HISTORY_LIMIT = 100;

/** One step of the undo history: the circuit as it was, with the control positions its parts had. */
export interface HistoryEntry {
  circuit: Circuit;
  values: Record<string, PartValues>;
}

export interface LabState {
  project: LabProject;
  selection: Selection | null;
  /** Circuits to go back to, oldest first. */
  past: HistoryEntry[];
  /** Circuits to go forward to again, the nearest one last. */
  future: HistoryEntry[];
  /** The project holds work that has not been saved to a file. */
  unsaved: boolean;
  /** The sketch was typed by hand, so switching to Blocks would throw work away. */
  codeEdited: boolean;
  /** Goes up whenever the canvas should zoom to fit: a project was loaded or a part was added. */
  fitNonce: number;
}

/** Everything a student can do to the project. */
export type LabAction =
  /** A palette tile was clicked. `variant` is the `PartVariant.name` of the tile, when the type has variants. */
  | { type: 'addPart'; partType: string; variant?: string }
  | { type: 'movePart'; partId: string; x: number; y: number }
  | { type: 'deletePart'; partId: string }
  | { type: 'deleteWire'; wireId: string }
  /** Delete whatever is selected: a part with its wires, or one wire. */
  | { type: 'deleteSelection' }
  /** Wire a terminal to a header hole, replacing the wire that terminal already has. */
  | { type: 'connect'; partId: string; terminal: string; pin: string }
  | { type: 'disconnect'; partId: string; terminal: string }
  | { type: 'setProp'; partId: string; key: string; value: PropValue }
  | { type: 'renamePart'; partId: string; label: string }
  /** Give a wire a colour of its own; null returns it to the colour of its pin. */
  | { type: 'setWireColor'; wireId: string; color: string | null }
  /** A slider, press or switch moved. Not part of the undo history. */
  | { type: 'setControl'; partId: string; key: string; value: number | boolean }
  | { type: 'select'; selection: Selection | null }
  /** The sketch was edited in the code editor. */
  | { type: 'editCode'; code: string }
  /** The blocks changed: the new workspace and the sketch generated from it. */
  | { type: 'setBlocks'; workspace: unknown; code: string }
  | { type: 'renameProject'; name: string }
  | { type: 'setMode'; mode: LabMode }
  /** Replace everything with another project (a file, an example, a new start, the autosave). */
  | { type: 'loadProject'; project: LabProject; unsaved?: boolean }
  /** The project was written to a file. */
  | { type: 'markSaved' }
  | { type: 'undo' }
  | { type: 'redo' };

// ---------------------------------------------------------------------------
// Making projects and states
// ---------------------------------------------------------------------------

/** True when a sketch looks like somebody wrote it: it is neither empty nor the sketch every new project starts with. */
function looksHandWritten(project: LabProject): boolean {
  return project.mode === 'code' && project.code.trim() !== '' && project.code !== BLANK_SKETCH;
}

/** The state the screen starts in for a project. */
export function initialState(project: LabProject = blankProject(), unsaved = false): LabState {
  return {
    project,
    selection: null,
    past: [],
    future: [],
    unsaved,
    codeEdited: looksHandWritten(project),
    fitNonce: 0,
  };
}

/** A project around a ready-made circuit: a preset board or an example. */
export function projectFromCircuit(
  name: string,
  circuit: Circuit,
  code: string = BLANK_SKETCH,
  values: Readonly<Record<string, PartValues>> = {},
): LabProject {
  const known = new Set(circuit.parts.map((p) => p.id));
  const kept: Record<string, PartValues> = {};
  for (const [partId, positions] of Object.entries(values)) {
    if (known.has(partId)) kept[partId] = { ...positions };
  }
  return {
    version: PROJECT_VERSION,
    name: cleanText(name, MAX_NAME_LENGTH) || 'My circuit',
    mode: 'code',
    code,
    circuit: { board: 'uno', parts: circuit.parts.map((p) => ({ ...p, props: { ...p.props } })), wires: circuit.wires.map((w) => ({ ...w })) },
    values: kept,
    updatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Circuit edits
// ---------------------------------------------------------------------------

const findPart = (circuit: Circuit, partId: string): Part | undefined => circuit.parts.find((p) => p.id === partId);
const findWire = (circuit: Circuit, wireId: string): Wire | undefined => circuit.wires.find((w) => w.id === wireId);

/** The selection, or null when what it points at is no longer in the circuit. */
function validSelection(selection: Selection | null, circuit: Circuit): Selection | null {
  if (!selection) return null;
  const exists = selection.kind === 'part' ? findPart(circuit, selection.id) : findWire(circuit, selection.id);
  return exists ? selection : null;
}

/** Without the entry of one part. */
function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!Object.prototype.hasOwnProperty.call(record, key)) return record;
  const out = { ...record };
  delete out[key];
  return out;
}

/**
 * Apply a circuit edit as one undoable step. `values` and `selection` change
 * with it when the edit calls for that (a deleted part takes its control
 * positions with it).
 */
function commit(
  state: LabState,
  circuit: Circuit,
  values: Record<string, PartValues> = state.project.values,
  selection: Selection | null = state.selection,
): LabState {
  if (circuit === state.project.circuit) return state;
  const entry: HistoryEntry = { circuit: state.project.circuit, values: state.project.values };
  return {
    ...state,
    project: { ...state.project, circuit, values },
    selection: validSelection(selection, circuit),
    past: [...state.past, entry].slice(-HISTORY_LIMIT),
    future: [],
    unsaved: true,
  };
}

/**
 * Control positions after stepping through the history: the parts that are
 * on the canvas keep where their sliders are now, and a part that comes back
 * gets the positions it had when it was removed.
 */
function valuesAfterStep(
  circuit: Circuit,
  live: Record<string, PartValues>,
  remembered: Record<string, PartValues>,
): Record<string, PartValues> {
  const out: Record<string, PartValues> = {};
  for (const part of circuit.parts) {
    const positions = live[part.id] ?? remembered[part.id];
    if (positions) out[part.id] = positions;
  }
  return out;
}

/** Wires from each of these terminals of a part to 5V or GND, for the supply terminals among them. */
function supplyWires(partId: string, terminals: readonly TerminalDef[], existing: readonly Wire[]): Wire[] {
  const taken = new Set(existing.map((w) => w.id));
  const wires: Wire[] = [];
  for (const terminal of terminals) {
    const pin = supplyHole(terminal.need);
    if (!pin) continue;
    const id = freeId('wire-', taken);
    taken.add(id);
    wires.push({ id, part: partId, terminal: terminal.id, pin });
  }
  return wires;
}

/** The settings, control positions and name prefix a part made from a palette tile starts with. */
function startingProps(
  def: PartDef,
  variantName: string | undefined,
): { props: PartProps; values: PartValues; labelPrefix: string } {
  const variant = variantName === undefined ? undefined : def.variants?.find((v) => v.name === variantName);
  return {
    props: { ...defaultProps(def), ...(variant?.props ?? {}) },
    values: { ...defaultValues(def), ...(variant?.values ?? {}) },
    labelPrefix: variant?.labelPrefix ?? def.labelPrefix,
  };
}

function addPart(state: LabState, partType: string, variantName: string | undefined): LabState {
  const def = partModule(partType)?.def;
  if (!def) return state;
  const circuit = state.project.circuit;

  const { props, values: starting, labelPrefix } = startingProps(def, variantName);
  const id = freeId(`${def.type}-`, new Set(circuit.parts.map((p) => p.id)));
  const label = freeLabel(labelPrefix, new Set(circuit.parts.map((p) => p.label)));
  const spot = findFreeSpot(circuit, def, label);
  const part: Part = { id, type: def.type, label, x: spot.x, y: spot.y, props };

  const next: Circuit = {
    ...circuit,
    parts: [...circuit.parts, part],
    wires: [...circuit.wires, ...supplyWires(id, def.terminals(props), circuit.wires)],
  };
  const values = { ...state.project.values, [id]: starting };
  const committed = commit(state, next, values, { kind: 'part', id });
  return { ...committed, fitNonce: state.fitNonce + 1 };
}

function movePart(state: LabState, partId: string, x: number, y: number): LabState {
  const circuit = state.project.circuit;
  const part = findPart(circuit, partId);
  if (!part || !Number.isFinite(x) || !Number.isFinite(y)) return state;
  const nx = Math.round(clamp(x, -COORD_LIMIT, COORD_LIMIT));
  const ny = Math.round(clamp(y, -COORD_LIMIT, COORD_LIMIT));
  if (nx === part.x && ny === part.y) return state;
  return commit(state, { ...circuit, parts: circuit.parts.map((p) => (p === part ? { ...p, x: nx, y: ny } : p)) });
}

function deletePart(state: LabState, partId: string): LabState {
  const circuit = state.project.circuit;
  if (!findPart(circuit, partId)) return state;
  const next: Circuit = {
    ...circuit,
    parts: circuit.parts.filter((p) => p.id !== partId),
    wires: circuit.wires.filter((w) => w.part !== partId),
  };
  return commit(state, next, withoutKey(state.project.values, partId));
}

function deleteWire(state: LabState, wireId: string): LabState {
  const circuit = state.project.circuit;
  if (!findWire(circuit, wireId)) return state;
  return commit(state, { ...circuit, wires: circuit.wires.filter((w) => w.id !== wireId) });
}

function connect(state: LabState, partId: string, terminal: string, pin: string): LabState {
  const circuit = state.project.circuit;
  const part = findPart(circuit, partId);
  if (!part || !isWirableHole(pin)) return state;
  if (!terminalsOf(part).some((t) => t.id === terminal)) return state;

  const current = circuit.wires.filter((w) => w.part === partId && w.terminal === terminal);
  if (current.length === 1 && current[0].pin === pin) return state;

  // The new wire takes the place (and the id and colour) of the one it replaces.
  const kept = current[0];
  const wire: Wire = kept
    ? { ...kept, pin }
    : { id: freeId('wire-', new Set(circuit.wires.map((w) => w.id))), part: partId, terminal, pin };
  const others = circuit.wires.filter((w) => !current.includes(w) || w === kept);
  const wires = kept ? others.map((w) => (w === kept ? wire : w)) : [...others, wire];
  return commit(state, { ...circuit, wires });
}

function disconnect(state: LabState, partId: string, terminal: string): LabState {
  const circuit = state.project.circuit;
  const wires = circuit.wires.filter((w) => !(w.part === partId && w.terminal === terminal));
  if (wires.length === circuit.wires.length) return state;
  return commit(state, { ...circuit, wires });
}

function setProp(state: LabState, partId: string, key: string, value: PropValue): LabState {
  const circuit = state.project.circuit;
  const part = findPart(circuit, partId);
  const def = part && partModule(part.type)?.def;
  if (!part || !def) return state;
  const propDef = def.props.find((p) => p.key === key);
  if (!propDef) return state;
  const coerced = coerceProp(propDef, value);
  const before = { ...defaultProps(def), ...part.props };
  if (coerced === undefined || before[key] === coerced) return state;

  const changed: Part = { ...part, props: { ...part.props, [key]: coerced } };
  const oldIds = new Set(terminalsOf(part).map((t) => t.id));
  const terminals = terminalsOf(changed);
  const newIds = new Set(terminals.map((t) => t.id));

  // Wires on terminals the part no longer has go; supply terminals it has gained are wired.
  const kept = circuit.wires.filter((w) => w.part !== partId || newIds.has(w.terminal));
  const gained = terminals.filter((t) => !oldIds.has(t.id) && !kept.some((w) => w.part === partId && w.terminal === t.id));
  const wires = [...kept, ...supplyWires(partId, gained, kept)];
  const sameWires = wires.length === circuit.wires.length && wires.every((w, i) => w === circuit.wires[i]);

  return commit(state, {
    ...circuit,
    parts: circuit.parts.map((p) => (p === part ? changed : p)),
    wires: sameWires ? circuit.wires : wires,
  });
}

function renamePart(state: LabState, partId: string, label: string): LabState {
  const circuit = state.project.circuit;
  const part = findPart(circuit, partId);
  const wanted = cleanText(label, MAX_LABEL_LENGTH);
  if (!part || !wanted) return state;
  const others = new Set(circuit.parts.filter((p) => p !== part).map((p) => p.label));
  const unique = uniqueLabel(wanted, others);
  if (unique === part.label) return state;
  return commit(state, { ...circuit, parts: circuit.parts.map((p) => (p === part ? { ...p, label: unique } : p)) });
}

function setWireColor(state: LabState, wireId: string, color: string | null): LabState {
  const circuit = state.project.circuit;
  const wire = findWire(circuit, wireId);
  if (!wire) return state;
  if (color !== null && !isWireColor(color)) return state;
  if ((wire.color ?? null) === color) return state;
  const recoloured: Wire = { id: wire.id, part: wire.part, terminal: wire.terminal, pin: wire.pin, ...(color ? { color } : {}) };
  return commit(state, { ...circuit, wires: circuit.wires.map((w) => (w === wire ? recoloured : w)) });
}

// ---------------------------------------------------------------------------
// Everything else
// ---------------------------------------------------------------------------

function setControl(state: LabState, partId: string, key: string, value: number | boolean): LabState {
  const part = findPart(state.project.circuit, partId);
  const def = part && partModule(part.type)?.def;
  const control = def?.controls.find((c) => c.key === key);
  if (!part || !def || !control) return state;
  const coerced = coerceControl(control, value);
  if (coerced === undefined) return state;
  const current = state.project.values[partId];
  if (current && current[key] === coerced) return state;
  const values = { ...state.project.values, [partId]: { ...defaultValues(def), ...current, [key]: coerced } };
  return { ...state, project: { ...state.project, values } };
}

function step(state: LabState, direction: 'undo' | 'redo'): LabState {
  const from = direction === 'undo' ? state.past : state.future;
  if (from.length === 0) return state;
  const entry = from[from.length - 1];
  const here: HistoryEntry = { circuit: state.project.circuit, values: state.project.values };
  const values = valuesAfterStep(entry.circuit, state.project.values, entry.values);
  return {
    ...state,
    project: { ...state.project, circuit: entry.circuit, values },
    selection: validSelection(state.selection, entry.circuit),
    past: direction === 'undo' ? state.past.slice(0, -1) : [...state.past, here].slice(-HISTORY_LIMIT),
    future: direction === 'undo' ? [...state.future, here] : state.future.slice(0, -1),
    unsaved: true,
  };
}

/** The reducer of the lab screen. Unknown or impossible actions leave the state untouched (the very same object). */
export function labReducer(state: LabState, action: LabAction): LabState {
  switch (action.type) {
    case 'addPart':
      return addPart(state, action.partType, action.variant);
    case 'movePart':
      return movePart(state, action.partId, action.x, action.y);
    case 'deletePart':
      return deletePart(state, action.partId);
    case 'deleteWire':
      return deleteWire(state, action.wireId);
    case 'deleteSelection':
      if (!state.selection) return state;
      return state.selection.kind === 'part' ? deletePart(state, state.selection.id) : deleteWire(state, state.selection.id);
    case 'connect':
      return connect(state, action.partId, action.terminal, action.pin);
    case 'disconnect':
      return disconnect(state, action.partId, action.terminal);
    case 'setProp':
      return setProp(state, action.partId, action.key, action.value);
    case 'renamePart':
      return renamePart(state, action.partId, action.label);
    case 'setWireColor':
      return setWireColor(state, action.wireId, action.color);
    case 'setControl':
      return setControl(state, action.partId, action.key, action.value);
    case 'select': {
      const selection = validSelection(action.selection, state.project.circuit);
      const same =
        selection === state.selection ||
        (selection !== null && state.selection !== null && selection.kind === state.selection.kind && selection.id === state.selection.id);
      return same ? state : { ...state, selection };
    }
    case 'editCode':
      if (typeof action.code !== 'string' || action.code === state.project.code) return state;
      return { ...state, project: { ...state.project, code: action.code }, unsaved: true, codeEdited: true };
    case 'setBlocks':
      // Blocks only write the sketch while they are in charge: a late report after switching to Code must not undo typing.
      if (state.project.mode !== 'blocks' || typeof action.code !== 'string') return state;
      return {
        ...state,
        project: { ...state.project, blocks: action.workspace, code: action.code },
        unsaved: true,
        codeEdited: false,
      };
    case 'renameProject': {
      const name = cleanText(action.name, MAX_NAME_LENGTH);
      if (!name || name === state.project.name) return state;
      return { ...state, project: { ...state.project, name }, unsaved: true };
    }
    case 'setMode':
      if ((action.mode !== 'code' && action.mode !== 'blocks') || action.mode === state.project.mode) return state;
      // Either way the sketch on screen stays; in Blocks mode the blocks will write over it when they change.
      return { ...state, project: { ...state.project, mode: action.mode }, unsaved: true, codeEdited: false };
    case 'loadProject':
      return { ...initialState(action.project, action.unsaved ?? false), fitNonce: state.fitNonce + 1 };
    case 'markSaved':
      return state.unsaved ? { ...state, unsaved: false } : state;
    case 'undo':
      return step(state, 'undo');
    case 'redo':
      return step(state, 'redo');
    default:
      return state;
  }
}

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

const issuesByCircuit = new WeakMap<Circuit, readonly CircuitIssue[]>();

/** The wiring problems of a circuit, worked out once per circuit object. */
export function issuesOf(circuit: Circuit): readonly CircuitIssue[] {
  let issues = issuesByCircuit.get(circuit);
  if (!issues) {
    try {
      issues = checkCircuit(circuit);
    } catch (err) {
      console.error('arduino lab: the circuit could not be checked', err);
      issues = [{ severity: 'error', message: 'The wiring could not be checked. Remove the part you added last and try again.' }];
    }
    issuesByCircuit.set(circuit, issues);
  }
  return issues;
}

/** The wiring problems of the circuit on screen (memoised: the same circuit gives the same array). */
export const selectIssues = (state: LabState): readonly CircuitIssue[] => issuesOf(state.project.circuit);

/** True when there is a circuit edit to take back. */
export const selectCanUndo = (state: LabState): boolean => state.past.length > 0;
/** True when there is an undone edit to bring back. */
export const selectCanRedo = (state: LabState): boolean => state.future.length > 0;

/** The selected part, or null. */
export function selectSelectedPart(state: LabState): Part | null {
  if (state.selection?.kind !== 'part') return null;
  return findPart(state.project.circuit, state.selection.id) ?? null;
}

/** The selected wire, or null. */
export function selectSelectedWire(state: LabState): Wire | null {
  if (state.selection?.kind !== 'wire') return null;
  return findWire(state.project.circuit, state.selection.id) ?? null;
}

const labelsByCircuit = new WeakMap<Circuit, Readonly<Record<string, string>>>();

/** Label of every part by its id (memoised per circuit). */
export function selectPartLabels(state: LabState): Readonly<Record<string, string>> {
  const circuit = state.project.circuit;
  let labels = labelsByCircuit.get(circuit);
  if (!labels) {
    const out: Record<string, string> = {};
    for (const part of circuit.parts) out[part.id] = part.label;
    labels = out;
    labelsByCircuit.set(circuit, labels);
  }
  return labels;
}

/** How many errors and warnings a list of wiring problems holds. */
export function countIssues(issues: readonly CircuitIssue[]): { errors: number; warnings: number } {
  let errors = 0;
  for (const issue of issues) if (issue.severity === 'error') errors++;
  return { errors, warnings: issues.length - errors };
}
