/**
 * The service's settings: `config.json` (who may call, the limits, which
 * toolchain and core) and `libraries.json` (the pinned libraries).
 *
 * Both are plain JSON so that a pin or a limit can be changed without
 * touching code. Nothing here is secret, and nothing is read from the
 * environment: a setting that could be flipped by an environment variable
 * could be flipped by whoever gets one set.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Literal `new URL(...)` paths, so Vercel's file tracing packages both files with the functions.
const read = (url) => JSON.parse(readFileSync(url, 'utf8'));

/** The contents of config.json. */
export const config = read(new URL('../config.json', import.meta.url));

/** The pinned libraries, in the order libraries.json lists them. */
export const pinnedLibraries = read(new URL('../libraries.json', import.meta.url)).libraries;

/** Absolute path of the `compiler/` directory. */
export const serviceDir = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]+$/, '');

/** The board a request may ask for, or null. */
export function boardFor(id) {
  return Object.prototype.hasOwnProperty.call(config.boards, id) ? { id, ...config.boards[id] } : null;
}
