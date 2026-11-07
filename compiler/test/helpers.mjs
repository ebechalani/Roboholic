// Shared by the tests that compile: the toolchain of this machine, the corpus, and hex comparison.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { serviceDir } from '../lib/config.js';
import { getToolchain, rootFor, toolchainMode } from '../lib/toolchain.js';

/**
 * The toolchain, or a reason why it is not there. Tests that compile skip
 * with that reason rather than fail on a machine without one; the reason
 * says how to get it, and the test report shows every skip.
 */
export async function toolchainOrReason() {
  try {
    return { toolchain: await getToolchain() };
  } catch (error) {
    const how =
      toolchainMode() === 'local'
        ? 'run: node scripts/prepare.mjs --local'
        : 'run: node scripts/prepare.mjs (it builds the bundle the service unpacks)';
    return { reason: `no ${toolchainMode()} toolchain at ${rootFor()} (${error.message}); ${how}` };
  }
}

/** Intel HEX records, line endings aside (git checks text files out with CRLF on Windows). */
export const hexRecords = (text) => text.split(/\r?\n/).filter(Boolean);

/** The corpus: every sketch in test/fixtures/corpus with the oracle's hex, plus the lab's blink-serial fixture. */
export function corpus() {
  const dir = path.join(serviceDir, 'test', 'fixtures', 'corpus');
  const sketches = readdirSync(dir)
    .filter((name) => name.endsWith('.ino'))
    .sort()
    .map((name) => {
      const base = name.slice(0, -4);
      return { name: base, ino: readFileSync(path.join(dir, name), 'utf8'), hex: readFileSync(path.join(dir, `${base}.hex`), 'latin1') };
    });
  const fixtures = path.join(path.dirname(serviceDir), 'tests', 'arduino-lab', 'fixtures');
  sketches.push({
    name: 'blink-serial',
    ino: readFileSync(path.join(fixtures, 'blink-serial.ino'), 'utf8'),
    hex: readFileSync(path.join(fixtures, 'blink-serial.hex'), 'latin1'),
  });
  return sketches;
}
