/**
 * Writing a sketch into a board through its bootloader (docs/ARDUINO_LAB.md §8).
 *
 * The UNO's bootloader (optiboot) and the older one on many Nanos both speak
 * STK500 version 1, the protocol `avrdude -c arduino` uses: every command
 * ends with 0x20 and is answered with 0x14, the reply's data, 0x10. A flash is
 *
 *   reset the board  ->  get in sync  ->  read the chip's signature  ->
 *   write the sketch page by page  ->  read every page back and compare  ->
 *   leave, which starts the sketch.
 *
 * Nothing here knows about USB: it talks to a `SerialTransport`, which is a
 * real port in the browser and a simulated board in the tests.
 */
import { sketchLimit } from './boards';
import { asUploadError, timedOut } from './errors';
import { parseIntelHex } from './intel-hex';
import type { BoardProfile, FlashProgress, FlashResult, SerialTransport } from './types';
import { UploadError } from './types';

// STK500v1 bytes (Atmel application note AVR061).
const STK_OK = 0x10;
const STK_INSYNC = 0x14;
const CRC_EOP = 0x20;
const STK_GET_SYNC = 0x30;
const STK_ENTER_PROGMODE = 0x50;
const STK_LEAVE_PROGMODE = 0x51;
const STK_LOAD_ADDRESS = 0x55;
const STK_PROG_PAGE = 0x64;
const STK_READ_PAGE = 0x74;
const STK_READ_SIGN = 0x75;
/** Memory type of a page command: 'F' for flash. */
const MEMORY_FLASH = 0x46;

/** How long DTR and RTS stay released before the reset, so the board's reset capacitor recharges (as avrdude does). */
const RESET_RELEASE_MS = 250;
/** Pause after the reset edge before anything is sent (as avrdude does). */
const RESET_SETTLE_MS = 50;
/**
 * How long one "are you there" waits for its answer. Deliberately longer
 * than the time optiboot spends blinking the LED after a reset (about
 * 375 ms): the chip buffers only three bytes while it is busy, so a second
 * request sent during the blinking would arrive cut in half and make the
 * bootloader give up.
 */
const SYNC_TIMEOUT_MS = 500;
/** How long the bootloader is given to answer at one speed before the next speed is tried. */
const SYNC_WINDOW_MS = 2000;
/** Pause before trying again when something other than a bootloader's answer came back. */
const SYNC_NOISE_PAUSE_MS = 100;
/** Pause between the first good answer and the check that the conversation is lined up. */
const SYNC_CONFIRM_PAUSE_MS = 50;
/** How long any later command waits for its answer. The bootloader itself gives up after one second of silence. */
const COMMAND_TIMEOUT_MS = 1000;

/** What `flashStk500v1` needs. */
export interface FlashOptions {
  /** An open port to the board, at the first speed of `board.bauds`. The caller closes it afterwards. */
  transport: SerialTransport;
  /** The sketch as Intel HEX text, as the compile service returns it. */
  hex: string;
  board: BoardProfile;
  /** Called as the flash moves on, for a progress bar. */
  onProgress?(progress: FlashProgress): void;
}

/** A reply that is not framed the way the protocol says: the conversation is out of step. */
class BadReply extends Error {}

/**
 * Write a sketch into the board and check that it arrived.
 *
 * Resolves once every page has been written, read back and found identical,
 * and the bootloader has been told to start the sketch. Rejects with an
 * `UploadError` whose `hint` says what to try next:
 *
 * - `bad-hex`       the HEX text cannot be read (before the port is touched)
 * - `too-big`       the sketch does not fit the board (before anything is written)
 * - `no-sync`       no bootloader answered at any of the board's speeds
 * - `wrong-board`   a bootloader answered, with the signature of another chip
 * - `write-failed`  the board stopped answering, or answered wrongly, while pages were sent
 * - `verify-failed` a page read back differs from what was sent
 * - `timeout`       the board went quiet outside of writing
 * - `port-lost`     the transport itself failed (the cable was pulled)
 */
export async function flashStk500v1(options: FlashOptions): Promise<FlashResult> {
  const { transport, board } = options;
  const report = (phase: FlashProgress['phase'], done: number, total: number): void => {
    options.onProgress?.({ phase, done, total });
  };
  const started = Date.now();

  const image = layOutPages(options.hex, board.pageSize);
  // Bigger than the board could ever take: say so before bothering the board.
  if (image.end > board.maxSketchBytes) throw tooBig(image.end, board.maxSketchBytes);

  report('connect', 0, 1);
  const baud = await during('connect', () => connect(transport, board));

  const signature = await during('connect', async () => {
    const reply = await command(transport, [STK_READ_SIGN, CRC_EOP], 3);
    return [reply[0], reply[1], reply[2]] as [number, number, number];
  });
  if (!board.signatures.some((s) => s[0] === signature[0] && s[1] === signature[1] && s[2] === signature[2])) {
    await leaveQuietly(transport);
    throw wrongBoard(board, signature);
  }
  // The speed that answered tells which bootloader is there, and so how much room is left.
  const limit = sketchLimit(board, baud);
  if (image.end > limit) {
    await leaveQuietly(transport);
    throw tooBig(image.end, limit);
  }
  await during('connect', () => command(transport, [STK_ENTER_PROGMODE, CRC_EOP], 0));
  report('connect', 1, 1);

  const { pages, pageSize, bytes } = image;
  await during('write', async () => {
    report('write', 0, bytes);
    for (let offset = 0; offset < pages.length; offset += pageSize) {
      await loadAddress(transport, image.first + offset);
      const page = new Uint8Array(pageSize + 5);
      page.set([STK_PROG_PAGE, pageSize >> 8, pageSize & 0xff, MEMORY_FLASH]);
      page.set(pages.subarray(offset, offset + pageSize), 4);
      page[pageSize + 4] = CRC_EOP;
      await command(transport, page, 0);
      report('write', Math.min(offset + pageSize, bytes), bytes);
    }
  });

  await during('verify', async () => {
    report('verify', 0, bytes);
    for (let offset = 0; offset < pages.length; offset += pageSize) {
      await loadAddress(transport, image.first + offset);
      const read = await command(
        transport,
        [STK_READ_PAGE, pageSize >> 8, pageSize & 0xff, MEMORY_FLASH, CRC_EOP],
        pageSize,
      );
      for (let i = 0; i < pageSize; i++) {
        if (read[i] !== pages[offset + i]) throw verifyFailed();
      }
      report('verify', Math.min(offset + pageSize, bytes), bytes);
    }
  });

  // The sketch is on the board and checked. Leaving only saves the second the
  // bootloader would otherwise wait before starting it, so a failure here is
  // not a failed upload.
  await leaveQuietly(transport);
  report('done', bytes, bytes);
  return { signature, bytes, baud, ms: Date.now() - started };
}

// ---------------------------------------------------------------------------
// The image
// ---------------------------------------------------------------------------

/** A sketch cut to whole flash pages. */
interface PagedImage {
  /** Address of the first page. */
  first: number;
  /** One past the last address the sketch uses. */
  end: number;
  /** Bytes the sketch itself has. */
  bytes: number;
  pageSize: number;
  /** The pages, one after the other; what the sketch does not fill is 0xFF. */
  pages: Uint8Array;
}

/**
 * Parse the HEX and pad it to whole pages. The bootloader always programs a
 * full page from its buffer, so a short last page would be completed with
 * whatever the previous page left there: every page is sent whole, padded
 * with 0xFF (erased flash).
 */
function layOutPages(hex: string, pageSize: number): PagedImage {
  const { data, start } = parseIntelHex(hex);
  const first = start - (start % pageSize);
  const end = start + data.length;
  const pages = new Uint8Array(Math.ceil((end - first) / pageSize) * pageSize).fill(0xff);
  pages.set(data, start - first);
  return { first, end, bytes: data.length, pageSize, pages };
}

// ---------------------------------------------------------------------------
// Getting the bootloader's attention
// ---------------------------------------------------------------------------

/**
 * Reset the board and get in sync with its bootloader, at the first of the
 * board's speeds that answers. Returns that speed.
 */
async function connect(transport: SerialTransport, board: BoardProfile): Promise<number> {
  for (let i = 0; i < board.bauds.length; i++) {
    if (i > 0) await transport.setBaud(board.bauds[i]);
    await resetBoard(transport);
    if (await getInSync(transport)) return board.bauds[i];
  }
  throw noSync();
}

/**
 * Restart the board into its bootloader. The UNO resets when DTR goes from
 * released to asserted (a capacitor turns that edge into a reset pulse); some
 * USB adapters wire RTS instead, so both lines are driven.
 */
async function resetBoard(transport: SerialTransport): Promise<void> {
  await transport.setSignals({ dtr: false, rts: false });
  await transport.sleep(RESET_RELEASE_MS);
  await transport.setSignals({ dtr: true, rts: true });
  await transport.sleep(RESET_SETTLE_MS);
  // Whatever the old sketch was printing when it was interrupted.
  await transport.flushInput();
}

/**
 * Ask "are you there" until the bootloader answers or its time is up.
 *
 * The first request usually falls into the board's start-up time and is
 * lost; the bootloader answers a later one. A good answer is then checked
 * once more after a pause, with the input emptied in between: if two
 * requests were both answered, the second answer must not be taken for the
 * reply to the next command.
 */
async function getInSync(transport: SerialTransport): Promise<boolean> {
  let waited = 0;
  while (waited < SYNC_WINDOW_MS) {
    const answer = await ask(transport);
    if (answer === 'silence') {
      waited += SYNC_TIMEOUT_MS;
      continue;
    }
    if (answer === 'in-sync') {
      await transport.sleep(SYNC_CONFIRM_PAUSE_MS);
      await transport.flushInput();
      if ((await ask(transport)) === 'in-sync') return true;
    }
    // Noise: a sketch that is still printing, or a bootloader at another speed.
    await transport.sleep(SYNC_NOISE_PAUSE_MS);
    await transport.flushInput();
    waited += SYNC_NOISE_PAUSE_MS;
  }
  return false;
}

/** Send one "are you there" and say what came back. */
async function ask(transport: SerialTransport): Promise<'in-sync' | 'silence' | 'noise'> {
  await transport.write(Uint8Array.of(STK_GET_SYNC, CRC_EOP));
  let reply: Uint8Array;
  try {
    reply = await transport.read(2, SYNC_TIMEOUT_MS);
  } catch (error) {
    if (error instanceof UploadError && error.code === 'timeout') return 'silence';
    throw error;
  }
  return reply[0] === STK_INSYNC && reply[1] === STK_OK ? 'in-sync' : 'noise';
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/**
 * Send one command and return the data of its reply. Every reply is 0x14,
 * `replyBytes` bytes of data, 0x10; anything else throws `BadReply`.
 */
async function command(
  transport: SerialTransport,
  bytes: ArrayLike<number>,
  replyBytes: number,
): Promise<Uint8Array> {
  await transport.write(Uint8Array.from(bytes));
  const reply = await transport.read(replyBytes + 2, COMMAND_TIMEOUT_MS);
  if (reply[0] !== STK_INSYNC || reply[replyBytes + 1] !== STK_OK) throw new BadReply();
  return reply.subarray(1, replyBytes + 1);
}

/** Point the bootloader at a flash address. The protocol counts in words (two bytes). */
async function loadAddress(transport: SerialTransport, byteAddress: number): Promise<void> {
  const words = byteAddress >> 1;
  await command(transport, [STK_LOAD_ADDRESS, words & 0xff, (words >> 8) & 0xff, CRC_EOP], 0);
}

/**
 * Tell the bootloader to stop and start the sketch that is on the board.
 * Used when leaving is a courtesy: whatever goes wrong, the bootloader
 * starts the sketch by itself a second later.
 */
async function leaveQuietly(transport: SerialTransport): Promise<void> {
  try {
    await command(transport, [STK_LEAVE_PROGMODE, CRC_EOP], 0);
  } catch {
    // Nothing to do, and nothing lost.
  }
}

// ---------------------------------------------------------------------------
// Failures
// ---------------------------------------------------------------------------

/**
 * Run one part of the flash and turn whatever goes wrong in it into the
 * `UploadError` a student should read for that part.
 */
async function during<T>(phase: 'connect' | 'write' | 'verify', work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof BadReply) {
      throw phase === 'write' ? writeFailed() : phase === 'verify' ? verifyFailed() : noSync();
    }
    if (error instanceof UploadError && error.code === 'timeout') {
      throw phase === 'write' ? writeFailed() : timedOut();
    }
    throw asUploadError(error);
  }
}

function noSync(): UploadError {
  return new UploadError(
    'no-sync',
    'The board did not answer.',
    'Check that the USB cable is pushed in at both ends and that you chose the right board and port, ' +
      'then press Upload again. Some cables only charge and cannot carry data, so try another cable if you have one.',
  );
}

function wrongBoard(board: BoardProfile, signature: readonly number[]): UploadError {
  const hex = signature.map((byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  return new UploadError(
    'wrong-board',
    `The board that answered is not an ${board.name} (its chip says ${hex}).`,
    `Choose the board you really have in the board menu, or plug in an ${board.name}, then press Upload again.`,
  );
}

function tooBig(needed: number, room: number): UploadError {
  return new UploadError(
    'too-big',
    `The sketch is too big for the board: it needs ${needed} bytes and the board has room for ${room}.`,
    'Make the sketch smaller, for example by removing code or libraries it does not use.',
  );
}

function writeFailed(): UploadError {
  return new UploadError(
    'write-failed',
    'The board stopped answering while the sketch was being sent.',
    'Press Upload again. If it keeps happening, unplug the board, plug it back in and try once more.',
  );
}

function verifyFailed(): UploadError {
  return new UploadError(
    'verify-failed',
    'The sketch on the board does not match what was sent.',
    'Press Upload again. If it keeps happening, try another USB cable or another USB socket.',
  );
}
