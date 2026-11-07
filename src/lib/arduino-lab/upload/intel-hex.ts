/**
 * Intel HEX, the text format the compiler hands a sketch over in
 * (docs/ARDUINO_LAB.md §8): one record per line, each with a byte count, a
 * 16-bit address, a type, its data and a checksum.
 */
import { UploadError } from './types';

/** A program image: the bytes of `data` belong at flash address `start` onwards. */
export interface HexImage {
  data: Uint8Array;
  /** Address of the first byte of `data` (0 for a sketch). */
  start: number;
}

const RECORD_DATA = 0x00;
const RECORD_END = 0x01;
const RECORD_SEGMENT_BASE = 0x02;
const RECORD_START_SEGMENT = 0x03;
const RECORD_LINEAR_BASE = 0x04;
const RECORD_START_LINEAR = 0x05;

/**
 * Widest span between the lowest and the highest address of an image. Far
 * more than any board here holds; it only keeps a damaged address record
 * from asking for gigabytes of memory.
 */
const MAX_SPAN_BYTES = 1 << 20;

/** What a student is told to do when the compiled sketch cannot be read. */
const BAD_HEX_HINT = 'Press Upload again to build the sketch afresh. If it keeps happening, tell your coach.';

function badHex(detail: string): UploadError {
  return new UploadError('bad-hex', `The compiled sketch could not be read (${detail}).`, BAD_HEX_HINT);
}

/**
 * Read an Intel HEX file into one block of bytes.
 *
 * Handles data records (00), the end record (01) and both kinds of address
 * extension (02 segment, 04 linear); the start-address records (03, 05) carry
 * no program bytes and are skipped. Every checksum is verified, addresses
 * nothing was written to are filled with 0xFF (erased flash), and the result
 * starts at the lowest address the file mentions.
 *
 * Throws `UploadError('bad-hex')` for anything else: a line that is not a
 * record, a wrong checksum, a file that stops before its end record, or a
 * file with no data in it.
 */
export function parseIntelHex(text: string): HexImage {
  const chunks: { address: number; bytes: Uint8Array }[] = [];
  let base = 0;
  let low = Infinity;
  let high = -Infinity;
  let ended = false;

  const lines = text.split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === '') continue;
    const where = `line ${i + 1}`;
    if (ended) throw badHex(`${where} comes after the end of the file`);

    const record = decodeRecord(line, where);
    switch (record.type) {
      case RECORD_DATA: {
        if (record.bytes.length === 0) break;
        const address = base + record.address;
        chunks.push({ address, bytes: record.bytes });
        low = Math.min(low, address);
        high = Math.max(high, address + record.bytes.length);
        break;
      }
      case RECORD_END:
        ended = true;
        break;
      case RECORD_SEGMENT_BASE:
      case RECORD_LINEAR_BASE: {
        if (record.bytes.length !== 2) throw badHex(`${where} has a damaged address`);
        const value = (record.bytes[0] << 8) | record.bytes[1];
        base = record.type === RECORD_SEGMENT_BASE ? value * 16 : value * 0x10000;
        break;
      }
      case RECORD_START_SEGMENT:
      case RECORD_START_LINEAR:
        // Where a program would start running: no bytes for the flash.
        break;
      default:
        throw badHex(`${where} is of an unknown kind`);
    }
  }

  if (!ended) throw badHex('the file stops before its end');
  if (chunks.length === 0) throw badHex('there is no program in it');
  if (high - low > MAX_SPAN_BYTES) throw badHex('its addresses are too far apart');

  const data = new Uint8Array(high - low).fill(0xff);
  for (const chunk of chunks) data.set(chunk.bytes, chunk.address - low);
  return { data, start: low };
}

/** One decoded record: its 16-bit address, its type and its data bytes. */
interface HexRecord {
  address: number;
  type: number;
  bytes: Uint8Array;
}

/** Decode one `:LLAAAATT…CC` line, checking its length and its checksum. */
function decodeRecord(line: string, where: string): HexRecord {
  if (line[0] !== ':') throw badHex(`${where} does not start with a colon`);
  const digits = line.slice(1);
  if (digits.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(digits)) {
    throw badHex(`${where} is not made of hex digits`);
  }
  const raw = new Uint8Array(digits.length / 2);
  for (let i = 0; i < raw.length; i++) raw[i] = parseInt(digits.slice(i * 2, i * 2 + 2), 16);

  // Count, two address bytes, type and checksum surround the data.
  if (raw.length < 5 || raw.length !== raw[0] + 5) throw badHex(`${where} is cut short`);
  let sum = 0;
  for (const byte of raw) sum = (sum + byte) & 0xff;
  if (sum !== 0) throw badHex(`${where} has a wrong checksum`);

  return {
    address: (raw[1] << 8) | raw[2],
    type: raw[3],
    bytes: raw.subarray(4, raw.length - 1),
  };
}
