/**
 * Turning what the compiler printed into what a student sees.
 *
 * Two things happen here. Messages are parsed into `{ line, column, message }`
 * for the editor, with lines that refer to the sketch as the student wrote it
 * (the `#line` directives from ino.js make the compiler count that way). And
 * the raw text is filtered: only lines that are recognisably the compiler's or
 * the linker's own, about a file the sketch was allowed to read, are passed
 * on, with the server's paths taken out. Assembler messages are dropped
 * altogether, because the assembler quotes the files it is made to read.
 */
import path from 'node:path';
import { isInside } from './archive.js';

/** `file:line:column: kind: text` - a compiler diagnostic. */
const DIAGNOSTIC = /^(.+?):(\d+):(?:(\d+):)? (fatal error|error|warning|note): (.*)$/;
/** `file:line: Error: text` - the assembler's spelling, capitalised and without a column. */
const ASSEMBLER = /^(?:.+?:(?:\d+:)? (?:Error|Warning|Fatal error|Info): |.+: Assembler messages:$|Assembler messages:$)/;
/** `In file included from file:line:column,` and its continuation lines. */
const INCLUDED_FROM = /^(In file included from|\s+from) (.+?):(\d+)(?::(\d+))?([,:])$/;
/** `file: In function 'x':`, `file: At global scope:` and the like. */
const CONTEXT = /^(.+?): ((?:In|At) .*:)$/;
/** `file:line:column:   required from here` and other located lines without a kind. */
const LOCATED = /^(.+?):(\d+):(?:(\d+):)?\s+(\S.*)$/;
/** `file:line: undefined reference to ...` or `object:(.text+0x10): ...` from the linker. */
const LINKER = /^(.+?):(?:(\d+)|\([^)]*\)): (undefined reference to .*|multiple definition of .*|first defined here)$/;
/** Lines without a file that are safe to show. */
const PLAIN = [/^compilation terminated\.$/, /^collect2(?:\.exe)?: error: ld returned \d+ exit status$/];

/**
 * @typedef {object} MessageContext
 * @property {string} jobDir                              the job's directory
 * @property {{ dir: string, label: string }[]} roots     directories a sketch may read, and how to call them
 * @property {string} [sketchName]                        the name used in #line directives
 * @property {string[]} [headers]                         headers of the libraries on offer, for the missing-file hint
 */

/**
 * The name to show for a file the compiler mentioned: `sketch.ino` for the
 * sketch, a short library-relative name for a file under an allowed
 * directory, and null for anything else (the line is then dropped).
 */
function displayName(file, { jobDir, roots, sketchName = 'sketch.ino' }) {
  if (file === sketchName || file === `${sketchName}.cpp`) return sketchName;
  if (file === '<artificial>' || file === '<built-in>' || file === '<command-line>') return null;
  const resolved = path.resolve(jobDir, file);
  if (isInside(jobDir, resolved)) {
    const base = path.basename(resolved);
    return base === sketchName || base === `${sketchName}.cpp` ? sketchName : null;
  }
  for (const { dir, label } of roots) {
    if (isInside(dir, resolved)) {
      const rel = path.relative(dir, resolved).replace(/\\/g, '/');
      return label ? `${label}/${rel}` : rel;
    }
  }
  return null;
}

/** gcc quotes with ' and `; show one kind. */
const tidy = (text) => text.replace(/`/g, "'");

/** What to say for the linker's "undefined reference". */
function undefinedReference(symbol) {
  if (symbol === 'setup' || symbol === 'loop') {
    return `The sketch has no ${symbol}() function. Every sketch needs both setup() and loop().`;
  }
  return `'${symbol}' is used but never defined. Check the spelling, or write the function.`;
}

/**
 * Parse compiler, linker and assembler output.
 *
 * @param {string} text
 * @param {MessageContext} context
 * @returns {{ errors: { line: number | null, column: number | null, message: string }[], output: string, hidden: boolean, assembler: boolean }}
 *   `hidden` is true when lines about files outside the allowed directories
 *   were dropped, `assembler` when the assembler complained.
 */
export function parseMessages(text, context) {
  const sketchName = context.sketchName ?? 'sketch.ino';
  const errors = [];
  const output = [];
  let hidden = false;
  let assembler = false;
  /** The sketch line of the innermost `#include` chain that leads to the next diagnostic. */
  let includedAt = null;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    if (line === '') continue;

    if (ASSEMBLER.test(line)) {
      assembler = true;
      continue;
    }

    let m = INCLUDED_FROM.exec(line);
    if (m) {
      const name = displayName(m[2], context);
      if (name === null) {
        hidden = true;
        continue;
      }
      if (name === sketchName) includedAt = Number(m[3]);
      output.push(`${m[1]} ${name}:${m[3]}${m[5]}`);
      continue;
    }

    m = DIAGNOSTIC.exec(line);
    if (m) {
      const [, file, lineNo, column, kind, message] = m;
      const name = displayName(file, context);
      if (name === null) {
        hidden = true;
        includedAt = null;
        continue;
      }
      const where = `${name}:${lineNo}${column ? `:${column}` : ''}`;
      output.push(`${where}: ${kind}: ${tidy(message)}`);
      if (kind === 'error' || kind === 'fatal error') {
        const inSketch = name === sketchName;
        errors.push({
          line: inSketch ? Number(lineNo) : includedAt,
          column: inSketch && column ? Number(column) : null,
          message: inSketch ? explain(tidy(message), context) : `${tidy(message)} (in ${name}, line ${lineNo})`,
        });
      }
      if (kind !== 'note') includedAt = null;
      continue;
    }

    m = LINKER.exec(line);
    if (m) {
      const [, file, lineNo, message] = m;
      const name = displayName(file, context);
      const inSketch = name === sketchName && lineNo !== undefined;
      output.push(`${inSketch ? `${name}:${lineNo}: ` : ''}${tidy(message)}`);
      const undefinedSymbol = /^undefined reference to [`'](.+)'$/.exec(message);
      if (undefinedSymbol) {
        const message2 = undefinedReference(undefinedSymbol[1]);
        if (!errors.some((error) => error.message === message2)) {
          errors.push({ line: inSketch ? Number(lineNo) : null, column: null, message: message2 });
        }
      } else if (message.startsWith('multiple definition')) {
        errors.push({ line: inSketch ? Number(lineNo) : null, column: null, message: tidy(message) });
      }
      continue;
    }

    m = CONTEXT.exec(line);
    if (m) {
      const name = displayName(m[1], context);
      // The linker names its temporary objects here; the function name is the useful part.
      output.push(name ? `${name}: ${tidy(m[2])}` : tidy(m[2]));
      continue;
    }

    m = LOCATED.exec(line);
    if (m) {
      const name = displayName(m[1], context);
      if (name === null) {
        hidden = true;
        continue;
      }
      output.push(`${name}:${m[2]}${m[3] ? `:${m[3]}` : ''}:   ${tidy(m[4])}`);
      continue;
    }

    if (PLAIN.some((shape) => shape.test(line))) {
      output.push(line.replace('collect2.exe', 'collect2'));
      continue;
    }
    hidden = true;
  }

  return { errors, output: output.join('\n'), hidden, assembler };
}

/** A kinder wording for the handful of messages a beginner meets most. */
function explain(message, { headers = [] }) {
  const missing = /^(.+): No such file or directory$/.exec(message);
  if (missing) {
    const known = headers.length ? ` The libraries you can use here: ${headers.join(', ')}.` : '';
    return `${missing[1]} was not found. Check the spelling of the #include.${known}`;
  }
  return message;
}

/**
 * Cut text to `limit` characters on a line boundary, saying so when it was cut.
 *
 * @param {string} text
 * @param {number} limit
 * @returns {string}
 */
export function clip(text, limit) {
  if (text.length <= limit) return text;
  const cut = text.lastIndexOf('\n', limit);
  return `${text.slice(0, cut > 0 ? cut : limit)}\n... (more messages not shown)`;
}
