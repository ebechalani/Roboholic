/**
 * Bounded buffers for what a running sketch produces. A sketch can print
 * thousands of times a second, so the screen collects serial text and console
 * messages here and moves them into React state once per animation frame.
 */
import type { ConsoleMessage } from '@/lib/arduino-lab/engine/types';

/** How much serial text the Serial Monitor keeps (characters). */
export const SERIAL_LIMIT = 200_000;
/** How many console messages the Console keeps. */
export const CONSOLE_LIMIT = 500;

/** When old text is cut away, the cut moves forward to the next line start if one is this close. */
const LINE_SEARCH = 2000;

/** `text + chunk`, keeping only the newest `limit` characters (cut at a line start when one is near). */
export function appendSerial(text: string, chunk: string, limit: number = SERIAL_LIMIT): string {
  if (chunk.length === 0) return text;
  const joined = text + chunk;
  if (joined.length <= limit) return joined;
  const cut = joined.length - limit;
  const newline = joined.indexOf('\n', cut);
  const start = newline >= 0 && newline - cut < LINE_SEARCH && newline + 1 < joined.length ? newline + 1 : cut;
  return joined.slice(start);
}

/** `list` followed by `more`, keeping only the newest `limit` messages. Returns `list` itself when nothing is added. */
export function appendMessages(
  list: readonly ConsoleMessage[],
  more: readonly ConsoleMessage[],
  limit: number = CONSOLE_LIMIT,
): readonly ConsoleMessage[] {
  if (more.length === 0) return list;
  const joined = [...list, ...more];
  return joined.length <= limit ? joined : joined.slice(joined.length - limit);
}

/** What has arrived since the last frame. */
export interface PendingOutput {
  serial: string;
  messages: ConsoleMessage[];
}

/**
 * Collects output between two frames. It is bounded itself: a browser tab in
 * the background gets no animation frames, and a sketch that keeps printing
 * there must not fill the memory.
 */
export class OutputBuffer {
  private chunks: string[] = [];
  private chunkChars = 0;
  private messages: ConsoleMessage[] = [];

  constructor(
    private readonly serialLimit: number = SERIAL_LIMIT,
    private readonly consoleLimit: number = CONSOLE_LIMIT,
  ) {}

  /** True when nothing is waiting. */
  get empty(): boolean {
    return this.chunkChars === 0 && this.messages.length === 0;
  }

  /** Text the sketch printed. */
  pushSerial(text: string): void {
    if (typeof text !== 'string' || text.length === 0) return;
    this.chunks.push(text);
    this.chunkChars += text.length;
    // Fold the chunks together now and then so that neither their number nor their size runs away.
    if (this.chunkChars > this.serialLimit * 2 || this.chunks.length > 4096) {
      const folded = appendSerial('', this.chunks.join(''), this.serialLimit);
      this.chunks = [folded];
      this.chunkChars = folded.length;
    }
  }

  /** A message for the console. */
  pushConsole(message: ConsoleMessage): void {
    this.messages.push(message);
    if (this.messages.length > this.consoleLimit * 2) {
      this.messages = this.messages.slice(this.messages.length - this.consoleLimit);
    }
  }

  /** Forget the waiting serial text (the monitor was cleared). */
  clearSerial(): void {
    this.chunks = [];
    this.chunkChars = 0;
  }

  /** Forget the waiting console messages (the console was cleared). */
  clearConsole(): void {
    this.messages = [];
  }

  /** Hand over everything that is waiting and start afresh. */
  take(): PendingOutput {
    const out: PendingOutput = { serial: this.chunks.join(''), messages: this.messages };
    this.chunks = [];
    this.chunkChars = 0;
    this.messages = [];
    return out;
  }
}
