/**
 * Contracts for sending a sketch to a real board: the compile service, the
 * serial transport and the bootloader protocol. Implemented in `upload/*`.
 */

// ---------------------------------------------------------------------------
// Compile service (see compiler/README.md)
// ---------------------------------------------------------------------------

export interface CompileError {
  /** 1-based line in the sketch, or null when the compiler did not give one. */
  line: number | null;
  column: number | null;
  message: string;
}

export interface CompileSizes {
  /** Bytes of flash the sketch uses, and how many the board has for sketches. */
  program: number;
  programMax: number;
  /** Bytes of RAM used by global variables, and the board's RAM. */
  data: number;
  dataMax: number;
}

export type CompileResult =
  | { ok: true; hex: string; sizes: CompileSizes; warnings: string[] }
  /** The sketch did not compile. `output` is the compiler's text for the console. */
  | { ok: false; errors: CompileError[]; output: string };

// ---------------------------------------------------------------------------
// Boards
// ---------------------------------------------------------------------------

/** A board the lab can upload to. */
export interface BoardProfile {
  id: string;
  /** Name in the board menu: 'Arduino UNO'. */
  name: string;
  /** Target name sent to the compile service. */
  compileTarget: 'uno';
  /** Device signatures the bootloader may report (three bytes each). */
  signatures: readonly (readonly [number, number, number])[];
  /** Flash page size in bytes. */
  pageSize: number;
  /** Largest sketch in bytes (flash minus the bootloader). */
  maxSketchBytes: number;
  /** Baud rates to try for the bootloader, most likely first. */
  bauds: readonly number[];
}

// ---------------------------------------------------------------------------
// Serial transport
// ---------------------------------------------------------------------------

/**
 * A byte pipe to the board. The Web Serial implementation talks to a real
 * USB port; the test implementation talks to a simulated ATmega328P running
 * the real bootloader.
 */
export interface SerialTransport {
  /** Send bytes. Resolves once they have been handed to the port. */
  write(data: Uint8Array): Promise<void>;
  /** Read exactly `n` bytes. Rejects with UploadError('timeout') if they do not arrive within `timeoutMs`. */
  read(n: number, timeoutMs: number): Promise<Uint8Array>;
  /** Throw away everything received so far. */
  flushInput(): Promise<void>;
  /** Drive the control lines (true = asserted). The UNO resets when DTR goes from released to asserted. */
  setSignals(signals: { dtr?: boolean; rts?: boolean }): Promise<void>;
  /** Wait. Real time on hardware, simulated time in tests. */
  sleep(ms: number): Promise<void>;
  /** Reopen at another baud rate (used when the first bootloader speed does not answer). */
  setBaud(baud: number): Promise<void>;
  /** Release the port. */
  close(): Promise<void>;
}

export type UploadErrorCode =
  | 'unsupported' // this browser has no Web Serial
  | 'no-port' // the student closed the port picker
  | 'port-busy' // another program (Arduino IDE, another tab) holds the port
  | 'no-sync' // nothing answered like a bootloader
  | 'wrong-board' // a bootloader answered, but it is not the selected board
  | 'too-big' // the sketch does not fit
  | 'write-failed'
  | 'verify-failed' // what was read back differs from what was written
  | 'port-lost' // the cable was pulled out
  | 'timeout'
  | 'bad-hex';

/** An upload failure with a sentence that tells a student what to do next. */
export class UploadError extends Error {
  constructor(
    readonly code: UploadErrorCode,
    message: string,
    /** What to try: "Check the USB cable and press Upload again." */
    readonly hint: string = '',
  ) {
    super(message);
    this.name = 'UploadError';
  }
}

/** Progress of a flash, for the progress bar. */
export interface FlashProgress {
  phase: 'connect' | 'write' | 'verify' | 'done';
  /** Bytes handled in this phase and the total for it. */
  done: number;
  total: number;
}

export interface FlashResult {
  signature: [number, number, number];
  /** Bytes of sketch written. */
  bytes: number;
  /** Baud rate the bootloader answered at. */
  baud: number;
  ms: number;
}
