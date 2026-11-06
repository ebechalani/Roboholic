/**
 * The two checks that stand between a sketch and the server's files.
 *
 * A sketch is untrusted C++, and C++ has two ways of pulling a file into a
 * program: the preprocessor (`#include` in all its spellings) and the
 * assembler (`.incbin`, `.include`, reached through `asm("...")` or through
 * any attribute whose string ends up in the assembly, such as a section
 * name). The first is answered before compiling, the second after:
 *
 *  - `outsideIncludes` reads the dependency list of a `-M` pass, which names
 *    every file the preprocessor opened, however the include was spelled,
 *    and reports the ones outside the toolchain, the core, the libraries and
 *    the job's own directory. The job is refused before anything is compiled.
 *
 *  - `bannedDirective` reads the assembly the compiler actually handed to the
 *    assembler (kept with -save-temps) and reports any directive that reads
 *    a file or can spell one out of pieces. The HEX is only returned when
 *    every assembly file of the job is clean, so a file that did get read
 *    never leaves the server. Assembler messages are never returned either
 *    (see messages.js), because `.include` quotes what it read.
 *
 * Both checks work on what the tools did, not on the sketch text: there is
 * no C++ to parse and so no spelling to miss.
 */
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { isInside } from './archive.js';

/**
 * The prerequisites of the Make rule `gcc -M` writes, in the order the
 * preprocessor first opened them. Understands the escapes gcc uses (a
 * backslash before a space, `$$`, `\#`) and leaves the backslashes of
 * Windows paths alone.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function parseDeps(text) {
  const joined = text.replace(/\\\r?\n/g, ' ');
  const colon = joined.search(/:(\s|$)/);
  const body = colon < 0 ? '' : joined.slice(colon + 1);
  const files = [];
  let current = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '\\') {
      let run = 1;
      while (body[i + run] === '\\') run++;
      const next = body[i + run];
      if (next === ' ' || next === '\t') {
        // n backslashes before a blank: pairs are literal, an odd one escapes the blank.
        current += '\\'.repeat(Math.floor(run / 2));
        if (run % 2 === 1) {
          current += next;
          i += run;
        } else {
          i += run - 1;
        }
      } else if (next === '#' && run === 1) {
        current += '#';
        i += 1;
      } else {
        current += '\\'.repeat(run);
        i += run - 1;
      }
    } else if (ch === '$' && body[i + 1] === '$') {
      current += '$';
      i += 1;
    } else if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      if (current) files.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current) files.push(current);
  return files;
}

/** The real location of a path: links and `..` resolved, as the file system sees it. */
export function realPath(file) {
  try {
    return realpathSync.native(file);
  } catch {
    return path.resolve(file);
  }
}

/**
 * The files of a dependency list that lie outside every allowed directory.
 * Paths are compared after resolving links, so a link inside an allowed
 * directory that points out of it does not pass.
 *
 * @param {string[]} files     as listed by the compiler (may be relative to `cwd`)
 * @param {string} cwd         the directory the compiler ran in
 * @param {string[]} allowed   directories a sketch may read from
 * @returns {string[]} the offending entries, as the compiler listed them
 */
export function outsideIncludes(files, cwd, allowed) {
  const roots = allowed.map(realPath);
  return files.filter((file) => {
    const real = realPath(path.resolve(cwd, file));
    return !roots.some((root) => isInside(root, real));
  });
}

/**
 * Directives that make the assembler read a file (`.incbin`, `.include`),
 * that can assemble a directive name from pieces (`.macro`, `.irp`, `.irpc`,
 * `.altmacro`) or that switch to a syntax where directives need no dot
 * (`.mri`). The assembler ignores case in directive names.
 *
 * The test is deliberately not a parser. A match is any of these words after
 * a dot that is not itself glued to the end of a longer name (`.text.macro`
 * is a section called "macro", `foo.include` a symbol): that covers every
 * place a statement can start without having to know where statements start.
 */
const BANNED_DIRECTIVE = /(?:^|[^A-Za-z0-9_.])\.(incbin|include|macro|irpc?|altmacro|mri)/i;

/** A backslash at the end of a line: nothing the compiler writes, and a way to split a word in two. */
const LINE_SPLICE = /\\\r?\n/;

/**
 * The first forbidden thing in a piece of assembly, or null when it is clean.
 *
 * @param {string} assembly  the text of a .s file, read as latin1
 * @returns {string | null}  e.g. ".incbin"
 */
export function bannedDirective(assembly) {
  const hit = BANNED_DIRECTIVE.exec(assembly);
  if (hit) return `.${hit[1].toLowerCase()}`;
  if (LINE_SPLICE.test(assembly)) return 'a line ending in a backslash';
  return null;
}

/** The only line shapes of an object that holds nothing but link-time-optimisation data. */
const SLIM_LTO_LINES = [
  /^$/,
  /^\t\.file\t"[^"\\]*"$/,
  /^__[A-Za-z_]+__ = (?:0x[0-9a-f]+|[0-9]+)$/,
  /^\t\.section\t\.gnu\.lto_[A-Za-z0-9_.]*,"[a-z]*",@progbits$/,
  /^\t\.(?:string|ascii)\t"(?:[^"\\]|\\[0-7]{1,3}|\\[btnfr"\\])*"$/,
  /^\t\.text$/,
  /^\t\.comm\t__gnu_lto_(?:v1|slim),1,1$/,
  /^\t\.ident\t"GCC: \(GNU\) [0-9.]+"$/,
];

/**
 * True when every line of `assembly` is one of the complete, harmless
 * statements gcc writes for a "slim" LTO object: section switches and the
 * compressed data as strings. Such a file contains no text of the sketch's
 * making, so its strings need not be searched for directive names - which
 * matters because compressed data spells out any short word sooner or later.
 * One line of any other shape and the whole file is searched instead.
 *
 * @param {string} assembly
 * @returns {boolean}
 */
export function isSlimLtoAssembly(assembly) {
  return assembly.split(/\r?\n/).every((line) => SLIM_LTO_LINES.some((shape) => shape.test(line)));
}

/**
 * Check one assembly file of a job.
 *
 * @param {string} assembly
 * @returns {string | null} what is forbidden in it, or null
 */
export function checkAssembly(assembly) {
  return isSlimLtoAssembly(assembly) ? null : bannedDirective(assembly);
}
