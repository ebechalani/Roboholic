/**
 * Keeping a lab project: autosave in the browser's storage, "Save" to a
 * `.rhlab.json` file, "Open" to read one back.
 *
 * Whatever comes from storage or from a file is treated as untrusted text:
 * `parseProject` rebuilds a project from it piece by piece, keeps only what
 * the lab understands (known part types, wires that really join a terminal
 * to a hole, settings and control positions inside their ranges) and answers
 * null when the text is not a lab project at all. It never throws.
 */
import { effectiveProps } from '@/lib/arduino-lab/circuit/build';
import { defaultProps, partModule } from '@/lib/arduino-lab/circuit/catalog';
import type { Circuit, Part, PartDef, PartProps, PartValues, Wire } from '@/lib/arduino-lab/circuit/types';
import { PROJECT_VERSION, type LabProject } from '@/lib/arduino-lab/project';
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
  uniqueLabel,
} from './shell/model';

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

/** Longest project text the lab reads (characters). Anything bigger is not a lab project. */
export const MAX_PROJECT_CHARS = 1_500_000;
/** Biggest file "Open" reads (bytes). */
export const MAX_PROJECT_BYTES = 2_000_000;
/** Longest sketch a project may hold (characters). */
export const MAX_CODE_CHARS = 200_000;
/** Most parts a project may hold. */
export const MAX_PARTS = 200;
/** Most wires a project may hold. */
export const MAX_WIRES = 1200;
/** Longest saved Blockly workspace (characters of its JSON). */
const MAX_BLOCKS_CHARS = 1_000_000;

/** Name of a project that has none. */
const DEFAULT_NAME = 'My circuit';
/** File name extension of a saved project. */
export const PROJECT_EXTENSION = '.rhlab.json';

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function own(record: Json, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

/** Ids end up as object keys and inside SVG `url(#…)` references: keep them short and plain. */
const SAFE_ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const RESERVED_IDS = new Set(['__proto__', 'constructor', 'prototype']);

function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ID.test(value) && !RESERVED_IDS.has(value);
}

function isCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= COORD_LIMIT;
}

/** The settings of a part: the defaults of its type, with every stored setting that is valid on top. */
function readProps(def: PartDef, raw: unknown): PartProps {
  const props = defaultProps(def);
  if (!isRecord(raw)) return props;
  for (const propDef of def.props) {
    const value = coerceProp(propDef, own(raw, propDef.key));
    if (value !== undefined) props[propDef.key] = value;
  }
  return props;
}

/** The parts of a stored circuit that the lab can use, each with a unique id and label and a place on the canvas. */
function readParts(raw: readonly unknown[]): Part[] {
  const parts: Part[] = [];
  const ids = new Set<string>();
  const labels = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = own(item, 'id');
    const type = own(item, 'type');
    if (!isSafeId(id) || ids.has(id) || typeof type !== 'string') continue;
    const def = partModule(type)?.def;
    if (!def) continue; // a part type this version does not know: dropped, never guessed at

    const rawLabel = own(item, 'label');
    const wanted = typeof rawLabel === 'string' ? cleanText(rawLabel, MAX_LABEL_LENGTH) : '';
    const label = wanted ? uniqueLabel(wanted, labels) : freeLabel(def.labelPrefix, labels);

    const x = own(item, 'x');
    const y = own(item, 'y');
    const spot =
      isCoordinate(x) && isCoordinate(y)
        ? { x: Math.round(x), y: Math.round(y) }
        : findFreeSpot({ board: 'uno', parts, wires: [] }, def, label);

    ids.add(id);
    labels.add(label);
    parts.push({ id, type: def.type, label, x: spot.x, y: spot.y, props: readProps(def, own(item, 'props')) });
  }
  return parts;
}

/** The wires of a stored circuit that really join a terminal of a kept part to a hole, one per terminal. */
function readWires(raw: readonly unknown[], parts: readonly Part[]): Wire[] {
  const terminalsByPart = new Map<string, Set<string>>();
  for (const part of parts) {
    const def = partModule(part.type)?.def;
    if (!def) continue;
    terminalsByPart.set(part.id, new Set(def.terminals(effectiveProps(def, part)).map((t) => t.id)));
  }

  const wires: Wire[] = [];
  const ids = new Set<string>();
  const wired = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const part = own(item, 'part');
    const terminal = own(item, 'terminal');
    const pin = own(item, 'pin');
    if (typeof part !== 'string' || typeof terminal !== 'string') continue;
    if (!terminalsByPart.get(part)?.has(terminal) || !isWirableHole(pin)) continue;
    const end = `${part}\n${terminal}`;
    if (wired.has(end)) continue; // a terminal takes one wire: the first one counts

    const rawId = own(item, 'id');
    const id = isSafeId(rawId) && !ids.has(rawId) ? rawId : freeId('wire-', ids);
    const color = own(item, 'color');
    ids.add(id);
    wired.add(end);
    wires.push({ id, part, terminal, pin, ...(isWireColor(color) ? { color } : {}) });
  }
  return wires;
}

/** The stored control positions of the kept parts. A push button is never stored as held down. */
function readValues(raw: unknown, parts: readonly Part[]): Record<string, PartValues> {
  const values: Record<string, PartValues> = {};
  if (!isRecord(raw)) return values;
  for (const part of parts) {
    const stored = own(raw, part.id);
    const def = partModule(part.type)?.def;
    if (!def || !isRecord(stored)) continue;
    const positions: PartValues = {};
    for (const control of def.controls) {
      if (control.kind === 'momentary') continue;
      const value = coerceControl(control, own(stored, control.key));
      if (value !== undefined) positions[control.key] = value;
    }
    if (Object.keys(positions).length > 0) values[part.id] = positions;
  }
  return values;
}

/** A saved Blockly workspace, when it is a reasonably sized object; otherwise nothing. */
function readBlocks(raw: unknown): unknown {
  if (!isRecord(raw)) return undefined;
  try {
    return JSON.stringify(raw).length <= MAX_BLOCKS_CHARS ? raw : undefined;
  } catch {
    return undefined;
  }
}

function readProject(input: unknown): LabProject | null {
  if (!isRecord(input)) return null;
  if (own(input, 'version') !== PROJECT_VERSION) return null;

  const code = own(input, 'code');
  if (typeof code !== 'string' || code.length > MAX_CODE_CHARS) return null;

  const rawCircuit = own(input, 'circuit');
  if (!isRecord(rawCircuit) || own(rawCircuit, 'board') !== 'uno') return null;
  const rawParts = own(rawCircuit, 'parts');
  const rawWires = own(rawCircuit, 'wires');
  if (!Array.isArray(rawParts) || !Array.isArray(rawWires)) return null;
  if (rawParts.length > MAX_PARTS || rawWires.length > MAX_WIRES) return null;

  const parts = readParts(rawParts);
  const circuit: Circuit = { board: 'uno', parts, wires: readWires(rawWires, parts) };

  const rawName = own(input, 'name');
  const rawDate = own(input, 'updatedAt');
  const blocks = readBlocks(own(input, 'blocks'));
  const datedOk = typeof rawDate === 'string' && rawDate.length <= 40 && !Number.isNaN(Date.parse(rawDate));

  return {
    version: PROJECT_VERSION,
    name: (typeof rawName === 'string' ? cleanText(rawName, MAX_NAME_LENGTH) : '') || DEFAULT_NAME,
    mode: own(input, 'mode') === 'blocks' ? 'blocks' : 'code',
    code,
    ...(blocks !== undefined ? { blocks } : {}),
    circuit,
    values: readValues(own(input, 'values'), parts),
    updatedAt: datedOk ? rawDate : new Date().toISOString(),
  };
}

/**
 * Turn something read from storage or from a file (already parsed from JSON)
 * into a project the lab can use, or null when it is not one. Parts of an
 * unknown type, wires to parts or holes that do not exist, duplicate ids and
 * out-of-range numbers are dropped or repaired; nothing is taken on trust.
 */
export function parseProject(input: unknown): LabProject | null {
  try {
    return readProject(input);
  } catch {
    return null;
  }
}

/** `parseProject` for the text of a file or a storage entry. Too long, not JSON or not a project: null. */
export function parseProjectText(text: unknown): LabProject | null {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_PROJECT_CHARS) return null;
  let data: unknown;
  try {
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return null;
  }
  return parseProject(data);
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/** The project as the text of a `.rhlab.json` file, stamped with the time of saving. */
export function serializeProject(project: LabProject, pretty = true): string {
  const stamped: LabProject = { ...project, updatedAt: new Date().toISOString() };
  return JSON.stringify(stamped, null, pretty ? 2 : undefined);
}

/** File name for a project: its name without the characters file systems refuse, plus `.rhlab.json`. */
export function projectFileName(name: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are not allowed in file names
  const base = name.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80).trim();
  return `${base || 'circuit'}${PROJECT_EXTENSION}`;
}

/** "Save": hand the project to the browser as a download. Returns the file name, or null when that failed. */
export function downloadProject(project: LabProject): string | null {
  try {
    const fileName = projectFileName(project.name);
    const blob = new Blob([serializeProject(project)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Give the browser a moment to start the download before the address is withdrawn.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return fileName;
  } catch (err) {
    console.error('arduino lab: the project could not be saved to a file', err);
    return null;
  }
}

/** "Open": read a project file the student picked. Null when it is too big, unreadable or not a lab project. */
export async function readProjectFile(file: Pick<File, 'size' | 'text'>): Promise<LabProject | null> {
  try {
    if (file.size > MAX_PROJECT_BYTES) return null;
    return parseProjectText(await file.text());
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Browser storage
// ---------------------------------------------------------------------------

/** The part of `Storage` the lab uses (tests pass a stand-in). */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The browser's localStorage, or null where there is none (private mode, no browser). */
export function browserStore(): KeyValueStore | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Storage key of the autosaved project of one user; `anon` when nobody is signed in (demo mode). */
export function autosaveKey(userId: string | null | undefined): string {
  const id = typeof userId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(userId) ? userId : 'anon';
  return `roboholic.arduino-lab.project.${id}`;
}

/** What autosave gives back: the project, and whether it held work that was never saved to a file. */
export interface Autosave {
  project: LabProject;
  unsaved: boolean;
}

/** The autosaved project under `key`, checked like any other input; null when there is none worth restoring. */
export function loadAutosave(key: string, store: KeyValueStore | null = browserStore()): Autosave | null {
  if (!store) return null;
  try {
    const text = store.getItem(key);
    if (text === null) return null;
    const project = parseProjectText(text);
    if (!project) return null;
    let unsaved = true;
    try {
      const flag = (JSON.parse(text) as Json).unsaved;
      if (typeof flag === 'boolean') unsaved = flag;
    } catch {
      // Already parsed once above; kept so that a surprise here cannot lose the project.
    }
    return { project, unsaved };
  } catch {
    return null;
  }
}

/** Autosave the project under `key`. Returns false when the browser refused (storage full or switched off). */
export function saveAutosave(
  key: string,
  project: LabProject,
  unsaved: boolean,
  store: KeyValueStore | null = browserStore(),
): boolean {
  if (!store) return false;
  try {
    const text = JSON.stringify({ ...project, updatedAt: new Date().toISOString(), unsaved });
    if (text.length > MAX_PROJECT_CHARS) return false;
    store.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Screen preferences
// ---------------------------------------------------------------------------

/** How the student left the screen: pane sizes and the buzzer switch. */
export interface LabPrefs {
  /** Width of the code column in pixels. */
  codeWidth: number;
  /** Height of the Serial Monitor / Console / Wiring panel in pixels. */
  bottomHeight: number;
  /** The code column is hidden. */
  codeHidden: boolean;
  /** The buzzer is silenced. */
  muted: boolean;
}

/** Smallest and largest size of the resizable panes. */
export const PREF_LIMITS = {
  codeWidth: { min: 320, max: 1400 },
  bottomHeight: { min: 120, max: 800 },
} as const;

/** The screen as it is the first time. */
export const DEFAULT_PREFS: LabPrefs = { codeWidth: 520, bottomHeight: 240, codeHidden: false, muted: false };

const PREFS_KEY = 'roboholic.arduino-lab.prefs';

function sizeOr(value: unknown, limits: { min: number; max: number }, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(clamp(value, limits.min, limits.max)) : fallback;
}

/** Preferences from whatever was stored: every field checked, missing or wrong ones replaced by the default. */
export function parsePrefs(input: unknown): LabPrefs {
  if (!isRecord(input)) return { ...DEFAULT_PREFS };
  const codeHidden = own(input, 'codeHidden');
  const muted = own(input, 'muted');
  return {
    codeWidth: sizeOr(own(input, 'codeWidth'), PREF_LIMITS.codeWidth, DEFAULT_PREFS.codeWidth),
    bottomHeight: sizeOr(own(input, 'bottomHeight'), PREF_LIMITS.bottomHeight, DEFAULT_PREFS.bottomHeight),
    codeHidden: typeof codeHidden === 'boolean' ? codeHidden : DEFAULT_PREFS.codeHidden,
    muted: typeof muted === 'boolean' ? muted : DEFAULT_PREFS.muted,
  };
}

/** The stored screen preferences, or the defaults. */
export function loadPrefs(store: KeyValueStore | null = browserStore()): LabPrefs {
  if (!store) return { ...DEFAULT_PREFS };
  try {
    const text = store.getItem(PREFS_KEY);
    if (text === null || text.length > 2000) return { ...DEFAULT_PREFS };
    return parsePrefs(JSON.parse(text));
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

/** Remember the screen preferences. Failing to is not worth telling anyone. */
export function savePrefs(prefs: LabPrefs, store: KeyValueStore | null = browserStore()): void {
  if (!store) return;
  try {
    store.setItem(PREFS_KEY, JSON.stringify(parsePrefs(prefs)));
  } catch {
    // Storage is full or switched off: the panes simply start at their default size next time.
  }
}
