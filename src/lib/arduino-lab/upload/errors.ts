/**
 * The upload failures more than one module raises, worded once so a student
 * reads the same sentence whichever layer noticed the problem.
 */
import { UploadError } from './types';

/** The USB connection went away (cable pulled, board unplugged, port closed under us). */
export function portLost(): UploadError {
  return new UploadError(
    'port-lost',
    'The connection to the board was lost.',
    'Check that the USB cable has not come loose, then press Upload again.',
  );
}

/** The board did not send what was expected in time. */
export function timedOut(): UploadError {
  return new UploadError(
    'timeout',
    'The board took too long to answer.',
    'Press Upload again. If it keeps happening, unplug the board and plug it back in.',
  );
}

/**
 * Make any failure of the serial port an `UploadError`: one that already is
 * passes through, anything else (the browser's own errors when a device
 * disappears) means the connection is gone.
 */
export function asUploadError(error: unknown): UploadError {
  return error instanceof UploadError ? error : portLost();
}
