/**
 * The Serial Monitor of the real board (docs/ARDUINO_LAB.md §8): what the
 * sketch prints, as text, and a way to type back to it.
 */
import type { UploadError } from './types';
import { openPortLink, type SerialPortLike } from './web-serial';

/** An open Serial Monitor. */
export interface BoardMonitor {
  /** Send text to the sketch (what `Serial.read()` receives), as UTF-8. */
  write(text: string): Promise<void>;
  /** Stop listening and release the port, so an upload can use it. Never rejects. */
  close(): Promise<void>;
}

/**
 * Open the port at the sketch's speed and report what the board prints.
 *
 * Opening the port restarts the sketch, exactly as the Arduino IDE's monitor
 * does (the board resets when a program starts listening). Text arrives in
 * whatever pieces the USB delivers, decoded as UTF-8 with characters that
 * span two pieces kept whole. `onLost` is told once if the cable is pulled.
 *
 * Rejects with `UploadError('port-busy')` when the port cannot be opened. The
 * monitor must be closed before an upload: a port has one user at a time.
 */
export async function openBoardMonitor(
  port: SerialPortLike,
  baud: number,
  onText: (text: string) => void,
  onLost?: (error: UploadError) => void,
): Promise<BoardMonitor> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const link = await openPortLink(port, baud, {
    onData(chunk) {
      const text = decoder.decode(chunk, { stream: true });
      if (text !== '') onText(text);
    },
    onLost(error) {
      onLost?.(error);
    },
  });
  return {
    write(text) {
      return link.write(encoder.encode(text));
    },
    close() {
      return link.close();
    },
  };
}
