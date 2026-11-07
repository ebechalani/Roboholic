/**
 * The upload dialog's state as plain data (docs/ARDUINO_LAB.md §8): where an
 * upload is, what each step of the list shows, which words to use and what a
 * click should do. Pure, so it is tested without a browser; `UploadDialog.tsx`
 * only draws it.
 */
import type { ConsoleMessage } from '@/lib/arduino-lab/engine/types';
import type { BoardProfile, CompileError, CompileSizes, FlashResult, UploadStatus } from '@/lib/arduino-lab/upload';

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

/** The six steps of an upload, in order. */
export type StepId = 'board' | 'port' | 'compile' | 'write' | 'verify' | 'done';

/** The step list as the student reads it. */
export const UPLOAD_STEPS: readonly { id: StepId; label: string }[] = [
  { id: 'board', label: 'Choose the board' },
  { id: 'port', label: 'Pick the USB port' },
  { id: 'compile', label: 'Compile' },
  { id: 'write', label: 'Write' },
  { id: 'verify', label: 'Verify' },
  { id: 'done', label: 'Done' },
];

/** What a step looks like in the list. */
export type StepState = 'todo' | 'active' | 'done' | 'failed';

export interface StepView {
  id: StepId;
  label: string;
  state: StepState;
  /** How far the active step is, 0..1; null when it is busy but cannot say how far (a bar that pulses). */
  progress: number | null;
  /** A short line under the active or failed step. */
  detail: string;
}

// ---------------------------------------------------------------------------
// Phases
// ---------------------------------------------------------------------------

/** Where the dialog is. */
export type UploadPhase =
  /** Waiting for the student to press the big button. */
  | { kind: 'idle' }
  /** The browser's port list is open. */
  | { kind: 'port' }
  /** `uploadSketch` is running; `status` is what it last reported. */
  | { kind: 'working'; status: UploadStatus }
  /** The compiler found mistakes; nothing was sent. */
  | { kind: 'errors'; errors: readonly CompileError[] }
  /** Something broke at `step`. */
  | { kind: 'failed'; step: StepId; message: string; hint: string }
  /** The sketch is on the board. */
  | { kind: 'done'; sizes: CompileSizes; warnings: readonly string[]; flash: FlashResult };

export const IDLE_PHASE: UploadPhase = { kind: 'idle' };

/** The step the dialog is at, with what to show for it. */
function focusOf(phase: UploadPhase): { id: StepId; state: StepState; progress: number | null; detail: string } {
  switch (phase.kind) {
    case 'idle':
      return { id: 'board', state: 'active', progress: null, detail: '' };
    case 'port':
      return { id: 'port', state: 'active', progress: null, detail: 'Pick your board in the list the browser shows.' };
    case 'working': {
      const { stage, done, total } = phase.status;
      if (stage === 'compile') {
        return done >= total
          ? { id: 'write', state: 'active', progress: null, detail: 'Opening the USB port.' }
          : { id: 'compile', state: 'active', progress: null, detail: 'Turning your sketch into a program for the board.' };
      }
      if (stage === 'connect') return { id: 'write', state: 'active', progress: null, detail: 'Looking for the board.' };
      if (stage === 'write') return { id: 'write', state: 'active', progress: ratio(done, total), detail: bytesOf(done, total) };
      if (stage === 'verify') return { id: 'verify', state: 'active', progress: ratio(done, total), detail: `Reading it back to check it: ${bytesOf(done, total)}` };
      return { id: 'done', state: 'active', progress: 1, detail: 'Starting the sketch.' };
    }
    case 'errors':
      return {
        id: 'compile',
        state: 'failed',
        progress: null,
        detail: `${countWords(phase.errors.length, 'problem')} in the sketch. Nothing was sent to the board.`,
      };
    case 'failed':
      return { id: phase.step, state: 'failed', progress: null, detail: phase.message };
    case 'done':
      return { id: 'done', state: 'done', progress: 1, detail: 'Your sketch is on the board and running.' };
  }
}

/** The step list for a phase: everything before the current step is done, everything after is still to do. */
export function stepViews(phase: UploadPhase): StepView[] {
  const focus = focusOf(phase);
  const at = UPLOAD_STEPS.findIndex((step) => step.id === focus.id);
  return UPLOAD_STEPS.map((step, index) => ({
    id: step.id,
    label: step.label,
    state: index < at ? 'done' : index === at ? focus.state : 'todo',
    progress: index === at ? focus.progress : null,
    detail: index === at ? focus.detail : '',
  }));
}

/** True once the board is being written: the upload must run to its end. */
export function isWriting(phase: UploadPhase): boolean {
  return phase.kind === 'working' && phase.status.stage !== 'compile';
}

/** What the Cancel control does: stop the compile, explain that writing has to finish, or nothing (not busy). */
export function cancelChoice(phase: UploadPhase): 'abort' | 'must-finish' | 'none' {
  if (phase.kind !== 'working') return 'none';
  return isWriting(phase) ? 'must-finish' : 'abort';
}

/** Whether Escape, the backdrop and the Close button may close the dialog now. */
export function canClose(phase: UploadPhase): boolean {
  return !isWriting(phase);
}

/** Whether the board menu may be changed now. */
export function canChooseBoard(phase: UploadPhase): boolean {
  return phase.kind === 'idle' || phase.kind === 'errors' || phase.kind === 'failed';
}

/**
 * Which step to blame when `uploadSketch` throws: the last stage it
 * reported, or the port when it never got that far.
 */
export function failedStep(last: UploadStatus | null, hadPort: boolean): StepId {
  if (!hadPort) return 'port';
  if (last === null) return 'compile';
  switch (last.stage) {
    case 'compile':
      return last.done >= last.total ? 'write' : 'compile';
    case 'connect':
    case 'write':
      return 'write';
    case 'verify':
      return 'verify';
    default:
      return 'done';
  }
}

// ---------------------------------------------------------------------------
// Before anything: can this browser and this site upload at all
// ---------------------------------------------------------------------------

/** Why the dialog cannot offer an upload, or 'ok'. The browser is checked first: nothing else matters without Web Serial. */
export type UploadAvailability = 'ok' | 'no-serial' | 'no-compiler';

export function uploadAvailability(serialSupported: boolean, compilerReady: boolean): UploadAvailability {
  if (!serialSupported) return 'no-serial';
  if (!compilerReady) return 'no-compiler';
  return 'ok';
}

// ---------------------------------------------------------------------------
// Which port to offer
// ---------------------------------------------------------------------------

/** A port the student can use without the browser's list. */
export interface PortOffer<T> {
  port: T;
  /** 'same': used earlier in this dialog. 'remembered': the one board the browser remembers from before. */
  why: 'same' | 'remembered';
}

/**
 * The port to offer with one click: the port this dialog already used, else
 * the board the browser remembers when it remembers exactly one. With none,
 * or with several remembered boards, the student picks from the list.
 */
export function portToOffer<T>(remembered: readonly T[], lastUsed: T | null): PortOffer<T> | null {
  if (lastUsed !== null) return { port: lastUsed, why: 'same' };
  if (remembered.length === 1) return { port: remembered[0], why: 'remembered' };
  return null;
}

/** Words on the big button for an offered port. */
export function offerLabel(why: PortOffer<unknown>['why']): string {
  return why === 'same' ? 'Upload to the same board again' : 'Use the Arduino you used last time';
}

// ---------------------------------------------------------------------------
// The real board's Serial Monitor
// ---------------------------------------------------------------------------

/** Speed the board's Serial Monitor opens at when the sketch never calls `Serial.begin` (the Arduino IDE's default). */
export const DEFAULT_MONITOR_BAUD = 9600;

/** The speed to listen to the board at: what the sketch passes to `Serial.begin`, else 9600. */
export function boardMonitorBaud(detected: number | null): number {
  return detected !== null && Number.isFinite(detected) && detected > 0 ? detected : DEFAULT_MONITOR_BAUD;
}

/** Where the board's Serial Monitor is: being opened, listening, or cut off (the cable came out). */
export type BoardMonitorState = 'opening' | 'open' | 'lost';

/** The line above the Serial Monitor while it shows the real board. */
export function boardMonitorNote(state: BoardMonitorState, portName: string): string {
  switch (state) {
    case 'opening':
      return `Connecting to your board (${portName}). The sketch restarts when the monitor opens.`;
    case 'open':
      return `Showing what your board prints (${portName}).`;
    case 'lost':
      return 'The board is no longer connected. Check the USB cable, then upload again to listen to it.';
  }
}

// ---------------------------------------------------------------------------
// Sizes
// ---------------------------------------------------------------------------

/** A whole number with a space every three digits: 32256 → "32 256". */
export function groupDigits(value: number): string {
  const whole = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  return String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** "uses 2 156 of 32 256 bytes". */
export function sizeText(used: number, max: number): string {
  return `uses ${groupDigits(used)} of ${groupDigits(max)} bytes`;
}

/** How full a memory is, as a whole percentage 0..100 (over 100 is clamped). */
export function sizePercent(used: number, max: number): number {
  if (!(max > 0) || !(used > 0)) return 0;
  return Math.min(100, Math.round((used / max) * 100));
}

// ---------------------------------------------------------------------------
// Console messages
// ---------------------------------------------------------------------------

/** "1 problem", "3 problems". */
function countWords(count: number, one: string): string {
  return `${count} ${count === 1 ? one : `${one}s`}`;
}

function bytesOf(done: number, total: number): string {
  return `${groupDigits(done)} of ${groupDigits(total)} bytes`;
}

function ratio(done: number, total: number): number {
  if (!(total > 0)) return 0;
  return Math.max(0, Math.min(1, done / total));
}

/**
 * What goes to the Console when the sketch does not compile: one error per
 * line (so the student can click to the line), then a line that says what to
 * do. `output`, the compiler's own text, is added only when it has no
 * errors to show line by line.
 */
export function compileErrorMessages(errors: readonly CompileError[], output: string = ''): ConsoleMessage[] {
  const messages: ConsoleMessage[] = errors.map((error) => ({
    level: 'error',
    text: error.message,
    ...(error.line !== null && error.line >= 1 ? { line: error.line } : {}),
  }));
  if (messages.length === 0) {
    messages.push({
      level: 'error',
      text: output.trim() !== '' ? output.trim() : 'The compiler could not build the sketch.',
    });
  }
  const count = Math.max(errors.length, 1);
  messages.push({
    level: 'info',
    text: `The sketch was not uploaded: ${countWords(count, 'problem')} in the code. Fix ${count === 1 ? 'it' : 'them'} and press Upload again.`,
  });
  return messages;
}

/** What goes to the Console after a successful upload. */
export function successMessages(board: BoardProfile, sizes: CompileSizes, warnings: readonly string[]): ConsoleMessage[] {
  const messages: ConsoleMessage[] = [
    {
      level: 'info',
      text: `Uploaded to the ${board.name}. The program ${sizeText(sizes.program, sizes.programMax)}; variables use ${groupDigits(sizes.data)} of ${groupDigits(sizes.dataMax)} bytes of memory.`,
    },
  ];
  for (const warning of warnings) messages.push({ level: 'warn', text: warning });
  return messages;
}
