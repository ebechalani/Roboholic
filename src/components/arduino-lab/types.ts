/**
 * Contracts between the pieces of the Arduino Lab screen: the shell (state,
 * top bar, palette, inspector), the circuit canvas, and the code-side panels.
 * Each piece is built against these props and nothing else of the others.
 * See docs/ARDUINO_LAB.md §10.
 */
import type { ConsoleMessage, Diagnostic } from '@/lib/arduino-lab/engine/types';
import type {
  BuiltCircuit,
  Circuit,
  CircuitIssue,
  PartValues,
} from '@/lib/arduino-lab/circuit/types';

/** What is selected on the canvas. */
export type Selection = { kind: 'part'; id: string } | { kind: 'wire'; id: string };

// ---------------------------------------------------------------------------
// Circuit canvas
// ---------------------------------------------------------------------------

export interface CircuitCanvasProps {
  circuit: Circuit;
  /** Wiring problems of `circuit` (from checkCircuit); the canvas badges the parts that have some. */
  issues: readonly CircuitIssue[];
  /** Control positions per part id. */
  values: Readonly<Record<string, PartValues>>;
  selection: Selection | null;
  /**
   * The simulation is running. The circuit is locked (no moving, wiring or
   * deleting) and the parts become operable: buttons can be pressed, range
   * sliders are shown.
   */
  running: boolean;
  /** Board and part runtimes of the current run; null when not running. */
  built: BuiltCircuit | null;
  /**
   * Called once per animation frame while `running`, BEFORE the canvas redraws
   * the parts from their runtime state (the shell advances the simulation here).
   */
  onFrame?(): void;
  onSelect(selection: Selection | null): void;
  /** A part was dropped at a new place (called once, when the drag ends). */
  onMovePart(partId: string, x: number, y: number): void;
  /** Wire a terminal to a header hole. The shell replaces any wire already on that terminal. */
  onConnect(partId: string, terminal: string, pin: string): void;
  /** Delete the selected part (with its wires) or the selected wire. */
  onDeleteSelection(): void;
  /** A control moved (slider, press, toggle). Allowed at any time; applied to the run when there is one. */
  onControl(partId: string, key: string, value: number | boolean): void;
  /** The reset button on the UNO was pressed while running. */
  onResetBoard(): void;
  /**
   * Bumped by the shell to ask for "zoom to fit" (after loading a project or
   * an example). The canvas also fits once when it first has a size.
   */
  fitNonce?: number;
  /**
   * Screen pixels along the right edge that something else covers (the
   * inspector card): fitting keeps the circuit out from under it.
   */
  fitInsetRight?: number;
}

// ---------------------------------------------------------------------------
// Code editor
// ---------------------------------------------------------------------------

export interface CodeEditorProps {
  /** The sketch. The editor is controlled: it shows `value` and reports edits through `onChange`. */
  value: string;
  onChange(value: string): void;
  /** Show the code but do not allow edits (Blocks mode, or while uploading). */
  readOnly?: boolean;
  /** Errors and warnings to underline and mark in the gutter. */
  diagnostics: readonly Diagnostic[];
  /** Move the cursor to a line and scroll it into view. A new `nonce` repeats the jump. */
  reveal?: { line: number; column?: number; nonce: number } | null;
  className?: string;
}

// ---------------------------------------------------------------------------
// Serial monitor and console
// ---------------------------------------------------------------------------

export interface SerialMonitorProps {
  /** Everything received so far (the shell keeps it bounded). */
  text: string;
  /** Baud rate to show: what the sketch asked for, or what the real port is open at. */
  baud: number | null;
  /** Whether typing can be sent right now (a sketch is running, or a board is connected). */
  canSend: boolean;
  /** Send a line. `text` already has the line ending the student chose appended. */
  onSend(text: string): void;
  onClear(): void;
  /** Where the text comes from, shown as a small label. */
  source: 'simulator' | 'board';
  className?: string;
}

export interface ConsolePanelProps {
  messages: readonly ConsoleMessage[];
  /** A message with a line number was clicked. */
  onJump(line: number): void;
  onClear(): void;
  className?: string;
}

/** The list of wiring problems, shown next to the console. */
export interface IssuesPanelProps {
  issues: readonly CircuitIssue[];
  /** Label of each part, to group the list. */
  partLabels: Readonly<Record<string, string>>;
  /** An issue was clicked: select its part on the canvas. */
  onSelectPart(partId: string): void;
  className?: string;
}
