/**
 * Contract of the simulator session: the one object the UI talks to in order
 * to run a sketch against a circuit. Implemented in `sim/session.ts`.
 */
import type { ConsoleMessage, Diagnostic } from '../engine/types';
import type { BuiltCircuit, Circuit, CircuitIssue, PartValues } from '../circuit/types';

/** idle: never started. running: the sketch is executing. stopped: ended by the user. error: ended by a runtime error. */
export type SimStatus = 'idle' | 'running' | 'stopped' | 'error';

/** Callbacks from the session. They may fire many times per frame: batch before touching React state. */
export interface SimEvents {
  /** A line for the simulator console: notices, warnings and runtime errors (with the sketch line when known). */
  onConsole(msg: ConsoleMessage): void;
  /** Text the sketch wrote with Serial.print / println / write. */
  onSerial(text: string): void;
  /** The status changed. */
  onStatus(status: SimStatus): void;
}

export interface SimStartInput {
  /** The Arduino sketch (.ino source). */
  code: string;
  circuit: Circuit;
  /** Control positions per part id (slider values, switches). */
  values: Readonly<Record<string, PartValues>>;
}

export type SimStartResult =
  /** The sketch is running. `issues` are the wiring problems found (parts with an error are dead). */
  | { ok: true; issues: CircuitIssue[]; warnings: Diagnostic[] }
  /** The sketch has errors and was not started. */
  | { ok: false; errors: Diagnostic[]; warnings: Diagnostic[] };

export interface SimSession {
  readonly status: SimStatus;
  /** Board and part runtimes of the current run; null whenever the status is not 'running'. */
  readonly built: BuiltCircuit | null;
  /** Baud rate the sketch asked for in Serial.begin(), or null. */
  readonly baud: number | null;
  /**
   * Translate the sketch, build the circuit and start running. Resolves as
   * soon as the sketch has STARTED (or failed to translate); it does not wait
   * for it to end. A running sketch is stopped first.
   */
  start(input: SimStartInput): Promise<SimStartResult>;
  /** Stop the sketch. Resolves once it has really stopped. Safe to call when not running. */
  stop(): Promise<void>;
  /** Run the same sketch again from setup(), like pressing the reset button. No-op when not running. */
  restart(): Promise<void>;
  /** Type into the Serial Monitor: bytes for Serial.read(). */
  sendSerial(text: string): void;
  /** A control of a part moved. Ignored when not running or the part is not working. */
  setControl(partId: string, key: string, value: number | boolean): void;
  /** Milliseconds since the sketch started (what millis() returns). 0 when not running. */
  millis(): number;
  /** Advance animations (servo, motor) and the buzzer sound. Call once per animation frame. */
  frame(): void;
  /** Silence or restore the buzzer. */
  setMuted(muted: boolean): void;
  /** Stop and release everything (audio context, timers). The session cannot be used afterwards. */
  dispose(): void;
}
