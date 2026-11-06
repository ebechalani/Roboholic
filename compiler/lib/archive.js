/**
 * Downloads and archives, in plain JavaScript so nothing has to be installed
 * on the machine that builds the bundle (Vercel's build image has no bzip2;
 * neither does a fresh WSL).
 *
 * Every download is checked against a pinned SHA-256 before it is used, and
 * every archive is unpacked with its paths confined to the destination.
 */
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import tar from 'tar-stream';
import unbzip2 from 'unbzip2-stream';

/** SHA-256 of a file, as lowercase hex. */
export async function sha256File(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

/**
 * Fetch `url` into `cacheDir` and return the path of the file, verified.
 *
 * A file already in the cache is reused when its checksum is right, so the
 * 38 MB toolchain is downloaded once per machine. A download whose checksum
 * is wrong is deleted and reported: it is never unpacked.
 *
 * @param {{ url: string, sha256: string, cacheDir: string, name?: string, log?: (line: string) => void }} what
 * @returns {Promise<string>}
 */
export async function fetchVerified({ url, sha256, cacheDir, name, log = () => {} }) {
  const fileName = name ?? decodeURIComponent(new URL(url).pathname.split('/').pop());
  const file = path.join(cacheDir, fileName);
  mkdirSync(cacheDir, { recursive: true });
  if (existsSync(file)) {
    if ((await sha256File(file)) === sha256) {
      log(`cached   ${fileName}`);
      return file;
    }
    log(`stale    ${fileName} (checksum differs, downloading again)`);
    rmSync(file, { force: true });
  }
  const part = `${file}.part-${process.pid}`;
  const started = Date.now();
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`Could not download ${url}: HTTP ${response.status}`);
  }
  try {
    await pipeline(Readable.fromWeb(response.body), createWriteStream(part));
    const actual = await sha256File(part);
    if (actual !== sha256) {
      throw new Error(`Checksum mismatch for ${url}: expected ${sha256}, got ${actual}`);
    }
    renameSync(part, file);
  } finally {
    rmSync(part, { force: true });
  }
  log(`download ${fileName} (${statSync(file).size} bytes, ${Date.now() - started} ms)`);
  return file;
}

/**
 * Where an archive member lands under `dest`, or null when it must be skipped:
 * fewer path segments than `strip`, or a name that would leave `dest`.
 */
function memberPath(dest, name, strip) {
  const parts = name.split(/[\\/]+/).filter((part) => part !== '' && part !== '.');
  if (parts.includes('..')) return null;
  const kept = parts.slice(strip);
  if (kept.length === 0) return null;
  if (kept.some((part) => /[:*?"<>|]/.test(part))) return null;
  return { rel: kept.join('/'), abs: path.join(dest, ...kept) };
}

/**
 * Unpack a .tar.bz2, .tar.gz or plain .tar into `dest`.
 *
 * Symbolic and hard links are stored as copies of the file they point to: the
 * bundle is unpacked again at run time by this same function and must not
 * depend on links surviving. `strip` drops leading path segments;
 * `filter(relPath)` returning false skips a member.
 *
 * @param {string} file
 * @param {string} dest
 * @param {{ strip?: number, filter?: (rel: string) => boolean }} [options]
 * @returns {Promise<{ files: number, bytes: number }>}
 */
export async function untar(file, dest, { strip = 0, filter = () => true } = {}) {
  const extract = tar.extract();
  const links = [];
  let files = 0;
  let bytes = 0;
  mkdirSync(dest, { recursive: true });
  const made = new Set([dest]);
  const ensureDir = (dir) => {
    if (made.has(dir)) return;
    mkdirSync(dir, { recursive: true });
    made.add(dir);
  };

  extract.on('entry', (header, stream, next) => {
    const member = memberPath(dest, header.name, strip);
    const skip = () => {
      stream.on('end', next);
      stream.resume();
    };
    if (!member || !filter(member.rel)) return skip();
    if (header.type === 'directory') {
      ensureDir(member.abs);
      return skip();
    }
    if (header.type === 'symlink' || header.type === 'link') {
      // A symlink's target is relative to the link; a hard link's is a member name.
      const target =
        header.type === 'symlink'
          ? path.resolve(path.dirname(member.abs), header.linkname)
          : memberPath(dest, header.linkname, strip)?.abs;
      if (target && isInside(dest, target)) links.push({ from: target, to: member.abs });
      return skip();
    }
    if (header.type !== 'file' && header.type !== 'contiguous-file') return skip();
    ensureDir(path.dirname(member.abs));
    const out = createWriteStream(member.abs, { mode: fileMode(header.mode) });
    files += 1;
    bytes += header.size ?? 0;
    pipeline(stream, out).then(() => next(), (error) => extract.destroy(error));
  });

  const source = createReadStream(file);
  if (/\.(tbz2?|bz2)$/i.test(file)) await pipeline(source, unbzip2(), extract);
  else if (/\.(tgz|gz)$/i.test(file)) await pipeline(source, zlib.createGunzip(), extract);
  else await pipeline(source, extract);

  // Links may point at links (liblto_plugin.so -> .so.0 -> .so.0.0.0): copy until nothing is left to do.
  let pending = links;
  while (pending.length > 0) {
    const waiting = [];
    for (const link of pending) {
      if (!existsSync(link.from)) {
        waiting.push(link);
        continue;
      }
      ensureDir(path.dirname(link.to));
      copyFileSync(link.from, link.to);
      chmodSync(link.to, statSync(link.from).mode & 0o777);
      files += 1;
      bytes += statSync(link.to).size;
    }
    if (waiting.length === pending.length) break; // targets that were filtered out
    pending = waiting;
  }
  return { files, bytes };
}

/** Owner-writable, and executable for everyone exactly when the archive says it is executable. */
function fileMode(mode) {
  return (mode ?? 0o644) & 0o111 ? 0o755 : 0o644;
}

/** True when `target` is `root` or lies beneath it (both already absolute). */
export function isInside(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Write the regular files `entries` (paths relative to `root`, forward
 * slashes) into a gzipped tar. Entries are stored in the order given with a
 * fixed date, so the same tree always packs to the same bytes.
 *
 * @param {string} root
 * @param {string[]} entries
 * @param {string} outFile
 * @returns {Promise<{ files: number, bytes: number }>} what went in, unpacked
 */
export async function packTarGz(root, entries, outFile) {
  mkdirSync(path.dirname(outFile), { recursive: true });
  const pack = tar.pack();
  const written = pipeline(pack, zlib.createGzip({ level: 9 }), createWriteStream(outFile));
  let bytes = 0;
  for (const rel of entries) {
    const abs = path.join(root, ...rel.split('/'));
    const stat = statSync(abs);
    bytes += stat.size;
    await new Promise((resolve, reject) => {
      const entry = pack.entry(
        { name: rel, size: stat.size, mode: fileMode(stat.mode), mtime: new Date(0), type: 'file' },
        (error) => (error ? reject(error) : resolve()),
      );
      createReadStream(abs).on('error', reject).pipe(entry);
    });
  }
  pack.finalize();
  await written;
  return { files: entries.length, bytes };
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 as zip files use it. */
function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Unpack a .zip (Arduino libraries come as zips) into `dest`. Stored and
 * deflated members only, each checked against its CRC; `strip` and `filter`
 * work as in `untar`.
 *
 * @param {string} file
 * @param {string} dest
 * @param {{ strip?: number, filter?: (rel: string) => boolean }} [options]
 * @returns {{ files: number, bytes: number }}
 */
export function unzip(file, dest, { strip = 0, filter = () => true } = {}) {
  const zip = readFileSync(file);
  // The end-of-central-directory record sits at the very end, after an optional comment.
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error(`${path.basename(file)} is not a zip file`);
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) throw new Error(`${path.basename(file)}: zip64 is not supported`);

  let files = 0;
  let bytes = 0;
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error(`${path.basename(file)}: damaged zip directory`);
    const method = zip.readUInt16LE(at + 10);
    const crc = zip.readUInt32LE(at + 16);
    const packedSize = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const mode = zip.readUInt32LE(at + 38) >>> 16;
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extraLength + commentLength;

    if (name.endsWith('/')) continue;
    const member = memberPath(dest, name, strip);
    if (!member || !filter(member.rel)) continue;
    if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error(`${path.basename(file)}: damaged entry ${name}`);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const packed = zip.subarray(start, start + packedSize);
    let data;
    if (method === 0) data = packed;
    else if (method === 8) data = zlib.inflateRawSync(packed);
    else throw new Error(`${path.basename(file)}: ${name} uses an unsupported compression (${method})`);
    if (data.length !== size || crc32(data) !== crc) throw new Error(`${path.basename(file)}: ${name} is damaged`);
    mkdirSync(path.dirname(member.abs), { recursive: true });
    writeFileSync(member.abs, data, { mode: fileMode(mode) });
    files += 1;
    bytes += data.length;
  }
  return { files, bytes };
}
