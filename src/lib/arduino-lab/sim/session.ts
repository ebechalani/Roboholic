/**
 * The simulator session (docs/ARDUINO_LAB.md §7): the one object the UI talks
 * to in order to run a sketch against a circuit. It translates the sketch,
 * builds a fresh board from the circuit, runs the sketch on it in the
 * background and reports what happens through `SimEvents`.
 *
 * The orchestration is ported from the ZERO1 simulator's app shell: a sketch
 * that does not translate leaves whatever is running alone (like the Arduino
 * IDE), a new start first stops the old run, and a run token lets the newest
 * request win when several overlap.
 */
import type { Clock, ConsoleMessage, Diagnostic, TranspileResult } from '../engine/types';
import { RealClock } from '../engine/runtime/clock';
import { Executor } from '../engine/runtime/executor';
import { __u32 } from '../engine/runtime/helpers';
import { tokenize, transpile } from '../engine/transpiler';
import type { Token } from '../engine/transpiler/lexer';
import { buildCircuit, checkCircuit } from '../circuit/build';
import type { BuiltCircuit, Circuit, CircuitIssue, PartRuntime, PartValues } from '../circuit/types';
import { createBuzzerAudio, type BuzzerAudio } from './audio';
import type { SimEvents, SimSession, SimStartInput, SimStartResult, SimStatus } from './types';

/** What `createSimSession` accepts besides the event callbacks. */
export interface SimSessionOptions {
  /** Time source of the board. Default: the engine's `RealClock`; tests pass a `VirtualClock`. */
  clock?: Clock;
  /** End every run by itself after this many `loop()` calls (tests). */
  maxLoops?: number;
  /** End every run by itself once its clock reaches this many milliseconds (tests). */
  stopAfterMs?: number;
}

/** Part type whose state carries the frequency the session turns into sound (docs/ARDUINO_LAB.md §5). */
const BUZZER_TYPE = 'buzzer';

/** What a sketch runs on when its circuit could not be built at all. */
const BARE_UNO: Circuit = { board: 'uno', parts: [], wires: [] };

/** A sketch that translated, with the circuit it runs on: what `restart()` runs again. */
interface Program {
  circuit: Circuit;
  js: string;
  lineMap: number[];
}

/** One run of a sketch: its board, its executor and the promise of its end. */
interface Run {
  built: BuiltCircuit;
  executor: Executor;
  /** Runtimes of the working buzzer parts, in circuit order (read every frame for the sound). */
  buzzers: PartRuntime[];
  /** Stop forwarding the board's serial output. */
  disconnect: () => void;
  /** Resolves once the run has ended and the session has reported it. Never rejects. */
  ended: Promise<void>;
  /** A part's animation step threw: from then on the parts are stepped one by one. */
  tickFailed: boolean;
}

/**
 * Create a simulator session. Nothing runs until `start()`; the session
 * reports through `events` and never throws from its public methods.
 *
 * A start that is overtaken before its sketch began (by a newer `start()`,
 * by `stop()` or by `dispose()`) still resolves as started, with the wiring
 * issues of its circuit: what is really running is told by `onStatus`.
 */
export function createSimSession(events: SimEvents, options: SimSessionOptions = {}): SimSession {
  return new Session(events, options);
}

class Session implements SimSession {
  private readonly clock: Clock;
  private readonly audio: BuzzerAudio;
  private currentStatus: SimStatus = 'idle';
  private currentBaud: number | null = null;
  private run: Run | null = null;
  /** The sketch and circuit of the latest start that translated. */
  private program: Program | null = null;
  /** Control positions: those given to `start()`, kept up to date by `setControl()` so that `restart()` begins where the student left them. */
  private values: Record<string, PartValues> = emptyValues();
  /** Incremented by every start, restart, stop and dispose; an older start that is still waiting to begin gives up. */
  private runToken = 0;
  private disposed = false;

  constructor(
    private readonly events: SimEvents,
    private readonly options: SimSessionOptions,
  ) {
    this.clock = options.clock ?? new RealClock();
    this.audio = createBuzzerAudio();
  }

  get status(): SimStatus {
    return this.currentStatus;
  }

  get built(): BuiltCircuit | null {
    return this.run?.built ?? null;
  }

  get baud(): number | null {
    return this.currentBaud;
  }

  async start(input: SimStartInput): Promise<SimStartResult> {
    let warnings: Diagnostic[] = [];
    try {
      if (this.disposed) return { ok: false, errors: [problem('The simulator has been closed. Reload the page to use it again.')], warnings };
      const result = safeTranspile(input.code);
      warnings = result.warnings;
      if (!result.ok) return { ok: false, errors: result.errors, warnings };

      const program: Program = { circuit: input.circuit, js: result.js, lineMap: result.lineMap };
      this.program = program;
      this.values = copyValues(input.values);
      this.currentBaud = detectBaud(input.code);
      return { ok: true, issues: await this.launch(program), warnings };
    } catch (err) {
      return { ok: false, errors: [problem(`The simulator could not start this sketch: ${errorText(err)}`)], warnings };
    }
  }

  async stop(): Promise<void> {
    this.runToken++; // a start that is still waiting for the old run to end gives up
    await this.endRun();
  }

  async restart(): Promise<void> {
    if (!this.run || !this.program) return;
    try {
      await this.launch(this.program);
    } catch (err) {
      this.emitConsole({ level: 'error', text: `The simulator could not restart this sketch: ${errorText(err)}` });
    }
  }

  sendSerial(text: string): void {
    if (typeof text !== 'string' || text.length === 0) return;
    this.run?.built.board.serial.inject(text);
  }

  setControl(partId: string, key: string, value: number | boolean): void {
    const part = this.run?.built.parts.get(partId);
    if (!part || !part.working || !part.runtime) return;
    (this.values[partId] ??= {})[key] = value;
    try {
      part.runtime.setControl(key, value);
    } catch (err) {
      console.error(`simulator session: part '${part.part.type}' failed to take a control change`, err);
    }
  }

  millis(): number {
    return this.run ? __u32(Math.floor(this.clock.now())) : 0;
  }

  frame(): void {
    const run = this.run;
    if (!run) {
      this.audio.update(null);
      return;
    }
    stepBoard(run, this.clock.now());
    this.audio.update(soundingFrequency(run.buzzers));
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  dispose(): void {
    if (this.disposed) return;
    this.runToken++;
    const run = this.run;
    this.run = null;
    if (run) {
      run.disconnect();
      void run.executor.stop().catch(() => undefined);
      this.setStatus('stopped');
    }
    // From here on the session is silent: whatever the stopping sketch still does is not reported.
    this.disposed = true;
    this.audio.dispose();
  }

  // -------------------------------------------------------------------------
  // Runs
  // -------------------------------------------------------------------------

  /**
   * Replace whatever is running with a fresh run of `program`. Resolves with
   * the wiring issues once the sketch has started, or once this request has
   * been overtaken by a newer one.
   */
  private async launch(program: Program): Promise<CircuitIssue[]> {
    const token = ++this.runToken;
    await this.endRun();
    // Something else was asked for while the old run was stopping: that request takes over.
    if (token !== this.runToken) return wiringIssues(program.circuit);

    // A real board restarts millis() at 0 on every upload. The clock is reset
    // before the parts are built so that none of them starts with a time in the future.
    this.clock.reset();
    const built = buildBoard(program.circuit, this.clock, this.values);
    const executor = new Executor({
      board: built.board,
      lineMap: program.lineMap,
      onConsole: (msg) => this.emitConsole(msg),
      maxLoops: this.options.maxLoops,
      stopAfterMs: this.options.stopAfterMs,
    });
    let ended: () => void = () => undefined;
    const run: Run = {
      built,
      executor,
      buzzers: workingBuzzers(built),
      disconnect: built.board.serial.onTx((text) => this.emitSerial(text)),
      ended: new Promise<void>((resolve) => {
        ended = resolve;
      }),
      tickFailed: false,
    };
    this.run = run;
    this.setStatus('running');
    this.emitConsole({ level: 'info', text: 'Sketch started.' });
    // A handler of those two events may already have asked for a stop or for another start: then this run never begins.
    const running = token === this.runToken ? executor.run(program.js) : Promise.resolve();
    void this.watch(run, running).then(ended, ended);
    return built.issues;
  }

  /** Wait for a run to end, then report how it ended. */
  private async watch(run: Run, running: Promise<void>): Promise<void> {
    let crashed = false;
    try {
      await running;
    } catch (err) {
      // The executor never rejects by contract; a bug in it must still not leave the session stuck on 'running'.
      crashed = true;
      this.emitConsole({ level: 'error', text: `The simulator ran into a problem and had to stop: ${errorText(err)}` });
    }
    run.disconnect();
    if (this.run !== run) return; // dispose() has already reported the end
    this.run = null;
    this.audio.update(null);
    if (crashed || run.executor.status === 'error') {
      this.setStatus('error');
      return;
    }
    this.emitConsole({ level: 'info', text: stoppedNotice(run.executor.loops) });
    this.setStatus('stopped');
  }

  /** Ask the current run to stop and wait until it has ended and been reported. Safe when nothing runs. */
  private async endRun(): Promise<void> {
    const run = this.run;
    if (!run) return;
    void run.executor.stop().catch(() => undefined);
    await run.ended;
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------

  private setStatus(status: SimStatus): void {
    this.currentStatus = status;
    if (this.disposed) return;
    try {
      this.events.onStatus(status);
    } catch (err) {
      reportHandlerFailure('onStatus', err);
    }
  }

  private emitConsole(msg: ConsoleMessage): void {
    if (this.disposed) return;
    try {
      this.events.onConsole(msg);
    } catch (err) {
      reportHandlerFailure('onConsole', err);
    }
  }

  private emitSerial(text: string): void {
    if (this.disposed) return;
    try {
      this.events.onSerial(text);
    } catch (err) {
      reportHandlerFailure('onSerial', err);
    }
  }
}

/** A callback of the UI threw. That is the UI's bug: it must not take the running sketch down with it. */
function reportHandlerFailure(name: string, err: unknown): void {
  console.error(`simulator session: the ${name} handler failed`, err);
}

// ---------------------------------------------------------------------------
// Baud rate
// ---------------------------------------------------------------------------

/**
 * Baud rate of the first `Serial.begin(N)` in the sketch, or null when there
 * is none. Comments and text in quotes are not mistaken for code, and `N` may
 * be a number or a name the sketch sets exactly once (`#define BAUD 9600`,
 * `const long BAUD = 9600;`).
 */
export function detectBaud(source: string): number | null {
  let tokens: Token[];
  try {
    tokens = tokenize(source);
  } catch {
    // The sketch does not even tokenize (so it will not run either): settle for a plain search.
    const match = /\bSerial\s*\.\s*begin\s*\(\s*(\d+)/.exec(source);
    return match ? Number(match[1]) : null;
  }
  for (let i = 0; i + 4 < tokens.length; i++) {
    const isBegin =
      isToken(tokens[i], 'ident', 'Serial') &&
      isToken(tokens[i + 1], 'punct', '.') &&
      isToken(tokens[i + 2], 'ident', 'begin') &&
      isToken(tokens[i + 3], 'punct', '(');
    if (!isBegin) continue;
    const arg = tokens[i + 4];
    const baud = arg.type === 'int' ? (arg.num ?? null) : arg.type === 'ident' ? constantValue(tokens, arg.value) : null;
    if (baud !== null && baud > 0) return baud;
  }
  return null;
}

function isToken(token: Token | undefined, type: Token['type'], value: string): boolean {
  return token !== undefined && token.type === type && token.value === value;
}

/** Whole number a name stands for when the sketch gives it a value exactly once, with `#define` or `=`; else null. */
function constantValue(tokens: readonly Token[], name: string): number | null {
  let value: number | null = null;
  let definitions = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'directive') {
      const define = /^#\s*define\s+(\w+)\s+(\d+)[uUlL]*$/.exec(token.value);
      if (define && define[1] === name) {
        definitions++;
        value = Number(define[2]);
      }
    } else if (isToken(token, 'ident', name) && isToken(tokens[i + 1], 'punct', '=')) {
      definitions++;
      const number = tokens[i + 2];
      const end = tokens[i + 3];
      const plain = number?.type === 'int' && (isToken(end, 'punct', ';') || isToken(end, 'punct', ','));
      value = plain ? (number.num ?? null) : null;
    }
  }
  return definitions === 1 ? value : null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** `transpile()` must never throw, but a bug in it should not take the session down. */
function safeTranspile(code: string): TranspileResult {
  try {
    return transpile(code);
  } catch (err) {
    return { ok: false, errors: [problem(`The simulator could not read this sketch: ${errorText(err)}`)], warnings: [] };
  }
}

/** An error that is not about one line of the sketch, in the shape the editor shows. */
function problem(message: string): Diagnostic {
  return { line: 1, column: 1, severity: 'error', message };
}

/** A control-position table that has no inherited keys, so that no part id can collide with one. */
function emptyValues(): Record<string, PartValues> {
  return Object.create(null) as Record<string, PartValues>;
}

/** The session's own copy of the control positions: `setControl()` writes into it. */
function copyValues(values: Readonly<Record<string, PartValues>> | undefined): Record<string, PartValues> {
  const out = emptyValues();
  for (const [partId, positions] of Object.entries(values ?? {})) out[partId] = { ...positions };
  return out;
}

/**
 * `buildCircuit`, except that a circuit it cannot digest (a damaged project,
 * a part module that throws) still leaves the sketch a bare UNO to run on.
 */
function buildBoard(circuit: Circuit, clock: Clock, values: Readonly<Record<string, PartValues>>): BuiltCircuit {
  try {
    return buildCircuit(circuit, clock, values);
  } catch (err) {
    console.error('simulator session: the circuit could not be built', err);
    const bare = buildCircuit(BARE_UNO, clock);
    bare.issues.push({
      severity: 'error',
      message: 'The parts could not be set up, so only the Arduino itself is running. Remove the part you added last and start again.',
    });
    return bare;
  }
}

/** The wiring issues of a circuit that is not going to be built after all. */
function wiringIssues(circuit: Circuit): CircuitIssue[] {
  try {
    return checkCircuit(circuit);
  } catch {
    return [];
  }
}

function workingBuzzers(built: BuiltCircuit): PartRuntime[] {
  const buzzers: PartRuntime[] = [];
  for (const part of built.parts.values()) {
    if (part.part.type === BUZZER_TYPE && part.working && part.runtime) buzzers.push(part.runtime);
  }
  return buzzers;
}

/** Frequency of the first buzzer that is sounding, or null when all of them are silent. */
function soundingFrequency(buzzers: readonly PartRuntime[]): number | null {
  for (const buzzer of buzzers) {
    try {
      const freq = (buzzer.state() as { freq?: unknown } | null | undefined)?.freq;
      if (typeof freq === 'number' && freq > 0) return freq;
    } catch {
      // A part that cannot tell its state is a silent part.
    }
  }
  return null;
}

/** Advance the animations (servo, motor). One part failing must not freeze the others. */
function stepBoard(run: Run, nowMs: number): void {
  const { board } = run.built;
  if (!run.tickFailed) {
    try {
      board.tick(nowMs);
      return;
    } catch (err) {
      run.tickFailed = true;
      console.error('simulator session: a part failed to animate', err);
    }
  }
  for (const peripheral of board.peripherals) {
    try {
      peripheral.tick?.(nowMs);
    } catch {
      // Reported once above.
    }
  }
}

/** "Sketch stopped after 12 loop() calls." */
function stoppedNotice(loops: number): string {
  return `Sketch stopped after ${loops} loop() call${loops === 1 ? '' : 's'}.`;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
