/**
 * .ino -> .cpp, the way the Arduino IDE does it.
 *
 * The IDE (arduino-cli 1.4.1) does not parse C++. It runs the sketch through
 * the compiler's preprocessor (`avr-g++ -E -CC`), keeps the lines that came
 * from the sketch, runs Arduino's ctags 5.8 over them, and turns the tags
 * that look like functions into prototypes, which it inserts in front of the
 * first function. All three tools have habits a "proper" parser would not
 * have (a function after a `using` line gets no prototype; a PGM_P parameter
 * hides a function from ctags; a return type on its own line moves the
 * prototype one line up), and students see the result of those habits in the
 * IDE. So this file does not try to be clever: it follows the same three
 * steps with the same rules.
 *
 *   1. preprocess()   what `avr-g++ -E -CC` prints for the sketch's own lines
 *   2. findTags()     Arduino's ctags 5.8 (its C++ parser, ported)
 *   3. prototypes()   arduino-cli's reading of those tags
 *
 * What cannot be reproduced here is the inside of library headers. The
 * preprocessor knows every macro Arduino.h brings in (the table at the end of
 * this file), but not those of Servo.h or DHT.h, and it cannot tell whether a
 * header exists: a sketch that uses a library's macro in a declaration, or
 * includes a header the IDE would not find, can come out differently. (When
 * the sketch includes Arduino.h itself, its macros are taken to arrive with
 * the first #include, whichever header that is.) The text of #pragma lines in
 * the preprocessed output is not always GCC's either, but ctags skips them.
 */

// ───────────────────────── 1. preprocessor ─────────────────────────
//
// The parts of GCC 7's cpplib and of its -E printer (c-ppoutput.c) that decide
// what ctags gets to read: directives, macro expansion, and where the printer
// breaks lines and writes line markers. Names follow cpplib's where it has one.

/** Raised where the compiler's preprocessor reports an error: the IDE then adds no prototypes. */
class PreprocessError extends Error {}

function fail(message) {
  throw new PreprocessError(message);
}

// Token types (cpplib: enum cpp_ttype, folded to what the output depends on).
const NAME = 1;
const NUMBER = 2;
const CHAR = 3;
const STRING = 4;
const HEADER = 5;
const OTHER = 6;
const COMMENT = 7;
const OP = 8;
const PADDING = 9;
const END = 10;
const ARG = 11;

// Token flags (cpplib).
const PREV_WHITE = 1;
const BOL = 2;
const NO_EXPAND = 4;
const PASTE_LEFT = 8;
const STRINGIFY = 16;
const DIGRAPH = 32;
const NAMED_OP = 64;

// Where a token was spelled. The printer starts a new line, with a line
// marker, whenever the tokens switch between system headers and the rest;
// the compiler's predefined macros count as neither.
const IN_SKETCH = 0;
const IN_CORE = 1;
const IN_BUILTIN = 2;
/** A system header (line markers say " 3"). */
const IN_SYSTEM = 3;
/** A system header that is C rather than C++ (" 3 4"). */
const IN_SYSTEM_C = 4;
const isSystem = (t) => t.from >= IN_SYSTEM;

/** More tokens than this out of one sketch is a macro bomb, not a sketch: give up on it. */
const TOKEN_BUDGET = 2_000_000;

/**
 * A preprocessing token. `line` and `col` are where it was spelled; `at`,
 * for a token that came out of a macro, is the macro name it came from
 * (the printer puts it there); `op` is what an operator means (`[` for `<:`).
 */
function token(type, text, flags) {
  return { type, text, flags, op: '', pre: '', ud: false, from: IN_SKETCH, line: 0, col: 0, at: null, arg: -1, source: null };
}

/** The padding cpplib leaves after an expansion and around arguments (pfile->avoid_paste). */
const AVOID_PASTE = token(PADDING, '', 0);
/** The end of a macro argument while it is expanded on its own (pfile->eof). */
const ARG_END = token(END, '', 0);

/** Padding that carries the spacing of `source` (cpplib: padding_token). */
function padding(source) {
  const t = token(PADDING, '', 0);
  t.source = source;
  return t;
}

const PUNCT4 = new Set(['%:%:']);
const PUNCT3 = new Set(['...', '<<=', '>>=', '->*']);
const PUNCT2 = new Set(['##', '<:', ':>', '<%', '%>', '%:', '::', '.*', '->', '++', '--', '<<', '>>', '<=', '>=', '==',
  '!=', '&&', '||', '*=', '/=', '%=', '+=', '-=', '&=', '^=', '|=']);
const PUNCT1 = new Set('{}[]#()<>%:;.?*+-/^&|~!=,');
const DIGRAPHS = new Map([['<:', '['], [':>', ']'], ['<%', '{'], ['%>', '}'], ['%:', '#'], ['%:%:', '##']]);
/** C++'s alternative spellings, which cpplib turns into operators. */
const NAMED_OPERATORS = new Map([['and', '&&'], ['and_eq', '&='], ['bitand', '&'], ['bitor', '|'], ['compl', '~'],
  ['not', '!'], ['not_eq', '!='], ['or', '||'], ['or_eq', '|='], ['xor', '^'], ['xor_eq', '^=']]);
/** Operators that could run into a following `=` (cpplib: up to CPP_LAST_EQ). */
const BEFORE_EQ = new Set(['=', '!', '>', '<', '+', '-', '*', '/', '%', '&', '|', '^', '>>', '<<']);

const ppIdStart = (c) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95 || c === 36;
const ppIdChar = (c) => ppIdStart(c) || (c >= 48 && c <= 57);
const ppDigit = (c) => c >= 48 && c <= 57;

/** Bytes that `raw[from..to)` takes up in UTF-8: the compiler counts columns in bytes. */
function utf8Length(raw, from, to) {
  let n = 0;
  for (let i = from; i < to; i++) {
    const c = raw.charCodeAt(i);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c >= 0xd800 && c <= 0xdbff ? (i++, 4) : 3;
  }
  return n;
}

/** A file name as a C string literal, the way GCC and arduino-cli write it. */
const quoteCpp = (s) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

/**
 * The text as cpplib reads it: every backslash-newline taken out and every
 * line end a plain \n, with the way back to the text as written, so that a
 * token's line and column come out as the compiler counts them.
 */
class Source {
  constructor(raw) {
    const n = raw.length;
    this.raw = raw;
    this.toRaw = new Int32Array(n + 1);
    this.toClean = new Int32Array(n + 1);
    this.lineStarts = [0];
    this.wide = /[^\x00-\x7f]/.test(raw);
    const parts = [];
    let k = 0;
    let run = 0;
    const flush = (end) => {
      if (end <= run) return;
      parts.push(raw.slice(run, end));
      for (let j = run; j < end; j++) {
        this.toRaw[k] = j;
        this.toClean[j] = k++;
      }
    };
    for (let i = 0; i < n; ) {
      const c = raw.charCodeAt(i);
      if (c === 10) {
        this.lineStarts.push(++i);
        continue;
      }
      if (c === 13) {
        flush(i);
        const after = raw.charCodeAt(i + 1) === 10 ? i + 2 : i + 1;
        parts.push('\n');
        this.toRaw[k] = i;
        for (let j = i; j < after; j++) this.toClean[j] = k;
        k++;
        this.lineStarts.push(after);
        i = run = after;
        continue;
      }
      if (c === 92) {
        // a line splice; GCC also allows blanks between the backslash and the line end
        let j = i + 1;
        let d = raw.charCodeAt(j);
        while (d === 32 || d === 9 || d === 12 || d === 11) d = raw.charCodeAt(++j);
        if (d === 10 || d === 13) {
          flush(i);
          const after = d === 13 && raw.charCodeAt(j + 1) === 10 ? j + 2 : j + 1;
          for (let x = i; x < after; x++) this.toClean[x] = k;
          this.lineStarts.push(after);
          i = run = after;
          continue;
        }
      }
      i++;
    }
    flush(n);
    this.toRaw[k] = n;
    this.toClean[n] = k;
    this.text = parts.join('');
  }
}

/** A `//` comment as cpplib keeps it inside a directive or a macro argument: as a C comment. */
function cComment(text) {
  const b = ('/*' + text.slice(2) + '*/').split('');
  for (let i = 2; i < b.length - 2; i++) if (b[i] === '/' && (b[i - 1] === '*' || b[i + 1] === '*')) b[i] = '|';
  return b.join('');
}

/**
 * cpplib's lexer (_cpp_lex_direct): one preprocessing token at a time. `pp`
 * holds the state that changes how it lexes: inside a directive the line end
 * is the end, while macro arguments are collected a line end counts as a
 * space, and comments are kept as tokens (that is what -CC asks for).
 */
class Lexer {
  constructor(pp, source) {
    this.pp = pp;
    this.src = source;
    this.text = source.text;
    this.q = 0;
    this.lineIdx = 0;
    this.fresh = true;
  }

  /** The physical line (0-based) of clean index `q`. Tokens come in order, so a cursor will do. */
  lineAt(q) {
    const raw = this.src.toRaw[q];
    const starts = this.src.lineStarts;
    let i = this.lineIdx;
    if (starts[i] > raw) i = 0;
    while (i + 1 < starts.length && starts[i + 1] <= raw) i++;
    this.lineIdx = i;
    return i;
  }

  locate(t, q) {
    const i = this.lineAt(q);
    const start = this.src.lineStarts[i];
    const raw = this.src.toRaw[q];
    t.line = i + 1 + this.pp.lineDelta;
    t.col = 1 + (this.src.wide ? utf8Length(this.src.raw, start, raw) : raw - start);
    return t;
  }

  /** The physical line (1-based) the lexer is on. */
  physLine() {
    return this.lineAt(Math.min(this.q, this.text.length)) + 1;
  }

  lex() {
    const s = this.text;
    const pp = this.pp;
    let flags = this.fresh ? BOL : 0;
    for (;;) {
      const q = this.q;
      if (q >= s.length) return this.locate(token(END, '', flags), s.length);
      const c = s.charCodeAt(q);
      if (c === 10) {
        if (pp.inDirective) return this.locate(token(END, '', 0), q);
        this.q++;
        this.fresh = true;
        flags = BOL | (pp.parsingArgs === 2 ? PREV_WHITE : 0);
        continue;
      }
      if (c === 32 || c === 9 || c === 12 || c === 11 || c === 0) {
        this.q++;
        flags |= PREV_WHITE;
        continue;
      }
      if (c === 47 && (s.charCodeAt(q + 1) === 42 || s.charCodeAt(q + 1) === 47)) {
        const t = this.comment(q, flags);
        if (t !== null) {
          this.fresh = false;
          return t;
        }
        flags |= PREV_WHITE;
        continue;
      }
      this.fresh = false;
      return this.read(q, flags);
    }
  }

  comment(q, flags) {
    const s = this.text;
    const pp = this.pp;
    let text;
    if (s.charCodeAt(q + 1) === 42) {
      const end = s.indexOf('*/', q + 2);
      if (end < 0) fail('unterminated comment');
      this.q = end + 2;
      if (!pp.saveComments) return null;
      text = s.slice(q, end + 2);
    } else {
      let end = s.indexOf('\n', q + 2);
      if (end < 0) end = s.length;
      this.q = end;
      if (!pp.saveComments) return null;
      text = s.slice(q, end);
      if (pp.inDirective || pp.parsingArgs) text = cComment(text);
    }
    return this.locate(token(COMMENT, text, flags), q);
  }

  read(q, flags) {
    const s = this.text;
    const c = s.charCodeAt(q);
    if (ppIdStart(c)) {
      let e = q + 1;
      while (ppIdChar(s.charCodeAt(e))) e++;
      const word = s.slice(q, e);
      const next = s.charCodeAt(e);
      if (next === 34) {
        if (word === 'L' || word === 'u' || word === 'U' || word === 'u8') return this.literal(q, e, 34, flags, word);
        if (word === 'R' || word === 'LR' || word === 'uR' || word === 'UR' || word === 'u8R') return this.rawString(q, e, flags, word.slice(0, -1));
      } else if (next === 39 && (word === 'L' || word === 'u' || word === 'U')) {
        return this.literal(q, e, 39, flags, word);
      }
      this.q = e;
      const t = this.locate(token(NAME, word, flags), q);
      const op = NAMED_OPERATORS.get(word);
      if (op !== undefined) {
        t.type = OP;
        t.op = op;
        t.flags |= NAMED_OP;
      } else if (this.pp.poisoned.has(word) && !this.pp.skipping && !this.pp.poisonOk) {
        fail(`attempt to use poisoned "${word}"`);
      }
      return t;
    }
    if (ppDigit(c) || (c === 46 && ppDigit(s.charCodeAt(q + 1)))) {
      let e = q + 1;
      for (;;) {
        const d = s.charCodeAt(e);
        if (ppIdChar(d) || d === 46) e++;
        else if ((d === 43 || d === 45) && 'eEpP'.includes(s[e - 1])) e++;
        else break;
      }
      this.q = e;
      return this.locate(token(NUMBER, s.slice(q, e), flags), q);
    }
    if (c === 34 || c === 39) return this.literal(q, q, c, flags, '');
    if (c === 60 && this.pp.angled) {
      const e = s.indexOf('>', q + 1);
      const nl = s.indexOf('\n', q + 1);
      if (e >= 0 && (nl < 0 || e < nl)) {
        this.q = e + 1;
        return this.locate(token(HEADER, s.slice(q, e + 1), flags), q);
      }
    }
    let len = 0;
    if (PUNCT4.has(s.slice(q, q + 4))) len = 4;
    else if (PUNCT3.has(s.slice(q, q + 3))) len = 3;
    else if (PUNCT2.has(s.slice(q, q + 2))) len = 2;
    else if (PUNCT1.has(s[q])) len = 1;
    if (len > 0) {
      // C++11: "<::" not followed by ':' or '>' is '<' and then '::'
      if (len === 2 && s[q] === '<' && s[q + 1] === ':' && s[q + 2] === ':' && s[q + 3] !== ':' && s[q + 3] !== '>') len = 1;
      const text = s.slice(q, q + len);
      this.q = q + len;
      const t = this.locate(token(OP, text, flags), q);
      const digraph = DIGRAPHS.get(text);
      if (digraph !== undefined) {
        t.op = digraph;
        t.flags |= DIGRAPH;
      } else {
        t.op = text;
      }
      return t;
    }
    // a stray character, kept as it is
    const width = c >= 0xd800 && c <= 0xdbff && q + 1 < s.length ? 2 : 1;
    this.q = q + width;
    return this.locate(token(OTHER, s.slice(q, q + width), flags), q);
  }

  /** A string or character literal from `q` (prefix included); `open` is its opening quote. */
  literal(q, open, quote, flags, prefix) {
    const s = this.text;
    let e = open + 1;
    let type = quote === 34 ? STRING : CHAR;
    for (;;) {
      const d = s.charCodeAt(e);
      if (Number.isNaN(d) || d === 10) {
        // no closing quote: the rest of the line is one stray token
        type = OTHER;
        break;
      }
      e++;
      if (d === 92 && !this.pp.angled && s.charCodeAt(e) !== 10) e++;
      else if (d === quote) break;
    }
    let ud = false;
    if (type !== OTHER) [e, ud] = this.suffix(e);
    this.q = e;
    const t = this.locate(token(type, s.slice(q, e), flags), q);
    t.pre = prefix;
    t.ud = ud;
    return t;
  }

  /** A C++11 user-defined literal suffix, unless it is a macro (as in "%"PRIu8). */
  suffix(e) {
    const s = this.text;
    const d = s.charCodeAt(e);
    if (!ppIdStart(d)) return [e, false];
    let f = e + 1;
    while (ppIdChar(s.charCodeAt(f))) f++;
    if (d !== 95 && this.pp.macros.has(s.slice(e, f))) return [e, false];
    return [f, true];
  }

  /** R"delim( ... )delim": the body is read from the text as written, line splices and all. */
  rawString(q, open, flags, prefix) {
    const s = this.text;
    let d = open + 1;
    while (d < s.length && s[d] !== '(') {
      if (' )\\\t\v\f\n'.includes(s[d])) fail('invalid character in raw string delimiter');
      d++;
    }
    if (d >= s.length) fail('unterminated raw string');
    if (d - open - 1 > 16) fail('raw string delimiter longer than 16 characters');
    const close = ')' + s.slice(open + 1, d) + '"';
    const src = this.src;
    const bodyStart = src.toRaw[d] + 1;
    const end = src.raw.indexOf(close, bodyStart);
    if (end < 0) fail('unterminated raw string');
    const after = end + close.length;
    const text = s.slice(q, d + 1) + src.raw.slice(bodyStart, after).replace(/\r\n?/g, '\n');
    const [e, ud] = this.suffix(src.toClean[after]);
    this.q = e;
    const t = this.locate(token(STRING, text + s.slice(src.toClean[after], e), flags), q);
    t.pre = prefix;
    t.ud = ud;
    return t;
  }
}

/** What would let two tokens printed side by side lex as one (cpplib: cpp_avoid_paste). */
function wouldPaste(t1, t2) {
  const aName = t1.type === NAME || (t1.flags & NAMED_OP) !== 0;
  const bName = t2.type === NAME || (t2.flags & NAMED_OP) !== 0;
  const c = t2.type === OP && !(t2.flags & NAMED_OP) ? t2.text[0] : '';
  const plainChar = (t) => t.type === CHAR && t.pre === '' && !t.ud;
  const plainString = (t) => t.type === STRING && t.pre === '' && !t.ud;
  if (aName) return bName || plainChar(t2) || plainString(t2);
  if (t1.type === OP) {
    const a = t1.op;
    if (BEFORE_EQ.has(a) && c === '=') return true;
    switch (a) {
      case '>': return c === '>';
      case '<': return c === '<' || c === '%' || c === ':';
      case '+': return c === '+';
      case '-': return c === '-' || c === '>';
      case '/': return c === '/' || c === '*';
      case '%': return c === ':' || c === '%';
      case '&': return c === '&';
      case '|': return c === '|';
      case ':': return c === ':' || c === '>';
      case '->': return c === '*';
      case '.': return c === '.' || c === '%' || t2.type === NUMBER;
      case '#': return c === '#' || c === '%';
      default: return false;
    }
  }
  if (t1.type === NUMBER) return t2.type === NUMBER || bName || plainChar(t2) || c === '.' || c === '+' || c === '-';
  if (t1.type === OTHER) return t1.text[0] === '\\' && bName;
  if (t1.type === STRING && !t1.ud) {
    const literal = t2.type === NUMBER || t2.type === CHAR || t2.type === STRING || t2.type === HEADER || t2.type === OTHER || t2.type === COMMENT;
    return bName || (literal && ppIdStart(t2.text.charCodeAt(0)));
  }
  return false;
}

const SYSTEM_HEADERS = new Set(['alloca.h', 'assert.h', 'ctype.h', 'errno.h', 'fenv.h', 'float.h', 'inttypes.h', 'iso646.h',
  'limits.h', 'locale.h', 'math.h', 'setjmp.h', 'signal.h', 'stdalign.h', 'stdarg.h', 'stdatomic.h', 'stdbool.h', 'stddef.h',
  'stdfix.h', 'stdint.h', 'stdint-gcc.h', 'stdio.h', 'stdlib.h', 'stdnoreturn.h', 'string.h', 'strings.h', 'time.h', 'unwind.h',
  'varargs.h']);

/** Whether a header is found among the compiler's own (system) headers rather than the core's or a library's. */
function isSystemHeader(name) {
  const file = name.slice(1, -1);
  return SYSTEM_HEADERS.has(file) || /^(avr|util|compat|sys)\//.test(file);
}

/** Headers __has_include can see: the compiler's, the core's, and the libraries the compile service has. */
const KNOWN_HEADERS = new Set(['Arduino.h', 'binary.h', 'Client.h', 'HardwareSerial.h', 'IPAddress.h', 'new.h', 'new',
  'PluggableUSB.h', 'Print.h', 'Printable.h', 'Server.h', 'Stream.h', 'Udp.h', 'USBAPI.h', 'USBCore.h', 'USBDesc.h',
  'WCharacter.h', 'wiring_private.h', 'WString.h', 'pins_arduino.h', 'Wire.h', 'EEPROM.h', 'SPI.h', 'SoftwareSerial.h', 'HID.h',
  'Servo.h', 'LiquidCrystal.h', 'LiquidCrystal_I2C.h', 'DHT.h', 'DHT_U.h', 'Adafruit_Sensor.h', 'Adafruit_NeoPixel.h', 'NewPing.h']);

const DIRECTIVES = new Set(['define', 'undef', 'include', 'include_next', 'import', 'if', 'ifdef', 'ifndef', 'elif', 'else',
  'endif', 'line', 'error', 'warning', 'pragma', 'ident', 'sccs', 'assert', 'unassert']);
const CONDITIONALS = new Set(['if', 'ifdef', 'ifndef', 'elif', 'else', 'endif']);
/** Pragmas cpplib carries out itself; it prints nothing for them but the line's indentation. */
const INTERNAL_PRAGMAS = new Set(['once', 'push_macro', 'pop_macro']);
const INTERNAL_GCC_PRAGMAS = new Set(['poison', 'system_header', 'dependency', 'warning', 'error']);

const isOp = (t, op) => t.type === OP && t.op === op;

/**
 * One run of the preprocessor over a piece of text: directives, macro
 * expansion and the -E printer. The printer writes only what arduino-cli
 * keeps of the output: the sketch's own lines, with their line markers.
 */
class Preprocessor {
  /**
   * @param {string} text
   * @param {Map<string, object>} macros  defined at the start; changed in place
   * @param {{fileName?: string, from?: number, later?: Map<string, object> | null}} options
   *   `from` is where #defines made here count as spelled; `later` are macros
   *   that arrive with the first #include (Arduino.h, when the sketch includes it itself)
   */
  constructor(text, macros, options = {}) {
    this.macros = macros;
    this.defineFrom = options.from ?? IN_SKETCH;
    this.fileName = options.fileName ?? 'sketch.ino';
    this.quotedFile = quoteCpp(this.fileName);
    this.later = options.later ?? null;
    // what the lexer looks at
    this.inDirective = false;
    this.parsingArgs = 0;
    this.saveComments = true;
    this.angled = false;
    this.skipping = false;
    this.poisoned = new Set();
    this.poisonOk = false;
    this.lineDelta = 0;
    this.src = new Source(text);
    this.lexer = new Lexer(this, this.src);
    // macro expansion
    this.ctx = [];
    this.lookahead = [];
    this.disabled = new Set();
    this.preventExpansion = 0;
    this.ignorePragma = false;
    this.seenEol = false;
    this.ifStack = [];
    this.pushed = new Map();
    this.counter = 0;
    this.budget = TOKEN_BUDGET;
    // the printer (c-ppoutput.c: struct print)
    this.out = [];
    this.inSketch = true;
    this.srcLine = 1;
    this.printed = false;
    this.prev = null;
    this.printSource = null;
    this.prevSys = false;
  }

  /** Preprocess the whole text and return what the printer wrote. */
  run() {
    this.emit(`# 1 ${this.quotedFile}\n`);
    this.scan();
    if (this.ifStack.length > 0) fail(`unterminated #${this.ifStack[this.ifStack.length - 1].kind}`);
    // GCC ends the output with an empty line
    this.emit(this.printed ? '\n\n' : '\n');
    return this.out.join('');
  }

  emit(s) {
    if (this.inSketch) this.out.push(s);
  }

  // ── the printer (c-ppoutput.c) ──

  /** scan_translation_unit: print every token, with the spacing and line breaks GCC gives it. */
  scan() {
    let avoidPaste = false;
    let markerEmitted = false;
    for (;;) {
      const tok = this.getToken();
      if (tok.type === PADDING) {
        avoidPaste = true;
        if (this.printSource === null || (!(this.printSource.flags & PREV_WHITE) && tok.source === null)) this.printSource = tok.source;
        continue;
      }
      if (tok.type === END) break;
      const at = tok.at ?? tok;
      if (avoidPaste) {
        if (this.printSource === null) this.printSource = tok;
        if (at.line !== this.srcLine) {
          markerEmitted = this.lineChange(tok, at);
          this.emit(' ');
          this.printed = true;
        } else if ((this.printSource.flags & PREV_WHITE) || (this.prev !== null && wouldPaste(this.prev, tok)) ||
            (this.prev === null && isOp(tok, '#'))) {
          this.emit(' ');
          this.printed = true;
        }
      } else if (tok.flags & PREV_WHITE) {
        if (at.line !== this.srcLine) markerEmitted = this.lineChange(tok, at);
        this.emit(' ');
        this.printed = true;
      }
      avoidPaste = false;
      this.printSource = null;
      this.prev = tok;
      const sys = isSystem(tok);
      if (!markerEmitted && this.prevSys !== sys && tok.from !== IN_BUILTIN) {
        // the tokens switch between a system header and the rest
        this.lineChange(tok, at);
        this.prevSys = sys;
      }
      this.emit(tok.text);
      markerEmitted = false;
      this.printed = true;
      if (tok.type === COMMENT || tok.type === STRING) this.accountForNewlines(tok.text);
    }
  }

  accountForNewlines(text) {
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) this.srcLine++;
  }

  /** do_line_change: end the line, catch up to `at`'s line, and indent to its column. */
  lineChange(tok, at) {
    const marker = this.maybePrintLine(at.line, tok.from);
    this.prev = null;
    this.printSource = null;
    if (at.col > 2) this.emit(' '.repeat(at.col - 2));
    this.printed = true;
    return marker;
  }

  /** maybe_print_line: go to `line` with blank lines, or with a marker when that is far; `from` tells its flags. */
  maybePrintLine(line, from) {
    if (this.printed) {
      this.emit('\n');
      this.srcLine++;
      this.printed = false;
    }
    if (line >= this.srcLine && line < this.srcLine + 8) {
      while (line > this.srcLine) {
        this.emit('\n');
        this.srcLine++;
      }
      return false;
    }
    return this.printLine(line, '', from);
  }

  /** print_line: a line marker. */
  printLine(line, flags, from) {
    if (this.printed) this.emit('\n');
    this.printed = false;
    this.srcLine = line;
    const sys = from === IN_SYSTEM ? ' 3' : from === IN_SYSTEM_C ? ' 3 4' : '';
    this.emit(`# ${line === 0 ? 1 : line} ${this.quotedFile}${flags}${sys}\n`);
    return true;
  }

  // ── tokens from the file (_cpp_lex_token) ──

  lexToken() {
    for (;;) {
      const tok = this.lookahead.length > 0 ? this.lookahead.pop() : this.lexer.lex();
      if (tok.flags & BOL) {
        if (isOp(tok, '#') && this.parsingArgs !== 1) {
          this.directive();
          continue;
        }
        if (!this.skipping && this.parsingArgs === 0 && tok.type !== END) this.lineChange(tok, tok);
      }
      if (this.inDirective) {
        if (tok.type === END) this.seenEol = true;
        return tok;
      }
      if (!this.skipping || tok.type === END) return tok;
    }
  }

  /** _cpp_backup_tokens for one token. */
  backup(tok) {
    if (this.ctx.length === 0) this.lookahead.push(tok);
    else this.ctx[this.ctx.length - 1].i--;
  }

  // ── macro expansion (macro.c) ──

  /** cpp_get_token: the next token with macros expanded, padding included. */
  getToken() {
    for (;;) {
      let tok;
      const ctx = this.ctx[this.ctx.length - 1];
      if (ctx === undefined) {
        tok = this.lexToken();
      } else if (ctx.i < ctx.tokens.length) {
        tok = ctx.tokens[ctx.i++];
        if (tok.flags & PASTE_LEFT) {
          this.pasteAll(tok);
          if (this.inDirective) continue;
          return padding(tok);
        }
      } else {
        this.popContext();
        if (this.inDirective) continue;
        return AVOID_PASTE;
      }
      if (tok.type !== NAME || (tok.flags & NO_EXPAND)) return tok;
      const macro = this.macros.get(tok.text);
      if (macro === undefined) return tok;
      if (this.disabled.has(macro)) {
        tok.flags |= NO_EXPAND;
        return tok;
      }
      if (this.preventExpansion > 0) return tok;
      const entered = this.enterMacro(macro, tok);
      if (entered === 0) return tok;
      if (this.inDirective || entered === 2) continue;
      return padding(tok);
    }
  }

  getTokenNoPadding() {
    for (;;) {
      const tok = this.getToken();
      if (tok.type !== PADDING) return tok;
    }
  }

  pushContext(macro, tokens) {
    this.budget -= tokens.length;
    if (this.budget < 0) throw new RangeError('too many tokens');
    this.ctx.push({ macro, tokens, i: 0 });
  }

  popContext() {
    const ctx = this.ctx.pop();
    const below = this.ctx[this.ctx.length - 1];
    if (ctx.macro !== null && (below === undefined || below.macro !== ctx.macro)) this.disabled.delete(ctx.macro);
  }

  /**
   * enter_macro_context: start expanding `macro` named by `name`. 0 when it is
   * not invoked after all (a function-like macro without '('), 1 when its
   * tokens are next, 2 when it has been dealt with and printed nothing (_Pragma).
   */
  enterMacro(macro, name) {
    const point = name.at ?? name;
    if (macro.special) return this.builtin(macro, point);
    let tokens;
    if (macro.funLike) {
      this.preventExpansion++;
      this.parsingArgs = 1;
      const args = this.funlikeInvocation(macro);
      this.parsingArgs = 0;
      this.preventExpansion--;
      if (args === null) return 0;
      tokens = macro.params.length > 0 ? this.replaceArgs(macro, args, point) : macro.tokens.map((t) => ({ ...t, at: point }));
    } else {
      tokens = macro.tokens.map((t) => ({ ...t, at: point }));
    }
    this.disabled.add(macro);
    this.pushContext(macro, tokens);
    return 1;
  }

  /** funlike_invocation_p: is the name followed by '('? If so, collect the arguments. */
  funlikeInvocation(macro) {
    let pad = null;
    let tok;
    for (;;) {
      tok = this.getToken();
      if (tok.type !== PADDING) break;
      if (pad === null || tok.source === null) pad = tok;
    }
    if (isOp(tok, '(')) {
      this.parsingArgs = 2;
      return this.collectArgs(macro);
    }
    // not an invocation: put the token back (a line end of the file or of a directive stays where it is)
    if (tok.type !== END || tok === ARG_END) {
      this.backup(tok);
      if (pad !== null) this.pushContext(null, [pad]);
    }
    return null;
  }

  collectArgs(macro) {
    const nparams = macro.params.length;
    const args = [];
    let tok;
    do {
      let depth = 0;
      const arg = { tokens: [], expanded: null, stringified: null, omitted: false };
      args.push(arg);
      for (;;) {
        tok = this.getToken();
        if (tok.type === PADDING) {
          if (arg.tokens.length === 0) continue;
        } else if (isOp(tok, '(')) {
          depth++;
        } else if (isOp(tok, ')')) {
          if (depth-- === 0) break;
        } else if (isOp(tok, ',')) {
          if (depth === 0 && !(macro.variadic && args.length === nparams)) break;
        } else if (tok.type === END || (isOp(tok, '#') && (tok.flags & BOL))) {
          break;
        }
        arg.tokens.push(tok);
      }
      while (arg.tokens.length > 0 && arg.tokens[arg.tokens.length - 1].type === PADDING) arg.tokens.pop();
    } while (!isOp(tok, ')') && tok.type !== END);
    if (tok.type === END) fail(`unterminated argument list invoking macro "${macro.name}"`);
    let argc = args.length;
    if (argc === 1 && nparams === 0 && args[0].tokens.length === 0) argc = 0;
    if (argc !== nparams) {
      if (argc < nparams && !(argc + 1 === nparams && macro.variadic)) fail(`macro "${macro.name}" requires ${nparams} arguments, but only ${argc} given`);
      if (argc > nparams) fail(`macro "${macro.name}" passed ${argc} arguments, but takes just ${nparams}`);
    }
    if (macro.variadic && (argc < nparams || (argc === 1 && args[0].tokens.length === 0))) {
      // GCC's ", ## __VA_ARGS__": the comma goes when the variable arguments are left out altogether
      while (args.length < nparams) args.push({ tokens: [], expanded: null, stringified: null, omitted: false });
      args[nparams - 1].omitted = true;
    }
    return args;
  }

  /** replace_args: the macro's tokens with its arguments put in. */
  replaceArgs(macro, args, point) {
    const body = macro.tokens;
    for (let i = 0; i < body.length; i++) {
      const src = body[i];
      if (src.type !== ARG) continue;
      const arg = args[src.arg];
      if (src.flags & STRINGIFY) {
        if (arg.stringified === null) arg.stringified = this.stringify(arg);
      } else if (!(src.flags & PASTE_LEFT) && !(i > 0 && (body[i - 1].flags & PASTE_LEFT))) {
        if (arg.expanded === null) this.expandArg(arg);
      }
    }
    const out = [];
    for (let i = 0; i < body.length; i++) {
      const src = body[i];
      if (src.type !== ARG) {
        out.push({ ...src, at: point });
        continue;
      }
      const arg = args[src.arg];
      const pastedOnto = i > 0 && (body[i - 1].flags & PASTE_LEFT) !== 0;
      let fix = -1;
      let from;
      if (src.flags & STRINGIFY) {
        from = [arg.stringified];
      } else if (src.flags & PASTE_LEFT) {
        from = arg.tokens;
      } else if (pastedOnto) {
        from = arg.tokens;
        if (out.length > 0) {
          const last = out.length - 1;
          if (isOp(out[last], ',') && macro.variadic && src.arg === macro.params.length - 1) {
            if (arg.omitted) out.pop();
            else fix = last;
          } else if (from.length === 0) {
            fix = last;
          }
        }
      } else {
        from = arg.expanded;
      }
      if (!this.inDirective && i > 0 && !pastedOnto) out.push(padding(src));
      if (from.length > 0) {
        for (const t of from) out.push(t.type === PADDING ? t : { ...t, at: point });
        if (src.flags & PASTE_LEFT) fix = out.length - 1;
      }
      if (!this.inDirective && !(src.flags & PASTE_LEFT)) out.push(AVOID_PASTE);
      if (fix >= 0) out[fix] = { ...out[fix], flags: (out[fix].flags & ~PASTE_LEFT) | (src.flags & PASTE_LEFT) };
    }
    return out;
  }

  /** expand_arg: an argument, macro-expanded on its own. */
  expandArg(arg) {
    if (arg.tokens.length === 0) {
      arg.expanded = [];
      return;
    }
    const saved = this.ignorePragma;
    this.ignorePragma = true;
    this.pushContext(null, [...arg.tokens, ARG_END]);
    const out = [];
    for (;;) {
      const t = this.getToken();
      if (t.type === END) break;
      out.push(t);
    }
    this.popContext();
    this.ignorePragma = saved;
    arg.expanded = out;
  }

  /** stringify_arg: #x. */
  stringify(arg) {
    let text = '"';
    let source = null;
    let backslashes = 0;
    for (const t of arg.tokens) {
      if (t.type === PADDING) {
        if (source === null || (!(source.flags & PREV_WHITE) && t.source === null)) source = t.source;
        continue;
      }
      if (text.length > 1) {
        if (source === null) source = t;
        if (source.flags & PREV_WHITE) text += ' ';
      }
      source = null;
      text += t.type === STRING || t.type === CHAR ? t.text.replace(/[\\"\n]/g, (ch) => (ch === '\n' ? '\\n' : '\\' + ch)) : t.text;
      backslashes = t.type === OTHER && t.text[0] === '\\' ? backslashes + 1 : 0;
    }
    if (backslashes & 1) text = text.slice(0, -1);
    const t = token(STRING, text + '"', 0);
    t.from = IN_SKETCH;
    return t;
  }

  /** paste_all_tokens: a ## b, and whatever follows with ## too. */
  pasteAll(lhs) {
    const ctx = this.ctx[this.ctx.length - 1];
    let rhs;
    do {
      rhs = ctx.tokens[ctx.i++];
      if (rhs.type === PADDING) continue;
      lhs = this.pasteTokens(lhs, rhs);
    } while (rhs.flags & PASTE_LEFT);
    if (lhs.flags & PASTE_LEFT) lhs = { ...lhs, flags: lhs.flags & ~PASTE_LEFT };
    this.pushContext(ctx.macro, [lhs]);
  }

  pasteTokens(lhs, rhs) {
    const text = lhs.text + (isOp(lhs, '/') && !isOp(rhs, '=') ? ' ' : '') + rhs.text;
    const one = new Preprocessor(text + '\n', this.macros, {});
    one.inDirective = true;
    one.saveComments = false;
    let t;
    try {
      t = one.lexer.lex();
    } catch (e) {
      if (!(e instanceof PreprocessError)) throw e;
      t = null;
    }
    if (t === null || t.type === END || one.lexer.q !== text.length) fail(`pasting "${lhs.text}" and "${rhs.text}" does not give a valid preprocessing token`);
    t.flags &= NAMED_OP | DIGRAPH;
    t.from = lhs.from;
    t.at = lhs.at;
    return t;
  }

  /** __LINE__, __FILE__ and the other macros the compiler makes up as it goes, and _Pragma. */
  builtin(macro, point) {
    if (macro.special === 'pragma') {
      if (this.inDirective || this.ignorePragma) return 0;
      this.pragmaOperator(point);
      return 2;
    }
    let t;
    const now = new Date();
    const two = (n) => String(n).padStart(2, '0');
    const month = now.toLocaleString('en-US', { month: 'short' });
    switch (macro.special) {
      case 'line': t = token(NUMBER, String(point.line), 0); break;
      case 'file': t = token(STRING, quoteCpp(this.fileName), 0); break;
      case 'base_file': t = token(STRING, quoteCpp(this.fileName + '.cpp'), 0); break;
      case 'include_level': t = token(NUMBER, '0', 0); break;
      case 'counter': t = token(NUMBER, String(this.counter++), 0); break;
      case 'date': t = token(STRING, `"${month} ${String(now.getDate()).padStart(2)} ${now.getFullYear()}"`, 0); break;
      case 'time': t = token(STRING, `"${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}"`, 0); break;
      default:
        t = token(STRING, `"${now.toLocaleString('en-US', { weekday: 'short' })} ${month} ${String(now.getDate()).padStart(2)} ` +
          `${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())} ${now.getFullYear()}"`, 0);
        break;
    }
    // GCC gives these the place they are used at, so they count as the sketch's own
    t.from = IN_SKETCH;
    t.at = point;
    this.pushContext(null, [t]);
    return 1;
  }

  /** _Pragma("..."): printed on a line of its own between two line markers. */
  pragmaOperator(point) {
    const open = this.getTokenNoPadding();
    const str = open.type === OP && open.op === '(' ? this.getTokenNoPadding() : null;
    const close = str !== null && str.type === STRING ? this.getTokenNoPadding() : null;
    if (close === null || !isOp(close, ')')) fail('_Pragma takes a parenthesized string literal');
    const body = str.text.slice(str.text.indexOf('"') + 1, -1).replace(/\\(["\\])/g, '$1');
    if (/^\s*GCC\s+error\b/.test(body)) fail('#pragma GCC error');
    this.printLine(point.line, '', IN_SKETCH);
    this.emit(`#pragma ${body}\n`);
    this.printLine(point.line, '', IN_SKETCH);
  }

  // ── directives (directives.c) ──

  directive() {
    const wasArgs = this.parsingArgs;
    if (wasArgs) {
      this.parsingArgs = 0;
      this.preventExpansion = 0;
    }
    this.inDirective = true;
    this.seenEol = false;
    this.saveComments = false;
    const dname = this.lexToken();
    let name = null;
    if (dname.type === NAME && DIRECTIVES.has(dname.text)) name = dname.text;
    else if (dname.type === NUMBER) name = 'linemarker';
    if (name !== null) {
      if (this.skipping && !CONDITIONALS.has(name)) name = null;
    } else if (dname.type !== END && !this.skipping) {
      fail(`invalid preprocessing directive #${dname.text}`);
    }
    switch (name) {
      case 'define': this.doDefine(); break;
      case 'undef': this.macros.delete(this.macroName(true)); break;
      case 'include': case 'include_next': case 'import': this.doInclude(); break;
      case 'if': this.pushConditional('if', this.skipping || !this.evaluate()); break;
      case 'ifdef': case 'ifndef': {
        let skip = true;
        if (!this.skipping) skip = this.macros.has(this.macroName(false)) !== (name === 'ifdef');
        this.pushConditional(name, skip);
        break;
      }
      case 'elif': this.doElif(); break;
      case 'else': this.doElse(); break;
      case 'endif': this.doEndif(); break;
      case 'line': case 'linemarker': this.doLine(name === 'linemarker' ? dname : null); break;
      case 'error': fail('#error'); break;
      case 'pragma': this.doPragma(); break;
      case 'ident': case 'sccs': this.doIdent(); break;
      default: break;
    }
    this.endDirective();
    if (wasArgs) {
      this.parsingArgs = 2;
      this.preventExpansion = 1;
    }
  }

  /** skip_rest_of_line and end_directive. */
  endDirective() {
    while (this.ctx.length > 0) this.popContext();
    if (!this.seenEol) while (this.lexToken().type !== END);
    this.inDirective = false;
    this.saveComments = true;
    this.angled = false;
  }

  macroName(isDefine) {
    const tok = this.lexToken();
    if (tok.type === NAME) {
      if (isDefine && (tok.text === 'defined' || tok.text === '__has_include__' || tok.text === '__has_include_next__')) fail(`"${tok.text}" cannot be used as a macro name`);
      return tok.text;
    }
    if (tok.flags & NAMED_OP) fail(`"${tok.text}" cannot be used as a macro name as it is an operator in C++`);
    if (tok.type === END) fail('no macro name given');
    fail('macro names must be identifiers');
  }

  doDefine() {
    const name = this.macroName(true);
    this.saveComments = true;
    const macro = { name, funLike: false, params: [], variadic: false, tokens: [], from: this.defineFrom, special: null };
    const first = this.lexToken();
    let tok = first;
    if (isOp(first, '(') && !(first.flags & PREV_WHITE)) {
      this.parseParams(macro);
      macro.funLike = true;
      tok = this.expansionToken(macro);
    }
    const body = macro.tokens;
    let followsPaste = false;
    for (;;) {
      if (macro.funLike && body.length > 0 && isOp(body[body.length - 1], '#')) {
        if (tok.type !== ARG) fail("'#' is not followed by a macro parameter");
        const hash = body.pop();
        tok = { ...tok, flags: (tok.flags & ~PREV_WHITE) | STRINGIFY | (hash.flags & PREV_WHITE) };
      }
      if (tok.type === END) {
        if (followsPaste) fail("'##' cannot appear at either end of a macro expansion");
        break;
      }
      if (isOp(tok, '##')) {
        if (body.length === 0) fail("'##' cannot appear at either end of a macro expansion");
        const last = body[body.length - 1];
        if (last.flags & PASTE_LEFT) body.push(tok);
        else body[body.length - 1] = { ...last, flags: last.flags | PASTE_LEFT };
        followsPaste = true;
      } else {
        body.push(tok);
        followsPaste = false;
      }
      tok = this.expansionToken(macro);
    }
    for (let i = 0; i < body.length; i++) body[i] = { ...body[i], from: macro.from, flags: i === 0 ? body[i].flags & ~(PREV_WHITE | BOL) : body[i].flags & ~BOL };
    this.macros.set(name, macro);
  }

  expansionToken(macro) {
    const tok = this.lexToken();
    if (tok.type === NAME && macro.funLike) {
      const index = macro.params.indexOf(tok.text);
      if (index >= 0) {
        tok.type = ARG;
        tok.arg = index;
      }
    }
    return tok;
  }

  parseParams(macro) {
    let prevIdent = false;
    for (;;) {
      const tok = this.lexToken();
      if (tok.type === NAME) {
        if (prevIdent) fail('macro parameters must be comma-separated');
        if (macro.params.includes(tok.text)) fail(`duplicate macro parameter "${tok.text}"`);
        prevIdent = true;
        macro.params.push(tok.text);
      } else if (tok.type === COMMENT) {
        // kept comments are allowed between the parameters
      } else if (isOp(tok, ')') && (prevIdent || macro.params.length === 0)) {
        return;
      } else if (isOp(tok, ',') || isOp(tok, ')')) {
        if (!prevIdent) fail('parameter name missing');
        prevIdent = false;
      } else if (isOp(tok, '...')) {
        macro.variadic = true;
        if (!prevIdent) macro.params.push('__VA_ARGS__');
        if (!isOp(this.lexToken(), ')')) fail("missing ')' in macro parameter list");
        return;
      } else if (tok.type === END) {
        fail("missing ')' in macro parameter list");
      } else {
        fail(`"${tok.text}" may not appear in macro parameter list`);
      }
    }
  }

  doInclude() {
    this.angled = true;
    let tok = this.getTokenNoPadding();
    this.angled = false;
    let name;
    if ((tok.type === STRING && tok.pre === '' && !tok.ud) || tok.type === HEADER) {
      name = tok.text;
    } else if (isOp(tok, '<')) {
      name = '<' + this.bracketName() + '>';
    } else {
      fail('#include expects "FILENAME" or <FILENAME>');
    }
    if (name.length <= 2) fail('empty filename in #include');
    this.endDirective();
    this.seenEol = true;
    const line = this.lexer.physLine() + this.lineDelta;
    if (this.later !== null) {
      // Arduino.h, a library header (they all include it) or one of the headers Arduino.h
      // is made of: from here on the sketch has Arduino.h's macros, near enough
      for (const [k, v] of this.later) this.macros.set(k, v);
      this.later = null;
    }
    // the header itself is not part of the sketch: only the way back into it is printed,
    // at the next line (or at this one, when the file ends here)
    const last = this.lexer.q >= this.lexer.text.length - 1;
    this.maybePrintLine(line, IN_SKETCH);
    this.printed = false;
    this.printLine(last ? line : line + 1, ' 2', IN_SKETCH);
    this.prevSys = isSystemHeader(name);
  }

  /** <...> put together out of tokens (after macro expansion), as _cpp_bracket_include does. */
  bracketName() {
    let text = '';
    for (;;) {
      const tok = this.getToken();
      if (tok.type === PADDING) continue;
      if (isOp(tok, '>')) return text;
      if (tok.type === END) fail('missing terminating > character');
      if (text.length > 0 && (tok.flags & PREV_WHITE)) text += ' ';
      text += tok.text;
    }
  }

  pushConditional(kind, skip) {
    this.ifStack.push({ kind, wasSkipping: this.skipping, skipElses: this.skipping || !skip, sawElse: false });
    this.skipping = skip;
  }

  doElif() {
    const top = this.ifStack[this.ifStack.length - 1];
    if (top === undefined) fail('#elif without #if');
    if (top.sawElse) fail('#elif after #else');
    if (top.skipElses) {
      this.skipping = true;
    } else {
      this.skipping = !this.evaluate();
      top.skipElses = !this.skipping;
    }
  }

  doElse() {
    const top = this.ifStack[this.ifStack.length - 1];
    if (top === undefined) fail('#else without #if');
    if (top.sawElse) fail('#else after #else');
    top.sawElse = true;
    this.skipping = top.skipElses;
    top.skipElses = true;
  }

  doEndif() {
    const top = this.ifStack.pop();
    if (top === undefined) fail('#endif without #if');
    this.skipping = top.wasSkipping;
  }

  /** #line N "file" and the GCC form # N "file" flags. */
  doLine(number) {
    const num = number ?? this.getTokenNoPadding();
    if (num.type !== NUMBER || !/^[0-9]+$/.test(num.text)) fail(`"${num.text}" after #line is not a positive integer`);
    const file = this.getTokenNoPadding();
    if (file.type !== END && file.type !== STRING) fail(`invalid filename "${file.text}"`);
    this.endDirective();
    this.seenEol = true;
    const line = Number(num.text);
    this.lineDelta = line - (this.lexer.physLine() + 1);
    // lines that claim to come from another file are not the sketch's: arduino-cli drops them
    if (file.type === STRING) {
      if (this.printed) this.emit('\n');
      this.printed = false;
      this.inSketch = false;
    }
    this.printLine(line, '', IN_SKETCH);
  }

  doPragma() {
    this.preventExpansion++;
    const first = this.getTokenNoPadding();
    let kind = null;
    let second = null;
    if (first.type === NAME) {
      if (INTERNAL_PRAGMAS.has(first.text)) {
        kind = first.text;
      } else if (first.text === 'GCC') {
        second = this.getTokenNoPadding();
        if (second.type === NAME && INTERNAL_GCC_PRAGMAS.has(second.text)) kind = 'GCC ' + second.text;
      }
    }
    if (kind !== null) {
      this.internalPragma(kind);
      this.lineChange(first, first);
    } else {
      // printed as it is: "#pragma" and the rest of the line
      this.maybePrintLine(this.directiveLine(first), IN_SKETCH);
      let text = '#pragma ' + first.text;
      for (let tok = second ?? this.getToken(); tok.type !== END; tok = this.getToken()) {
        if (tok.type === PADDING) continue;
        text += (tok.flags & PREV_WHITE ? ' ' : '') + tok.text;
        if (tok === second) second = null;
      }
      this.emit(text + '\n');
      this.printed = false;
      this.srcLine++;
    }
    this.preventExpansion--;
  }

  directiveLine(tok) {
    return tok.type === END ? this.lexer.physLine() + this.lineDelta : tok.line;
  }

  internalPragma(kind) {
    if (kind === 'push_macro' || kind === 'pop_macro') {
      const open = this.getTokenNoPadding();
      const str = this.getTokenNoPadding();
      const close = this.getTokenNoPadding();
      if (!isOp(open, '(') || str.type !== STRING || !isOp(close, ')')) fail(`invalid #pragma ${kind} directive`);
      const name = str.text.slice(str.text.indexOf('"') + 1, -1);
      const stack = this.pushed.get(name) ?? [];
      if (kind === 'push_macro') {
        stack.push(this.macros.get(name));
        this.pushed.set(name, stack);
      } else if (stack.length > 0) {
        const saved = stack.pop();
        if (saved === undefined) this.macros.delete(name);
        else this.macros.set(name, saved);
      }
    } else if (kind === 'GCC poison') {
      this.poisonOk = true;
      for (let tok = this.getTokenNoPadding(); tok.type !== END; tok = this.getTokenNoPadding()) {
        if (tok.type !== NAME) fail('invalid #pragma GCC poison directive');
        this.poisoned.add(tok.text);
      }
      this.poisonOk = false;
    } else if (kind === 'GCC warning' || kind === 'GCC error') {
      const str = this.getTokenNoPadding();
      if (str.type !== STRING) fail(`invalid "#pragma ${kind}" directive`);
      if (kind === 'GCC error') fail(`#pragma GCC error ${str.text}`);
    }
  }

  doIdent() {
    const str = this.getTokenNoPadding();
    if (str.type !== STRING) fail('invalid #ident directive');
    this.maybePrintLine(str.line, IN_SKETCH);
    this.emit(`#ident ${str.text}\n`);
    this.srcLine++;
  }

  // ── #if (expr.c) ──

  /** _cpp_parse_expr: the value of an #if or #elif line, as true or false. */
  evaluate() {
    return new Evaluator(this).run();
  }
}

/** A value in an #if: 64 bits, signed unless something made it unsigned. */
const sval = (v) => ({ v: BigInt.asIntN(64, v), u: false });
const uval = (v) => ({ v: BigInt.asUintN(64, v), u: true });
const mkval = (v, u) => (u ? uval(v) : sval(v));
const ZERO = sval(0n);
const ONE = sval(1n);
/** The binary operators of #if, loosest first. */
const BINARY_LEVELS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];

/** cpplib's #if expression parser, as a recursive descent with the same errors. */
class Evaluator {
  constructor(pp) {
    this.pp = pp;
    this.peeked = null;
    this.skipEval = 0;
  }

  next() {
    if (this.peeked !== null) {
      const t = this.peeked;
      this.peeked = null;
      return t;
    }
    return this.pp.getTokenNoPadding();
  }

  peek() {
    if (this.peeked === null) this.peeked = this.pp.getTokenNoPadding();
    return this.peeked;
  }

  run() {
    if (this.peek().type === END) fail('#if with no expression');
    const value = this.comma();
    const t = this.next();
    if (t.type !== END) fail(`missing binary operator before token "${t.text}"`);
    return value.v !== 0n;
  }

  comma() {
    let v = this.conditional();
    while (isOp(this.peek(), ',')) {
      this.next();
      v = this.conditional();
    }
    return v;
  }

  conditional() {
    const c = this.binary(0);
    if (!isOp(this.peek(), '?')) return c;
    this.next();
    const taken = c.v !== 0n;
    if (!taken) this.skipEval++;
    const a = this.comma();
    if (!taken) this.skipEval--;
    if (!isOp(this.next(), ':')) fail("'?' without following ':'");
    if (taken) this.skipEval++;
    const b = this.conditional();
    if (taken) this.skipEval--;
    const u = a.u || b.u;
    return mkval(taken ? a.v : b.v, u);
  }

  binary(level) {
    if (level === BINARY_LEVELS.length) return this.unary();
    let left = this.binary(level + 1);
    for (;;) {
      const t = this.peek();
      if (t.type !== OP || !BINARY_LEVELS[level].includes(t.op)) return left;
      this.next();
      if (t.op === '||' || t.op === '&&') {
        const decided = t.op === '||' ? left.v !== 0n : left.v === 0n;
        if (decided) this.skipEval++;
        const right = this.binary(level + 1);
        if (decided) this.skipEval--;
        left = t.op === '||' ? (left.v !== 0n || right.v !== 0n ? ONE : ZERO) : (left.v !== 0n && right.v !== 0n ? ONE : ZERO);
      } else {
        left = this.apply(t.op, left, this.binary(level + 1));
      }
    }
  }

  apply(op, a, b) {
    const u = a.u || b.u;
    const x = u ? BigInt.asUintN(64, a.v) : a.v;
    const y = u ? BigInt.asUintN(64, b.v) : b.v;
    switch (op) {
      case '|': return mkval(x | y, u);
      case '^': return mkval(x ^ y, u);
      case '&': return mkval(x & y, u);
      case '==': return x === y ? ONE : ZERO;
      case '!=': return x !== y ? ONE : ZERO;
      case '<': return x < y ? ONE : ZERO;
      case '>': return x > y ? ONE : ZERO;
      case '<=': return x <= y ? ONE : ZERO;
      case '>=': return x >= y ? ONE : ZERO;
      case '+': return mkval(x + y, u);
      case '-': return mkval(x - y, u);
      case '*': return mkval(x * y, u);
      case '/': case '%':
        if (y === 0n) {
          if (this.skipEval === 0) fail('division by zero in #if');
          return mkval(0n, u);
        }
        return mkval(op === '/' ? x / y : x % y, u);
      case '<<': case '>>': {
        const n = b.u ? BigInt.asUintN(64, b.v) : b.v;
        const left = op === '<<' ? n >= 0n : n < 0n;
        const count = n < 0n ? -n : n;
        const value = a.u ? BigInt.asUintN(64, a.v) : a.v;
        if (left) return mkval(count >= 64n ? 0n : value << count, a.u);
        if (count >= 64n) return mkval(value < 0n ? -1n : 0n, a.u);
        return mkval(value >> count, a.u);
      }
      default: fail(`unexpected operator ${op}`);
    }
  }

  unary() {
    const t = this.next();
    if (t.type === OP) {
      switch (t.op) {
        case '+': return this.unary();
        case '-': { const v = this.unary(); return mkval(-v.v, v.u); }
        case '~': { const v = this.unary(); return mkval(~v.v, v.u); }
        case '!': return this.unary().v === 0n ? ONE : ZERO;
        case '(': {
          if (isOp(this.peek(), ')')) fail("missing expression between '(' and ')'");
          const v = this.comma();
          if (!isOp(this.next(), ')')) fail("missing ')' in expression");
          return v;
        }
        case '#': {
          // an assertion (#machine(avr)): none are made here, so it is false
          if (this.next().type !== NAME) fail('assertion without predicate');
          if (isOp(this.peek(), '(')) {
            this.next();
            while (!isOp(this.next(), ')')) if (this.peek().type === END) fail("missing ')' to complete answer");
          }
          return ZERO;
        }
        default: fail(`token "${t.text}" is not valid in preprocessor expressions`);
      }
    }
    if (t.type === NUMBER) return this.number(t.text);
    if (t.type === CHAR) return this.charValue(t);
    if (t.type === NAME) {
      if (t.text === 'defined') return this.defined();
      if (t.text === '__has_include__' || t.text === '__has_include_next__') return this.hasInclude();
      if (t.text === 'true') return ONE;
      return ZERO;
    }
    if (t.type === END) fail('#if with no expression');
    fail(`token "${t.text}" is not valid in preprocessor expressions`);
  }

  defined() {
    this.pp.preventExpansion++;
    let t = this.next();
    const paren = isOp(t, '(');
    if (paren) t = this.next();
    if (t.type !== NAME) fail('operator "defined" requires an identifier');
    if (paren && !isOp(this.next(), ')')) fail('missing \')\' after "defined"');
    this.pp.preventExpansion--;
    return this.pp.macros.has(t.text) ? ONE : ZERO;
  }

  hasInclude() {
    let t = this.next();
    const paren = isOp(t, '(');
    if (paren) t = this.next();
    let name;
    if (t.type === STRING || t.type === HEADER) name = t.text.slice(1, -1);
    else if (isOp(t, '<')) name = this.pp.bracketName();
    else fail('operator "__has_include__" requires a header string');
    if (paren && !isOp(this.next(), ')')) fail('missing \')\' after "__has_include__"');
    return KNOWN_HEADERS.has(name) || isSystemHeader('<' + name + '>') ? ONE : ZERO;
  }

  number(text) {
    const m = /^(?:0[xX]([0-9a-fA-F]*)|0[bB]([0-9]*)|([0-9]+))([A-Za-z_$][A-Za-z0-9_$]*)?$/.exec(text);
    if (m === null || (m[4] !== undefined && /^[eEpP]/.test(m[4]) && m[1] === undefined && m[2] === undefined) ||
        (m[1] !== undefined && /[pP]/.test(m[4] ?? ''))) fail('floating constant in preprocessor expression');
    const suffix = m[4] ?? '';
    if (suffix[0] === '_') fail('user-defined literal in preprocessor expression');
    if (!/^(?:[uU]?(?:l|L|ll|LL)?|(?:l|L|ll|LL)[uU])$/.test(suffix)) {
      if (/^[ij]|[ij]$/.test(suffix)) fail('imaginary number in preprocessor expression');
      fail(`invalid suffix "${suffix}" on integer constant`);
    }
    let v;
    if (m[1] !== undefined) {
      if (m[1] === '') fail('invalid suffix "x" on integer constant');
      v = BigInt('0x' + m[1]);
    } else if (m[2] !== undefined) {
      if (!/^[01]+$/.test(m[2])) fail('invalid digit in binary constant');
      v = BigInt('0b' + m[2]);
    } else if (m[3].length > 1 && m[3][0] === '0') {
      if (/[89]/.test(m[3])) fail('invalid digit in octal constant');
      v = BigInt('0o' + m[3]);
    } else {
      v = BigInt(m[3]);
    }
    v = BigInt.asUintN(64, v);
    // a constant too big for intmax_t is unsigned, whatever its base
    return mkval(v, /[uU]/.test(suffix) || v > 0x7fffffffffffffffn);
  }

  /** cpp_interpret_charconst, for the AVR: 8-bit signed char, 16-bit int and wchar_t. */
  charValue(t) {
    const body = t.text.slice(t.text.indexOf("'") + 1, -1);
    const units = [];
    for (let i = 0; i < body.length; ) {
      let c = body.codePointAt(i);
      i += c > 0xffff ? 2 : 1;
      if (c === 92) {
        const e = body[i++];
        const simple = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11, e: 27, E: 27, '\\': 92, "'": 39, '"': 34, '?': 63 };
        if (e in simple) c = simple[e];
        else if (/[0-7]/.test(e)) {
          let j = i - 1;
          let s = '';
          while (s.length < 3 && /[0-7]/.test(body[j] ?? '')) s += body[j++];
          i = j;
          c = parseInt(s, 8);
        } else if (e === 'x') {
          let s = '';
          while (/[0-9a-fA-F]/.test(body[i] ?? '')) s += body[i++];
          c = s ? Number(BigInt.asUintN(32, BigInt('0x' + s))) : 0;
        } else if (e === 'u' || e === 'U') {
          const n = e === 'u' ? 4 : 8;
          c = parseInt(body.slice(i, i + n), 16) || 0;
          i += n;
          if (t.pre === '') {
            units.push(...new TextEncoder().encode(String.fromCodePoint(Math.min(c, 0x10ffff))));
            continue;
          }
        } else {
          c = e === undefined ? 92 : e.charCodeAt(0);
        }
        units.push(c);
      } else if (t.pre === '' && c > 0x7f) {
        units.push(...new TextEncoder().encode(String.fromCodePoint(c)));
      } else {
        units.push(c);
      }
    }
    if (units.length === 0) fail('empty character constant');
    if (t.pre === '') {
      let result = 0;
      for (const c of units) result = ((result << 8) | (c & 0xff)) >>> 0;
      const width = units.length > 1 ? 16 : 8;
      const mask = (1 << width) - 1;
      let v = result & mask;
      if (v & (1 << (width - 1))) v -= 1 << width;
      return sval(BigInt(v));
    }
    const width = t.pre === 'U' ? 32 : 16;
    const last = units[units.length - 1];
    const v = width === 32 ? last >>> 0 : last & 0xffff;
    if (t.pre === 'L' && v & 0x8000) return sval(BigInt(v - 0x10000));
    return sval(BigInt(v));
  }
}

// ── the macros a sketch starts with ──

let environment = null;

/**
 * The macros the compiler and Arduino.h define, split into those that are
 * there from the start (the compiler's own) and those Arduino.h brings in.
 */
function arduinoEnvironment() {
  if (environment !== null) return environment;
  const compiler = new Map();
  for (const [name, special] of [['__LINE__', 'line'], ['__FILE__', 'file'], ['__BASE_FILE__', 'base_file'],
    ['__INCLUDE_LEVEL__', 'include_level'], ['__COUNTER__', 'counter'], ['__DATE__', 'date'], ['__TIME__', 'time'],
    ['__TIMESTAMP__', 'timestamp'], ['_Pragma', 'pragma']]) {
    compiler.set(name, { name, funLike: false, params: [], variadic: false, tokens: [], from: IN_BUILTIN, special });
  }
  define(compiler, ENV_COMPILER, IN_BUILTIN);
  define(compiler, ENV_COMMAND_LINE, IN_CORE);
  const arduino = new Map();
  define(arduino, ENV_SYSTEM, IN_SYSTEM);
  define(arduino, ENV_SYSTEM_C, IN_SYSTEM_C);
  define(arduino, ENV_CORE, IN_CORE);
  // binary.h: B0 ... B11111111
  for (let bits = 1; bits <= 8; bits++) {
    for (let v = 0; v < 1 << bits; v++) {
      const name = 'B' + v.toString(2).padStart(bits, '0');
      const t = token(NUMBER, String(v), 0);
      t.from = IN_CORE;
      arduino.set(name, { name, funLike: false, params: [], variadic: false, tokens: [t], from: IN_CORE, special: null });
    }
  }
  environment = { compiler, arduino };
  return environment;
}

/** Run a table of definitions (one per line, without the "#define") into `macros`. */
function define(macros, table, from) {
  new Preprocessor(table.replace(/^(?=\S)/gm, '#define '), macros, { from }).run();
}

/**
 * What the compiler's preprocessor prints for the sketch's own lines, as
 * arduino-cli hands it to ctags: line markers included, the lines of the
 * headers left out. Returns null when the preprocessor would stop with an
 * error (the IDE then adds no prototypes and lets the compiler explain).
 *
 * @param {string} sketch  the .ino source
 * @param {{fileName?: string, arduinoFirst?: boolean}} [options]
 *   `arduinoFirst`: Arduino.h is included in front of the sketch (true unless the sketch includes it)
 * @returns {string | null}
 */
export function preprocess(sketch, options = {}) {
  const env = arduinoEnvironment();
  const arduinoFirst = options.arduinoFirst ?? true;
  const macros = new Map(env.compiler);
  if (arduinoFirst) for (const [k, v] of env.arduino) macros.set(k, v);
  try {
    return new Preprocessor(String(sketch) + '\n', macros, { fileName: options.fileName, later: arduinoFirst ? null : env.arduino }).run();
  } catch (e) {
    if (e instanceof PreprocessError) return null;
    throw e;
  }
}

// ───────────────────────── 2. ctags ─────────────────────────

const EOF = -1;
/** What the reader hands the parser in place of a whole string / character literal. */
const STRING_SYMBOL = 0xe0d3;
const CHAR_SYMBOL = 0xe0c3;

// Token types (ctags: tokenType).
const T_NONE = 0;
const T_ARGS = 1;
const T_BRACE_CLOSE = 2;
const T_BRACE_OPEN = 3;
const T_COMMA = 4;
const T_DOUBLE_COLON = 5;
const T_KEYWORD = 6;
const T_NAME = 7;
const T_PAREN_NAME = 8;
const T_SEMICOLON = 9;
const T_STAR = 10;
const T_AMPERSAND = 11;

// Declaration kinds (ctags: declType).
const D_NONE = 0;
const D_BASE = 1;
const D_CLASS = 2;
const D_ENUM = 3;
const D_FUNCTION = 4;
const D_IGNORE = 5;
const D_NAMESPACE = 6;
const D_NOMANGLE = 7;
const D_STRUCT = 8;
const D_UNION = 9;

// Storage scopes (ctags: tagScope).
const S_GLOBAL = 0;
const S_STATIC = 1;
const S_EXTERN = 2;
const S_FRIEND = 3;
const S_TYPEDEF = 4;

/** The statement keeps this many tokens; the return type is read back out of them. */
const NUM_TOKENS = 16;

/** The words Arduino's ctags treats as C++ keywords. Everything else is a name. */
const KEYWORDS = new Set([
  '__attribute__', 'case', 'catch', 'char', 'class', 'const', 'constexpr', 'default', 'delete', 'do',
  'double', 'else', 'enum', 'explicit', 'extern', 'float', 'for', 'friend', 'goto', 'if', 'inline',
  'int', 'long', 'mutable', 'namespace', 'new', 'noexcept', 'operator', 'overload', 'private',
  'protected', 'public', 'register', 'return', 'short', 'signed', 'static', 'static_assert', 'struct',
  'switch', 'template', 'this', 'throw', 'try', 'typedef', 'typename', 'union', 'unsigned', 'using',
  'virtual', 'void', 'volatile', 'wchar_t', 'while',
]);

/** Keywords that can never follow a parameter list: the statement starts again at them. */
const NOT_AFTER_ARGS = new Set([
  'catch', 'class', 'explicit', 'extern', 'friend', 'inline', 'mutable', 'namespace', 'new', 'operator',
  'overload', 'private', 'protected', 'public', 'static', 'template', 'typedef', 'typename', 'using',
  'virtual',
]);

const DECL_KIND = { [D_CLASS]: 'class', [D_ENUM]: 'enum', [D_NAMESPACE]: 'namespace', [D_STRUCT]: 'struct', [D_UNION]: 'union' };

/** Thrown to leave the parser: 'eof' is the normal end, the others give up on the file. */
class ParseStop extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

const isSpace = (c) => c === 32 || (c >= 9 && c <= 13);
const isDigit = (c) => c >= 48 && c <= 57;
const isAlpha = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
/** First character of an identifier, as ctags sees it (it takes `~` for destructors). */
const isIdent1 = (c) => isAlpha(c) || c === 95 || c === 126 || c === 36;
const isIdent = (c) => isAlpha(c) || isDigit(c) || c === 95 || c === 36;

/** What the trigraph after "??" stands for; the ones marked `again` are read again as that character. */
const TRIGRAPHS = new Map([[40, [91, false]], [41, [93, false]], [60, [123, false]], [62, [125, false]], [47, [92, true]],
  [33, [124, false]], [39, [35, true]], [45, [126, false]], [61, [35, true]]]);

/**
 * The tags Arduino's ctags reports for preprocessed C++: functions, prototypes,
 * variables and structs, in the order they are met.
 *
 * @param {string | string[]} input  the preprocessed text (line markers welcome), or its lines
 * @returns {Array<{name: string, kind: string, line: number, code: string, signature: string,
 *   returnType: string, scoped: boolean}>}  `scoped` is true for a member of a class, struct or namespace
 */
export function findTags(input) {
  const text = Array.isArray(input) ? input.join('\n') + '\n' : input;
  // A brace that does not match makes ctags start over with a more forgiving
  // rule; whatever the first pass had found is thrown away.
  const first = parseTags(text, false);
  return first.retry ? parseTags(text, true).tags : first.tags;
}

/** One pass of ctags' C++ parser over the text (c.c, with read.c and get.c under it). */
function parseTags(text, braceFormat) {
  const tags = [];
  const end = text.length;

  // ── reader (ctags: read.c + get.c) ──
  let pos = 0;
  let line = 0;
  let lineStart = 0;
  let atNewLine = true;
  const fileUngot = [];
  let unget1 = 0;
  let unget2 = 0;
  let accept = true;

  /** read.c's parseLineDirective: `# 12 "file"` or `#line 12` at the start of a line. */
  function lineDirective() {
    let p = pos;
    while (text.charCodeAt(p) === 32 || text.charCodeAt(p) === 9) p++;
    if (!isDigit(text.charCodeAt(p))) {
      if (!text.startsWith('line', p) || (text.charCodeAt(p + 4) !== 32 && text.charCodeAt(p + 4) !== 9)) return false;
      p += 5;
      while (text.charCodeAt(p) === 32 || text.charCodeAt(p) === 9) p++;
    }
    let n = 0;
    while (isDigit(text.charCodeAt(p))) n = n * 10 + text.charCodeAt(p++) - 48;
    if ((text.charCodeAt(p) !== 32 && text.charCodeAt(p) !== 9) || n === 0) return false;
    while (text.charCodeAt(p) === 32 || text.charCodeAt(p) === 9) p++;
    if (text.charCodeAt(p) === 34) {
      p++;
      while (p < end && text.charCodeAt(p) !== 34 && text.charCodeAt(p) !== 10) p++;
      if (text.charCodeAt(p) === 34) p++;
    }
    // what follows on the line (GCC's flags) is read as ordinary text
    pos = p;
    line = n - 1;
    return true;
  }

  function fileGetc() {
    if (fileUngot.length > 0) return fileUngot.shift();
    for (;;) {
      if (pos >= end) return EOF;
      const c = text.charCodeAt(pos++);
      if (atNewLine) {
        line++;
        lineStart = pos - 1;
        atNewLine = false;
        if (c === 35 && lineDirective()) continue;
      }
      if (c === 10) atNewLine = true;
      return c;
    }
  }

  const fileUngetc = (c) => {
    fileUngot.push(c);
  };

  function cppUngetc(c) {
    unget2 = unget1;
    unget1 = c;
  }

  /** Next character with comments, strings, character literals and directives already dealt with. */
  function cppGetc() {
    if (unget1 !== 0) {
      const c = unget1;
      unget1 = unget2;
      unget2 = 0;
      return c;
    }
    let directive = false;
    let c;
    do {
      c = fileGetc();
      for (let again = true; again; ) {
        again = false;
        if (c === EOF) {
          directive = false;
        } else if (c === 9 || c === 32) {
          // blanks change nothing
        } else if (c === 10) {
          directive = false;
          accept = true;
        } else if (c === 34) {
          // string: no notion of raw strings, a backslash hides the next character
          accept = false;
          let d;
          while ((d = fileGetc()) !== EOF) {
            if (d === 92) fileGetc();
            else if (d === 34) break;
          }
          c = STRING_SYMBOL;
        } else if (c === 35) {
          // a directive: the line is read and thrown away
          if (accept) {
            directive = true;
            accept = false;
          }
        } else if (c === 39) {
          accept = false;
          let count = 0;
          let veraBase = 0;
          let d;
          while ((d = fileGetc()) !== EOF) {
            count++;
            if (d === 92) fileGetc();
            else if (d === 39) break;
            else if (d === 10) {
              fileUngetc(d);
              break;
            } else if (count === 1 && (d === 68 || d === 72 || d === 79 || d === 66 || d === 100 || d === 104 || d === 111 || d === 98)) veraBase = d;
            else if (veraBase !== 0 && !(isAlpha(d) || isDigit(d))) {
              fileUngetc(d);
              break;
            }
          }
          c = CHAR_SYMBOL;
        } else if (c === 47) {
          const next = fileGetc();
          if (next === 42) {
            c = fileGetc();
            while (c !== EOF) {
              if (c !== 42) c = fileGetc();
              else {
                const after = fileGetc();
                if (after !== 47) c = after;
                else {
                  c = 32;
                  break;
                }
              }
            }
          } else if (next === 47) {
            while ((c = fileGetc()) !== EOF) {
              if (c === 92) fileGetc();
              else if (c === 10) break;
            }
            if (c === 10) fileUngetc(c);
          } else {
            fileUngetc(next);
            accept = false;
          }
        } else if (c === 92) {
          const next = fileGetc();
          if (next === 10) continue;
          if (next === 63) cppUngetc(next);
          else fileUngetc(next);
        } else if (c === 63) {
          const next = fileGetc();
          if (next !== 63) {
            fileUngetc(next);
          } else {
            const third = fileGetc();
            const trigraph = TRIGRAPHS.get(third);
            if (trigraph !== undefined) {
              c = trigraph[0];
              again = trigraph[1];
            } else {
              fileUngetc(63);
              fileUngetc(third);
            }
          }
        } else {
          accept = false;
        }
      }
    } while (directive);
    return c;
  }

  // ── signature being collected while a parameter list is read ──
  let collecting = false;
  let signature = '';
  /** A character as ctags writes it: a literal comes out as the one byte ctags keeps of it. */
  const chr = (c) => String.fromCharCode(c === STRING_SYMBOL ? 0xd3 : c === CHAR_SYMBOL ? 0xc3 : c);
  const sigPut = (c) => {
    signature += chr(c);
  };

  function skipToNonWhite() {
    let found = false;
    let c;
    for (;;) {
      c = cppGetc();
      if (isSpace(c)) found = true;
      else break;
    }
    if (collecting && found) signature += ' ';
    return c;
  }

  function skipToMatch(open, close) {
    const braces = open === 123;
    let level = 1;
    let c = 0;
    while (level > 0 && (c = skipToNonWhite()) !== EOF) {
      if (collecting) sigPut(c);
      if (c === open) {
        // `<<` inside template arguments is a shift, not two brackets
        const x = cppGetc();
        if (c === 60 && x === 60) {
          if (collecting) sigPut(x);
        } else {
          cppUngetc(x);
          level++;
        }
      } else if (c === close) {
        level--;
      } else if (open === 60 && (c === 59 || c === 123)) {
        // `a < b;` is not a template: stop at the end of the statement
        cppUngetc(c);
        break;
      }
    }
    if (c === EOF) throw new ParseStop(braces ? 'brace' : 'format');
  }

  function skipToOneOf(a, b) {
    let c;
    do c = cppGetc();
    while (c !== EOF && c !== a && c !== b);
    return c;
  }

  function skipParens() {
    const c = skipToNonWhite();
    if (c === 40) skipToMatch(40, 41);
    else cppUngetc(c);
  }

  function skipBraces() {
    const c = skipToNonWhite();
    if (c === 123) skipToMatch(123, 125);
    else cppUngetc(c);
  }

  // ── statements and tokens ──
  const newToken = () => ({ type: T_NONE, keyword: '', name: '', line: 0, start: 0 });

  function initToken(token) {
    token.type = T_NONE;
    token.keyword = '';
    token.name = '';
    token.line = line;
    token.start = lineStart;
  }

  function reinitStatement(st, partial) {
    if (!partial) {
      st.scope = S_GLOBAL;
      st.declaration = isContextual(st.parent) ? D_BASE : D_NONE;
    }
    st.gotParenName = false;
    st.isPointer = false;
    st.inFunction = false;
    st.assignment = false;
    st.notVariable = false;
    st.virtual = false;
    st.gotArgs = false;
    st.gotName = false;
    st.haveQualifyingName = false;
    st.tokenIndex = 0;
    if (st.parent !== null) st.inFunction = st.parent.inFunction;
    for (let i = 0; i < NUM_TOKENS; i++) initToken(st.token[i]);
    st.context = '';
    st.hasContext = false;
    if (!partial) st.blockName = '';
  }

  function newStatement(parent) {
    const st = {
      scope: S_GLOBAL, declaration: D_NONE, gotName: false, haveQualifyingName: false, gotParenName: false,
      gotArgs: false, isPointer: false, inFunction: false, assignment: false, notVariable: false,
      virtual: false, tokenIndex: 0, token: [], context: '', hasContext: false, blockName: '', parent,
    };
    for (let i = 0; i < NUM_TOKENS; i++) st.token.push(newToken());
    reinitStatement(st, false);
    return st;
  }

  const activeToken = (st) => st.token[st.tokenIndex];
  const prevToken = (st, n) => st.token[(st.tokenIndex + NUM_TOKENS - n) % NUM_TOKENS];

  function setToken(st, type) {
    const token = activeToken(st);
    initToken(token);
    token.type = type;
  }

  function retardToken(st) {
    st.tokenIndex = st.tokenIndex === 0 ? NUM_TOKENS - 1 : st.tokenIndex - 1;
    setToken(st, T_NONE);
  }

  function advanceToken(st) {
    st.tokenIndex = st.tokenIndex >= NUM_TOKENS - 1 ? 0 : st.tokenIndex + 1;
    initToken(st.token[st.tokenIndex]);
  }

  function isContextual(st) {
    if (st === null) return false;
    const d = st.declaration;
    return d === D_CLASS || d === D_ENUM || d === D_NAMESPACE || d === D_STRUCT || d === D_UNION;
  }

  const isMember = (st) => st.hasContext || (st.parent !== null && isContextual(st.parent));
  const insideEnumBody = (st) => st.parent !== null && st.parent.declaration === D_ENUM;
  const isValidTypeSpecifier = (d) => d === D_BASE || d === D_CLASS || d === D_ENUM || d === D_STRUCT || d === D_UNION;

  // ── tags ──

  /** The line a token starts on, as ctags quotes it in a search pattern. */
  function patternOf(start) {
    let stop = text.indexOf('\n', start);
    if (stop < 0) stop = end;
    const source = text.slice(start, stop);
    let out = '';
    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      if (ch === '\\' || ch === '/' || (ch === '$' && i === source.length - 1)) out += '\\';
      out += ch;
    }
    return out;
  }

  /** Whether the tag would carry a class:, struct: or namespace: field. */
  function scopeKind(st) {
    let named = st.hasContext && st.context.length > 0;
    for (let s = st.parent; s !== null && !named; s = s.parent) if (isContextual(s)) named = true;
    if (!named) return '';
    if (!(isMember(st) || (st.parent !== null && st.parent.declaration === D_NAMESPACE))) return '';
    if (st.hasContext) return 'class';
    return DECL_KIND[st.parent.declaration] ?? '';
  }

  /** The return type, read back from the tokens in front of the function's name. */
  function returnTypeOf(st) {
    let n = 3;
    while (n < NUM_TOKENS - 1 && prevToken(st, n).type === T_DOUBLE_COLON) n += 2;
    let out = '';
    for (; n < NUM_TOKENS; n++) {
      const t = prevToken(st, n);
      if (t.type === T_KEYWORD) out = t.name + ' ' + out;
      else if (t.type === T_NAME) out = t.name + out;
      else if (t.type === T_STAR) out = '*' + out;
      else if (t.type === T_AMPERSAND) out = '&' + out;
      else if (t.type === T_DOUBLE_COLON) out = '::' + out;
      else break;
    }
    return out.trim();
  }

  function makeTag(token, st, kind) {
    if (token.type !== T_NAME || token.name.length === 0) return;
    const fn = kind === 'function' || kind === 'prototype';
    const scope = scopeKind(st);
    tags.push({
      name: token.name,
      kind,
      line: token.line,
      code: patternOf(token.start),
      signature: fn ? signature : '',
      returnType: fn ? returnTypeOf(st) : '',
      scoped: scope === 'class' || scope === 'struct' || scope === 'namespace',
    });
  }

  function qualifyVariableTag(st, nameToken) {
    if (nameToken.type !== T_NAME) return;
    if (st.scope === S_TYPEDEF) return;
    if (!isValidTypeSpecifier(st.declaration) || st.notVariable || isMember(st)) return;
    if (st.scope === S_EXTERN || !st.haveQualifyingName || st.inFunction) return;
    makeTag(nameToken, st, 'variable');
  }

  function qualifyFunctionDeclTag(st, nameToken) {
    if (nameToken.type !== T_NAME || st.scope === S_TYPEDEF) return;
    if (isValidTypeSpecifier(st.declaration)) makeTag(nameToken, st, 'prototype');
  }

  function tagCheck(st) {
    const token = activeToken(st);
    const prev = prevToken(st, 1);
    const prev2 = prevToken(st, 2);
    if (token.type === T_BRACE_OPEN) {
      if (prev.type === T_ARGS) {
        if (st.haveQualifyingName) {
          st.declaration = D_FUNCTION;
          if (prev2.type === T_NAME) st.blockName = prev2.name;
          makeTag(prev2, st, 'function');
        }
      } else if (isContextual(st)) {
        st.blockName = prev.type === T_NAME ? prev.name : '__anon';
        if (st.declaration === D_STRUCT) makeTag(prev, st, 'struct');
      }
    } else if (token.type === T_SEMICOLON || token.type === T_COMMA) {
      if (insideEnumBody(st)) return;
      if (prev.type === T_NAME) {
        if (!(prev2.type === T_KEYWORD && (prev2.keyword === 'class' || prev2.keyword === 'enum' || prev2.keyword === 'struct' || prev2.keyword === 'union' || prev2.keyword === 'namespace'))) {
          qualifyVariableTag(st, prev);
        }
      } else if (prev.type === T_ARGS && prev2.type === T_NAME) {
        if (st.isPointer) qualifyVariableTag(st, prev2);
        else qualifyFunctionDeclTag(st, prev2);
      }
    }
  }

  // ── identifiers and keywords ──

  function readIdentifier(token, firstChar) {
    let name = '';
    let c = firstChar;
    let first = true;
    initToken(token);
    if (firstChar === 126) {
      name += '~';
      c = skipToNonWhite();
    }
    do {
      name += chr(c);
      if (collecting) {
        if (!first) sigPut(c);
        first = false;
      }
      c = cppGetc();
    } while (isIdent(c));
    cppUngetc(c);
    token.name = name;
    if (KEYWORDS.has(name)) {
      token.type = T_KEYWORD;
      token.keyword = name;
    } else {
      token.type = T_NAME;
    }
  }

  function processName(st) {
    if (st.gotName && st.declaration === D_NONE) st.declaration = D_BASE;
    st.gotName = true;
    st.haveQualifyingName = true;
  }

  function skipStatement(st) {
    st.declaration = D_IGNORE;
    skipToOneOf(59, 59);
  }

  function readOperator(st) {
    const acceptable = '+-*/%^&|~!=<>,[]';
    const prev = prevToken(st, 1);
    const token = activeToken(st);
    let c = skipToNonWhite();
    if (prev.type === T_KEYWORD && (prev.keyword === 'enum' || prev.keyword === 'struct' || prev.keyword === 'union')) {
      // "operator" after one of these is only a name
    } else if (c === 40) {
      if (cppGetc() === 41) {
        token.name += ' ';
        c = skipToNonWhite();
        if (c === 40) token.name += '()';
      }
    } else if (isIdent1(c)) {
      let white = true;
      do {
        if (isSpace(c)) white = true;
        else {
          if (white) {
            token.name += ' ';
            white = false;
          }
          token.name += chr(c);
        }
        c = cppGetc();
      } while (c !== 40 && c !== 59 && c !== EOF);
    } else if (c !== EOF && acceptable.includes(String.fromCharCode(c))) {
      token.name += ' ';
      do {
        token.name += String.fromCharCode(c);
        c = cppGetc();
      } while (c !== EOF && c < 128 && acceptable.includes(String.fromCharCode(c)));
    }
    cppUngetc(c);
    token.type = T_NAME;
    token.keyword = '';
    processName(st);
  }

  function setAccess(st) {
    if (!isMember(st)) return;
    const c = skipToNonWhite();
    if (c === 58) reinitStatement(st, false);
    else cppUngetc(c);
  }

  function processToken(token, st) {
    switch (token.keyword) {
      case '': processName(st); break;
      case '__attribute__': skipParens(); initToken(token); break;
      case 'inline': case 'typename': initToken(token); break;
      case 'catch': skipParens(); skipBraces(); break;
      case 'char': case 'const': case 'constexpr': case 'double': case 'float': case 'int': case 'long':
      case 'short': case 'signed': case 'unsigned': case 'void': case 'volatile': case 'wchar_t':
        st.declaration = D_BASE; break;
      // `enum class` and `enum struct` stay enums
      case 'class': if (st.declaration !== D_ENUM) st.declaration = D_CLASS; break;
      case 'enum': st.declaration = D_ENUM; break;
      case 'struct': if (st.declaration !== D_ENUM) st.declaration = D_STRUCT; break;
      case 'union': st.declaration = D_UNION; break;
      case 'namespace': st.declaration = D_NAMESPACE; break;
      case 'friend': st.scope = S_FRIEND; break;
      case 'goto': case 'return': case 'using': skipStatement(st); break;
      case 'operator': readOperator(st); break;
      case 'private': case 'protected': case 'public': setAccess(st); break;
      case 'virtual': st.virtual = true; break;
      case 'typedef': reinitStatement(st, false); st.scope = S_TYPEDEF; break;
      case 'extern': reinitStatement(st, false); st.scope = S_EXTERN; st.declaration = D_BASE; break;
      case 'static': reinitStatement(st, false); st.scope = S_STATIC; st.declaration = D_BASE; break;
      case 'for': case 'if': case 'switch': case 'while': {
        const c = skipToNonWhite();
        if (c === 40) skipToMatch(40, 41);
        break;
      }
      default: break;
    }
  }

  function restartStatement(st) {
    const save = { ...activeToken(st) };
    reinitStatement(st, false);
    const token = activeToken(st);
    Object.assign(token, save);
    processToken(token, st);
  }

  // ── parentheses ──

  function skipMacro(st) {
    if (prevToken(st, 2).type === T_NAME) retardToken(st);
    skipToMatch(40, 41);
  }

  function processAngleBracket() {
    let c = cppGetc();
    if (c === 62) {
      // `<>`
    } else if (c !== 60 && c !== 61) {
      cppUngetc(c);
      skipToMatch(60, 62);
    } else if (c === 60) {
      c = cppGetc();
      if (c !== 61) cppUngetc(c);
    } else {
      cppUngetc(c);
    }
  }

  function parseParens(st, info) {
    const token = activeToken(st);
    let identifierCount = 0;
    let depth = 1;
    let firstChar = true;

    collecting = true;
    signature = '(';
    do {
      let c = skipToNonWhite();
      sigPut(c);
      switch (c) {
        case 38: case 42:
          info.isPointer = true;
          if (identifierCount === 0) info.isParamList = false;
          initToken(token);
          break;
        case 58:
          break;
        case 46:
          info.isNameCandidate = false;
          c = cppGetc();
          if (c !== 46) cppUngetc(c);
          else {
            c = cppGetc();
            if (c !== 46) cppUngetc(c);
            else signature += '...';
          }
          break;
        case 44:
          info.isNameCandidate = false;
          break;
        case 61:
          info.isNameCandidate = false;
          if (firstChar) {
            info.isParamList = false;
            skipMacro(st);
            depth = 0;
          }
          break;
        case 91:
          skipToMatch(91, 93);
          break;
        case 60:
          processAngleBracket();
          break;
        case 41:
          depth--;
          break;
        case 40:
          if (firstChar) {
            info.isNameCandidate = false;
            cppUngetc(c);
            signature = '';
            skipMacro(st);
            depth = 0;
            signature = signature.slice(0, -1);
          } else if (token.type === T_PAREN_NAME) {
            c = skipToNonWhite();
            if (c === 42) {
              skipToMatch(40, 41);
              c = skipToNonWhite();
              if (c === 40) skipToMatch(40, 41);
              else cppUngetc(c);
            } else {
              cppUngetc(c);
              cppUngetc(40);
              info.nestedArgs = true;
            }
          } else depth++;
          break;
        default:
          if (isIdent1(c)) {
            identifierCount++;
            readIdentifier(token, c);
            if (token.type === T_NAME && info.isNameCandidate) token.type = T_PAREN_NAME;
            else if (token.type === T_KEYWORD && token.keyword !== 'const' && token.keyword !== 'volatile') info.isNameCandidate = false;
          } else {
            info.isParamList = false;
            info.isNameCandidate = false;
            info.invalidContents = true;
          }
          break;
      }
      firstChar = false;
    } while (!info.nestedArgs && depth > 0 && info.isNameCandidate);

    if (!info.nestedArgs) {
      while (depth > 0) {
        skipToMatch(40, 41);
        depth--;
      }
    }
    if (!info.isNameCandidate) initToken(token);
    collecting = false;
  }

  function skipMemInitializerList(token) {
    let c;
    do {
      c = skipToNonWhite();
      while (isIdent1(c) || c === 58) {
        if (c !== 58) readIdentifier(token, c);
        c = skipToNonWhite();
      }
      if (c === 60) {
        skipToMatch(60, 62);
        c = skipToNonWhite();
      }
      if (c === 40) {
        skipToMatch(40, 41);
        c = skipToNonWhite();
      }
    } while (c === 44);
    cppUngetc(c);
  }

  /** Whatever sits between `)` and the body or `;`: const, throw(), attributes, initialisers. */
  function skipPostArgumentStuff(st) {
    const token = activeToken(st);
    let restart = false;
    let done = false;
    let c = skipToNonWhite();
    do {
      switch (c) {
        case 41: break;
        case 58: skipMemInitializerList(token); break;
        case 91: skipToMatch(91, 93); break;
        case 40: skipToMatch(40, 41); break;
        case 59: case 61: case 123: case 125: cppUngetc(c); done = true; break;
        default:
          if (isIdent1(c)) {
            readIdentifier(token, c);
            const k = token.keyword;
            if (k === '__attribute__' || k === 'throw') skipParens();
            else if (k === 'try') {
              // function-try-block
            } else if (k === 'const' || k === 'volatile') {
              if (signature.length > 0) signature += ' ' + token.name;
            } else if (NOT_AFTER_ARGS.has(k)) {
              restart = true;
              done = true;
            } else if (token.type === T_NONE) {
              // ignored
            } else if (token.name === 'override' || token.name === 'final') {
              // C++11 virt-specifiers
            } else {
              // any other word: a macro, or already the next statement
              restart = true;
              done = true;
            }
          }
          break;
      }
      if (!done) {
        c = skipToNonWhite();
        if (c === EOF) done = true;
      }
    } while (!done);

    if (restart) restartStatement(st);
    else setToken(st, T_NONE);
    return c !== EOF;
  }

  function analyzePostParens(st) {
    const c = skipToNonWhite();
    cppUngetc(c);
    if (c === 123 || c === 59 || c === 44 || c === 61) return;
    if (!skipPostArgumentStuff(st)) throw new ParseStop('format');
  }

  function analyzeParens(st) {
    const prev = prevToken(st, 1);
    if (st.inFunction && !st.assignment) st.notVariable = true;
    if (prev.type === T_NONE) return; // e.g. the parentheses of an ignored macro
    const token = activeToken(st);
    const info = { isPointer: false, isParamList: true, isNameCandidate: true, invalidContents: false, nestedArgs: false };
    parseParens(st, info);
    const c = skipToNonWhite();
    cppUngetc(c);
    if (info.invalidContents) reinitStatement(st, false);
    else if (info.isNameCandidate && token.type === T_PAREN_NAME && !st.gotParenName &&
        (!info.isParamList || !st.haveQualifyingName || c === 40 || (c === 61 && !st.virtual) ||
          (st.declaration === D_NONE && (c === 44 || c === 59)))) {
      token.type = T_NAME;
      processName(st);
      st.gotParenName = true;
      if (!(c === 40 && info.nestedArgs)) st.isPointer = info.isPointer;
    } else if (!st.gotArgs && info.isParamList) {
      st.gotArgs = true;
      setToken(st, T_ARGS);
      advanceToken(st);
      if (st.scope !== S_TYPEDEF) analyzePostParens(st);
    } else setToken(st, T_NONE);
  }

  // ── colons and initialisers ──

  function readParents(st) {
    const token = newToken();
    let c;
    do {
      c = skipToNonWhite();
      if (isIdent1(c)) readIdentifier(token, c);
      else if (c === 60) skipToMatch(60, 62);
    } while (c !== 123 && c !== EOF);
    cppUngetc(c);
  }

  function processColon(st) {
    const c = cppGetc();
    if (c === 58) {
      setToken(st, T_DOUBLE_COLON);
      st.haveQualifyingName = false;
      return;
    }
    cppUngetc(c);
    const d = st.declaration;
    if (d === D_CLASS || d === D_STRUCT) readParents(st);
    else if (d === D_ENUM) {
      // `enum E : uint8_t {`: the base type is not looked at
      const x = skipToOneOf(123, 59);
      if (x !== EOF) cppUngetc(x);
    } else if (st.parent !== null && st.parent.declaration === D_STRUCT) {
      // a bit-field
      const x = skipToOneOf(44, 59);
      if (x !== EOF) cppUngetc(x);
    } else {
      const prev = prevToken(st, 1);
      const prev2 = prevToken(st, 2);
      if (prev.keyword === 'default' || prev2.keyword === 'case' || st.parent !== null) reinitStatement(st, false);
    }
  }

  function skipInitializer(st) {
    for (;;) {
      const c = skipToNonWhite();
      if (c === EOF) throw new ParseStop('format');
      if (c === 44 || c === 59) return c;
      if (c === 91) skipToMatch(91, 93);
      else if (c === 40) skipToMatch(40, 41);
      else if (c === 123) skipToMatch(123, 125);
      else if (c === 60) processAngleBracket();
      else if (c === 125) {
        if (insideEnumBody(st)) return c;
        if (!braceFormat) throw new ParseStop('brace');
      }
    }
  }

  function processInitializer(st) {
    const inEnumBody = insideEnumBody(st);
    let c = cppGetc();
    if (c === 61) return;
    cppUngetc(c);
    c = skipInitializer(st);
    st.assignment = true;
    if (c === 59) setToken(st, T_SEMICOLON);
    else if (c === 44) setToken(st, T_COMMA);
    else if (c === 125 && inEnumBody) {
      cppUngetc(c);
      setToken(st, T_COMMA);
    }
    if (st.scope === S_EXTERN) st.scope = S_GLOBAL;
  }

  function parseGeneralToken(st, c) {
    const prev = prevToken(st, 1);
    if (isIdent1(c)) {
      const token = activeToken(st);
      readIdentifier(token, c);
      if (token.type !== T_NONE) processToken(token, st);
      if (st.hasContext && activeToken(st).type === T_NAME && prev.type === T_NAME) {
        st.context = '';
        st.hasContext = false;
      }
    } else if (c === 46 || c === 45) {
      if (!st.assignment) st.notVariable = true;
      if (c === 45) {
        const c2 = cppGetc();
        if (c2 !== 62) cppUngetc(c2);
      }
    } else if (c === 33 || c === 62) {
      const c2 = cppGetc();
      if (c2 !== 61) cppUngetc(c2);
    } else if (c === STRING_SYMBOL && !st.haveQualifyingName && st.scope === S_EXTERN) {
      st.declaration = D_NOMANGLE;
      st.scope = S_GLOBAL;
    }
  }

  function nextToken(st) {
    do {
      const c = skipToNonWhite();
      switch (c) {
        case EOF: throw new ParseStop('eof');
        case 40: analyzeParens(st); break;
        case 60: processAngleBracket(); break;
        case 42: st.haveQualifyingName = false; setToken(st, T_STAR); break;
        case 38: setToken(st, T_AMPERSAND); break;
        case 44: setToken(st, T_COMMA); break;
        case 58: processColon(st); break;
        case 59: setToken(st, T_SEMICOLON); break;
        case 61: processInitializer(st); break;
        case 91: skipToMatch(91, 93); break;
        case 123: setToken(st, T_BRACE_OPEN); break;
        case 125: setToken(st, T_BRACE_CLOSE); break;
        default: parseGeneralToken(st, c); break;
      }
    } while (activeToken(st).type === T_NONE);
  }

  function nest(st, nestLevel) {
    switch (st.declaration) {
      case D_CLASS: case D_ENUM: case D_NAMESPACE: case D_NOMANGLE: case D_STRUCT: case D_UNION:
        createTags(nestLevel, st);
        break;
      case D_FUNCTION:
        st.inFunction = true;
        skipToMatch(123, 125);
        break;
      default:
        skipToMatch(123, 125);
        break;
    }
    advanceToken(st);
    setToken(st, T_BRACE_CLOSE);
  }

  function createTags(nestLevel, parent) {
    const st = newStatement(parent);
    for (;;) {
      nextToken(st);
      const token = activeToken(st);
      if (token.type === T_BRACE_CLOSE) {
        if (nestLevel > 0) break;
        throw new ParseStop('brace');
      } else if (token.type === T_DOUBLE_COLON) {
        const prev = prevToken(st, 1);
        if (prev.type === T_NAME) {
          st.context = st.context.length > 0 ? st.context + '::' + prev.name : prev.name;
          st.hasContext = true;
        }
        advanceToken(st);
      } else {
        tagCheck(st);
        if (token.type === T_BRACE_OPEN) nest(st, nestLevel + 1);
        const t = activeToken(st);
        if (t.type === T_COMMA) reinitStatement(st, true);
        else if (t.type === T_SEMICOLON || (t.type === T_BRACE_CLOSE && !isContextual(st))) reinitStatement(st, false);
        else advanceToken(st);
      }
    }
  }

  let retry = false;
  try {
    createTags(0, null);
  } catch (e) {
    if (!(e instanceof ParseStop)) throw e;
    if (e.reason === 'brace' && !braceFormat) retry = true;
  }
  return { tags, retry };
}

// ───────────────────────── 3. arduino-cli ─────────────────────────

const stripBlanks = (s) => s.replace(/[ \t]/g, '');

/** arduino-cli's comment remover for one line, quirks included (it is not a C lexer). */
function removeComments(text, inComment) {
  let i = text.indexOf('//');
  if (i !== -1) text = text.slice(0, i);
  i = text.indexOf('*/');
  if (i !== -1) {
    const open = text.indexOf('/*');
    const rest = text.slice(i + 1, Math.max(i + 1, text.length - 1));
    if (open !== -1) text = text.slice(0, open) + rest;
    else {
      text = rest;
      inComment = true;
    }
  }
  if (inComment) {
    i = text.indexOf('/*');
    if (i !== -1) {
      text = text.slice(0, i);
      inComment = false;
    } else text = '';
  }
  return [text, inComment];
}

/** arduino-cli's FindCLinkageLines: the lines it takes to be inside an extern "C" block. */
function cLinkageLines(rows) {
  const lines = new Set();
  const decl = 'extern"C"';
  let inScope = false;
  let entering = false;
  let depth = 0;
  for (let i = 0; i < rows.length; i++) {
    const str = stripBlanks(rows[i]);
    if (str.length === 0) continue;
    entering = false;
    if (str.includes(decl)) {
      inScope = true;
      // `extern "C"` alone on its line: the block opens on the next one
      if (str.length === decl.length) entering = true;
    }
    if (inScope) lines.add(i + 1);
    for (const ch of str) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }
    if (depth === 0 && !entering) inScope = false;
  }
  return lines;
}

/**
 * The prototypes arduino-cli would add for these tags, and the line it would
 * add them in front of (0 when the sketch has no function).
 *
 * @param {ReturnType<typeof findTags>} tags
 * @param {string[]} rows  the sketch file, line by line, as Go's bufio.Scanner reads it
 * @returns {{ prototypes: Array<{ line: number, text: string }>, firstLine: number }}
 */
function prototypes(tags, rows) {
  const list = tags.map((t) => ({
    ...t,
    skip: t.kind !== 'function' && t.kind !== 'prototype',
    prototype: t.returnType + ' ' + t.name + t.signature + ';',
    modifiers: '',
  }));

  for (const tag of list) if (!tag.skip && tag.scoped) tag.skip = true;

  for (const tag of list) {
    if (tag.skip) continue;
    if (tag.prototype.startsWith('template')) {
      let code;
      if (tag.code.startsWith('template')) {
        code = tag.code;
        code = code.includes('{') ? code.slice(0, code.indexOf('{')) : code.slice(0, code.lastIndexOf(')') + 1);
      } else {
        // the template header is on a line above: walk up until it is found
        code = tag.code;
        let n = Math.min(tag.line - 1, rows.length);
        let inComment = false;
        while (n > 0 && !code.includes('template')) {
          n--;
          let text;
          [text, inComment] = removeComments(rows[n], inComment);
          code = text + code;
        }
        code = code.slice(0, code.indexOf(')') + 1);
      }
      tag.prototype = code + ';';
      continue;
    }
    if (tag.code.includes('static ')) tag.modifiers = 'static';
  }

  const declared = new Set();
  for (const tag of list) if (tag.kind === 'prototype') declared.add(tag.prototype);
  for (const tag of list) if (declared.has(tag.prototype)) tag.skip = true;

  const seen = new Set();
  for (const tag of list) {
    if (!seen.has(tag.prototype) && !tag.skip) seen.add(tag.prototype);
    else tag.skip = true;
  }

  for (const tag of list) {
    if (tag.skip) continue;
    let code = stripBlanks(tag.code);
    if (!code.includes(')')) {
      // the parameter list runs over several lines: read on in the sketch itself
      let n = tag.line - 1;
      let inComment = false;
      let temp = '';
      [code, inComment] = removeComments(rows[n] ?? '', inComment);
      for (n++; n < rows.length && !temp.includes(')'); n++) {
        [temp, inComment] = removeComments(rows[n], inComment);
        code += temp;
      }
    }
    code = stripBlanks(code);
    const want = stripBlanks(tag.prototype).replace(/;$/, '');
    let found = code.includes(want);
    if (!found) {
      // the return type may be on the line(s) above the name
      code = code.slice(0, code.indexOf(')') + 1);
      const expected = code.length + want.indexOf(code);
      let n = Math.min(tag.line - 1, rows.length);
      let inComment = false;
      while (n > 0 && code.length < expected) {
        n--;
        let text;
        [text, inComment] = removeComments(rows[n], inComment);
        code = stripBlanks(text + code);
      }
      found = code.includes(want);
      if (found) tag.line = n;
    }
    if (!found) tag.skip = true;
  }

  // a function inside what looks like an extern "C" block keeps its C linkage
  if (list.length > 0) {
    const cLines = cLinkageLines(rows);
    for (const tag of list) if (cLines.has(tag.line) && !tag.modifiers.includes('extern "C"')) tag.modifiers += ' extern "C"';
  }

  let firstFunction = -1;
  for (const tag of list) {
    if (tag.kind === 'function' && !tag.scoped) {
      firstFunction = tag.line;
      break;
    }
  }
  // a function used as a value before the first definition pulls the prototypes up to that line:
  // arduino-cli looks for "&name" or "(name)" anywhere in a tag's line, name meaning any function's
  const definedAt = new Map();
  let longest = 0;
  for (const t of list) {
    if (t.kind !== 'function' || t.skip) continue;
    if (!definedAt.has(t.name)) definedAt.set(t.name, []);
    definedAt.get(t.name).push(t.line);
    longest = Math.max(longest, t.name.length);
  }
  const usesFunction = (tag) => {
    const code = tag.code;
    const isFunction = (name) => definedAt.get(name)?.some((l) => l !== tag.line) ?? false;
    for (let i = code.indexOf('&'); i >= 0; i = code.indexOf('&', i + 1)) {
      for (let k = 1; k <= longest && i + k < code.length; k++) if (isFunction(code.substr(i + 1, k))) return true;
    }
    for (let i = code.indexOf('('); i >= 0; i = code.indexOf('(', i + 1)) {
      for (let k = 1; k <= longest && i + 1 + k < code.length; k++) if (code[i + 1 + k] === ')' && isFunction(code.substr(i + 1, k))) return true;
    }
    return false;
  };
  let firstPointer = -1;
  if (definedAt.size > 0) {
    for (const tag of list) {
      if (usesFunction(tag)) {
        firstPointer = tag.line;
        break;
      }
    }
  }
  let firstLine = 0;
  if (firstFunction !== -1 && firstPointer !== -1) firstLine = Math.min(firstFunction, firstPointer);
  else if (firstFunction !== -1) firstLine = firstFunction;
  else if (firstPointer !== -1) firstLine = firstPointer;

  const out = [];
  for (const tag of list) {
    if (tag.skip || tag.prototype.trim() === '') continue;
    out.push({ line: tag.line, text: (tag.modifiers ? tag.modifiers + ' ' : '') + tag.prototype });
  }
  return { prototypes: out, firstLine };
}

// ───────────────────────── the IDE's steps ─────────────────────────

const ARDUINO_H = /^[\t\n\f\r ]*#[\t\n\f\r ]*include[\t\n\f\r ]*[<"]Arduino\.h[>"]/m;

/** The file's lines as Go's bufio.Scanner hands them to arduino-cli. */
function scannerLines(text) {
  const rows = text.split('\n');
  if (rows[rows.length - 1] === '') rows.pop();
  return rows.map((r) => (r.endsWith('\r') ? r.slice(0, -1) : r));
}

/**
 * Turn a sketch into the C++ file the compiler sees, as the Arduino IDE does.
 *
 * `#include <Arduino.h>` and `#line 1` go in front; a prototype is generated
 * for every top-level function that has none, each under a `#line` naming the
 * function's own line, and the block is inserted before the first function.
 * The result is what arduino-cli 1.4.1 writes for the same sketch, apart from
 * the file name in the #line directives.
 *
 * Never throws: a sketch it cannot make sense of is passed through with only
 * the include and #line added, and the compiler reports the problem.
 *
 * @param {string} sketch    the .ino source
 * @param {string} fileName  name used in #line directives and in compiler messages
 * @returns {string} C++ source
 */
export function inoToCpp(sketch, fileName = 'sketch.ino') {
  const main = String(sketch);
  const file = quoteCpp(String(fileName));
  const hasArduinoH = ARDUINO_H.test(main);
  const merged = (hasArduinoH ? '' : '#include <Arduino.h>\n') + '#line 1 ' + file + '\n' + main + '\n';
  try {
    const lineOffset = hasArduinoH ? 1 : 2;
    const pre = preprocess(main, { fileName: String(fileName), arduinoFirst: !hasArduinoH });
    if (pre === null) return merged;
    const { prototypes: protos, firstLine } = prototypes(findTags(pre), scannerLines(main));

    const source = merged.replace(/\r\n?/g, '\n');
    const rows = source.split('\n');
    if (firstLine > rows.length - 1) return merged;

    let section = '';
    if (protos.length > 0) {
      const parts = [];
      for (const p of protos) {
        if (p.text.includes('=')) continue; // a default argument may only be given once
        parts.push('#line ' + p.line + ' ' + file, p.text);
      }
      section = parts.join('\n') + '\n#line ' + firstLine + ' ' + file + '\n';
    }
    const at = rows.slice(0, firstLine + lineOffset - 1).join('\n').length + 1;
    return source.slice(0, at) + section + source.slice(at);
  } catch {
    return merged;
  }
}

// ───────────────────────── the macros a sketch starts with ─────────────────────────
//
// Every macro defined after `#include <Arduino.h>` for the UNO (avr-gcc 7.3.0,
// AVR core 1.8.8), one per line without the "#define", with the comments the
// headers put in them. Generated by test/fixtures/ino/environment.mjs from
// `avr-g++ -E -dD -CC`; binary.h's B0 ... B11111111 are made in code.

// BEGIN ENVIRONMENT
const ENV_COMPILER = String.raw`__STDC__ 1
__cplusplus 201103L
__STDC_UTF_16__ 1
__STDC_UTF_32__ 1
__STDC_HOSTED__ 1
__GNUC__ 7
__GNUC_MINOR__ 3
__GNUC_PATCHLEVEL__ 0
__VERSION__ "7.3.0"
__ATOMIC_RELAXED 0
__ATOMIC_SEQ_CST 5
__ATOMIC_ACQUIRE 2
__ATOMIC_RELEASE 3
__ATOMIC_ACQ_REL 4
__ATOMIC_CONSUME 1
__OPTIMIZE_SIZE__ 1
__OPTIMIZE__ 1
__FINITE_MATH_ONLY__ 0
__SIZEOF_INT__ 2
__SIZEOF_LONG__ 4
__SIZEOF_LONG_LONG__ 8
__SIZEOF_SHORT__ 2
__SIZEOF_FLOAT__ 4
__SIZEOF_DOUBLE__ 4
__SIZEOF_LONG_DOUBLE__ 4
__SIZEOF_SIZE_T__ 2
__CHAR_BIT__ 8
__BIGGEST_ALIGNMENT__ 1
__ORDER_LITTLE_ENDIAN__ 1234
__ORDER_BIG_ENDIAN__ 4321
__ORDER_PDP_ENDIAN__ 3412
__BYTE_ORDER__ __ORDER_LITTLE_ENDIAN__
__FLOAT_WORD_ORDER__ __ORDER_LITTLE_ENDIAN__
__SIZEOF_POINTER__ 2
__GNUG__ 7
__SIZE_TYPE__ unsigned int
__PTRDIFF_TYPE__ int
__WCHAR_TYPE__ int
__WINT_TYPE__ int
__INTMAX_TYPE__ long long int
__UINTMAX_TYPE__ long long unsigned int
__CHAR16_TYPE__ unsigned int
__CHAR32_TYPE__ long unsigned int
__SIG_ATOMIC_TYPE__ char
__INT8_TYPE__ signed char
__INT16_TYPE__ int
__INT32_TYPE__ long int
__INT64_TYPE__ long long int
__UINT8_TYPE__ unsigned char
__UINT16_TYPE__ unsigned int
__UINT32_TYPE__ long unsigned int
__UINT64_TYPE__ long long unsigned int
__INT_LEAST8_TYPE__ signed char
__INT_LEAST16_TYPE__ int
__INT_LEAST32_TYPE__ long int
__INT_LEAST64_TYPE__ long long int
__UINT_LEAST8_TYPE__ unsigned char
__UINT_LEAST16_TYPE__ unsigned int
__UINT_LEAST32_TYPE__ long unsigned int
__UINT_LEAST64_TYPE__ long long unsigned int
__INT_FAST8_TYPE__ signed char
__INT_FAST16_TYPE__ int
__INT_FAST32_TYPE__ long int
__INT_FAST64_TYPE__ long long int
__UINT_FAST8_TYPE__ unsigned char
__UINT_FAST16_TYPE__ unsigned int
__UINT_FAST32_TYPE__ long unsigned int
__UINT_FAST64_TYPE__ long long unsigned int
__INTPTR_TYPE__ int
__UINTPTR_TYPE__ unsigned int
__has_include(STR) __has_include__(STR)
__has_include_next(STR) __has_include_next__(STR)
__GXX_WEAK__ 1
__DEPRECATED 1
__GXX_EXPERIMENTAL_CXX0X__ 1
__cpp_binary_literals 201304
__cpp_hex_float 201603
__cpp_runtime_arrays 198712
__cpp_unicode_characters 200704
__cpp_raw_strings 200710
__cpp_unicode_literals 200710
__cpp_user_defined_literals 200809
__cpp_lambdas 200907
__cpp_constexpr 200704
__cpp_range_based_for 200907
__cpp_static_assert 200410
__cpp_decltype 200707
__cpp_attributes 200809
__cpp_rvalue_reference 200610
__cpp_rvalue_references 200610
__cpp_variadic_templates 200704
__cpp_initializer_lists 200806
__cpp_delegating_constructors 200604
__cpp_nsdmi 200809
__cpp_inheriting_constructors 201511
__cpp_ref_qualifiers 200710
__cpp_alias_templates 200704
__GXX_ABI_VERSION 1011
__USING_SJLJ_EXCEPTIONS__ 1
__SCHAR_MAX__ 0x7f
__SHRT_MAX__ 0x7fff
__INT_MAX__ 0x7fff
__LONG_MAX__ 0x7fffffffL
__LONG_LONG_MAX__ 0x7fffffffffffffffLL
__WCHAR_MAX__ 0x7fff
__WCHAR_MIN__ (-__WCHAR_MAX__ - 1)
__WINT_MAX__ 0x7fff
__WINT_MIN__ (-__WINT_MAX__ - 1)
__PTRDIFF_MAX__ 0x7fff
__SIZE_MAX__ 0xffffU
__SCHAR_WIDTH__ 8
__SHRT_WIDTH__ 16
__INT_WIDTH__ 16
__LONG_WIDTH__ 32
__LONG_LONG_WIDTH__ 64
__WCHAR_WIDTH__ 16
__WINT_WIDTH__ 16
__PTRDIFF_WIDTH__ 16
__SIZE_WIDTH__ 16
__INTMAX_MAX__ 0x7fffffffffffffffLL
__INTMAX_C(c) c ## LL
__UINTMAX_MAX__ 0xffffffffffffffffULL
__UINTMAX_C(c) c ## ULL
__INTMAX_WIDTH__ 64
__SIG_ATOMIC_MAX__ 0x7f
__SIG_ATOMIC_MIN__ (-__SIG_ATOMIC_MAX__ - 1)
__SIG_ATOMIC_WIDTH__ 8
__INT8_MAX__ 0x7f
__INT16_MAX__ 0x7fff
__INT32_MAX__ 0x7fffffffL
__INT64_MAX__ 0x7fffffffffffffffLL
__UINT8_MAX__ 0xff
__UINT16_MAX__ 0xffffU
__UINT32_MAX__ 0xffffffffUL
__UINT64_MAX__ 0xffffffffffffffffULL
__INT_LEAST8_MAX__ 0x7f
__INT8_C(c) c
__INT_LEAST8_WIDTH__ 8
__INT_LEAST16_MAX__ 0x7fff
__INT16_C(c) c
__INT_LEAST16_WIDTH__ 16
__INT_LEAST32_MAX__ 0x7fffffffL
__INT32_C(c) c ## L
__INT_LEAST32_WIDTH__ 32
__INT_LEAST64_MAX__ 0x7fffffffffffffffLL
__INT64_C(c) c ## LL
__INT_LEAST64_WIDTH__ 64
__UINT_LEAST8_MAX__ 0xff
__UINT8_C(c) c
__UINT_LEAST16_MAX__ 0xffffU
__UINT16_C(c) c ## U
__UINT_LEAST32_MAX__ 0xffffffffUL
__UINT32_C(c) c ## UL
__UINT_LEAST64_MAX__ 0xffffffffffffffffULL
__UINT64_C(c) c ## ULL
__INT_FAST8_MAX__ 0x7f
__INT_FAST8_WIDTH__ 8
__INT_FAST16_MAX__ 0x7fff
__INT_FAST16_WIDTH__ 16
__INT_FAST32_MAX__ 0x7fffffffL
__INT_FAST32_WIDTH__ 32
__INT_FAST64_MAX__ 0x7fffffffffffffffLL
__INT_FAST64_WIDTH__ 64
__UINT_FAST8_MAX__ 0xff
__UINT_FAST16_MAX__ 0xffffU
__UINT_FAST32_MAX__ 0xffffffffUL
__UINT_FAST64_MAX__ 0xffffffffffffffffULL
__INTPTR_MAX__ 0x7fff
__INTPTR_WIDTH__ 16
__UINTPTR_MAX__ 0xffffU
__GCC_IEC_559 0
__GCC_IEC_559_COMPLEX 0
__FLT_EVAL_METHOD__ 0
__FLT_EVAL_METHOD_TS_18661_3__ 0
__DEC_EVAL_METHOD__ 2
__FLT_RADIX__ 2
__FLT_MANT_DIG__ 24
__FLT_DIG__ 6
__FLT_MIN_EXP__ (-125)
__FLT_MIN_10_EXP__ (-37)
__FLT_MAX_EXP__ 128
__FLT_MAX_10_EXP__ 38
__FLT_DECIMAL_DIG__ 9
__FLT_MAX__ 3.40282347e+38F
__FLT_MIN__ 1.17549435e-38F
__FLT_EPSILON__ 1.19209290e-7F
__FLT_DENORM_MIN__ 1.40129846e-45F
__FLT_HAS_DENORM__ 1
__FLT_HAS_INFINITY__ 1
__FLT_HAS_QUIET_NAN__ 1
__DBL_MANT_DIG__ 24
__DBL_DIG__ 6
__DBL_MIN_EXP__ (-125)
__DBL_MIN_10_EXP__ (-37)
__DBL_MAX_EXP__ 128
__DBL_MAX_10_EXP__ 38
__DBL_DECIMAL_DIG__ 9
__DBL_MAX__ double(3.40282347e+38L)
__DBL_MIN__ double(1.17549435e-38L)
__DBL_EPSILON__ double(1.19209290e-7L)
__DBL_DENORM_MIN__ double(1.40129846e-45L)
__DBL_HAS_DENORM__ 1
__DBL_HAS_INFINITY__ 1
__DBL_HAS_QUIET_NAN__ 1
__LDBL_MANT_DIG__ 24
__LDBL_DIG__ 6
__LDBL_MIN_EXP__ (-125)
__LDBL_MIN_10_EXP__ (-37)
__LDBL_MAX_EXP__ 128
__LDBL_MAX_10_EXP__ 38
__DECIMAL_DIG__ 9
__LDBL_DECIMAL_DIG__ 9
__LDBL_MAX__ 3.40282347e+38L
__LDBL_MIN__ 1.17549435e-38L
__LDBL_EPSILON__ 1.19209290e-7L
__LDBL_DENORM_MIN__ 1.40129846e-45L
__LDBL_HAS_DENORM__ 1
__LDBL_HAS_INFINITY__ 1
__LDBL_HAS_QUIET_NAN__ 1
__FLT32_MANT_DIG__ 24
__FLT32_DIG__ 6
__FLT32_MIN_EXP__ (-125)
__FLT32_MIN_10_EXP__ (-37)
__FLT32_MAX_EXP__ 128
__FLT32_MAX_10_EXP__ 38
__FLT32_DECIMAL_DIG__ 9
__FLT32_MAX__ 3.40282347e+38F32
__FLT32_MIN__ 1.17549435e-38F32
__FLT32_EPSILON__ 1.19209290e-7F32
__FLT32_DENORM_MIN__ 1.40129846e-45F32
__FLT32_HAS_DENORM__ 1
__FLT32_HAS_INFINITY__ 1
__FLT32_HAS_QUIET_NAN__ 1
__DEC32_MANT_DIG__ 7
__DEC32_MIN_EXP__ (-94)
__DEC32_MAX_EXP__ 97
__DEC32_MIN__ 1E-95DF
__DEC32_MAX__ 9.999999E96DF
__DEC32_EPSILON__ 1E-6DF
__DEC32_SUBNORMAL_MIN__ 0.000001E-95DF
__DEC64_MANT_DIG__ 16
__DEC64_MIN_EXP__ (-382)
__DEC64_MAX_EXP__ 385
__DEC64_MIN__ 1E-383DD
__DEC64_MAX__ 9.999999999999999E384DD
__DEC64_EPSILON__ 1E-15DD
__DEC64_SUBNORMAL_MIN__ 0.000000000000001E-383DD
__DEC128_MANT_DIG__ 34
__DEC128_MIN_EXP__ (-6142)
__DEC128_MAX_EXP__ 6145
__DEC128_MIN__ 1E-6143DL
__DEC128_MAX__ 9.999999999999999999999999999999999E6144DL
__DEC128_EPSILON__ 1E-33DL
__DEC128_SUBNORMAL_MIN__ 0.000000000000000000000000000000001E-6143DL
__SFRACT_FBIT__ 7
__SFRACT_IBIT__ 0
__SFRACT_MIN__ (-0.5HR-0.5HR)
__SFRACT_MAX__ 0X7FP-7HR
__SFRACT_EPSILON__ 0x1P-7HR
__USFRACT_FBIT__ 8
__USFRACT_IBIT__ 0
__USFRACT_MIN__ 0.0UHR
__USFRACT_MAX__ 0XFFP-8UHR
__USFRACT_EPSILON__ 0x1P-8UHR
__FRACT_FBIT__ 15
__FRACT_IBIT__ 0
__FRACT_MIN__ (-0.5R-0.5R)
__FRACT_MAX__ 0X7FFFP-15R
__FRACT_EPSILON__ 0x1P-15R
__UFRACT_FBIT__ 16
__UFRACT_IBIT__ 0
__UFRACT_MIN__ 0.0UR
__UFRACT_MAX__ 0XFFFFP-16UR
__UFRACT_EPSILON__ 0x1P-16UR
__LFRACT_FBIT__ 31
__LFRACT_IBIT__ 0
__LFRACT_MIN__ (-0.5LR-0.5LR)
__LFRACT_MAX__ 0X7FFFFFFFP-31LR
__LFRACT_EPSILON__ 0x1P-31LR
__ULFRACT_FBIT__ 32
__ULFRACT_IBIT__ 0
__ULFRACT_MIN__ 0.0ULR
__ULFRACT_MAX__ 0XFFFFFFFFP-32ULR
__ULFRACT_EPSILON__ 0x1P-32ULR
__LLFRACT_FBIT__ 63
__LLFRACT_IBIT__ 0
__LLFRACT_MIN__ (-0.5LLR-0.5LLR)
__LLFRACT_MAX__ 0X7FFFFFFFFFFFFFFFP-63LLR
__LLFRACT_EPSILON__ 0x1P-63LLR
__ULLFRACT_FBIT__ 64
__ULLFRACT_IBIT__ 0
__ULLFRACT_MIN__ 0.0ULLR
__ULLFRACT_MAX__ 0XFFFFFFFFFFFFFFFFP-64ULLR
__ULLFRACT_EPSILON__ 0x1P-64ULLR
__SACCUM_FBIT__ 7
__SACCUM_IBIT__ 8
__SACCUM_MIN__ (-0X1P7HK-0X1P7HK)
__SACCUM_MAX__ 0X7FFFP-7HK
__SACCUM_EPSILON__ 0x1P-7HK
__USACCUM_FBIT__ 8
__USACCUM_IBIT__ 8
__USACCUM_MIN__ 0.0UHK
__USACCUM_MAX__ 0XFFFFP-8UHK
__USACCUM_EPSILON__ 0x1P-8UHK
__ACCUM_FBIT__ 15
__ACCUM_IBIT__ 16
__ACCUM_MIN__ (-0X1P15K-0X1P15K)
__ACCUM_MAX__ 0X7FFFFFFFP-15K
__ACCUM_EPSILON__ 0x1P-15K
__UACCUM_FBIT__ 16
__UACCUM_IBIT__ 16
__UACCUM_MIN__ 0.0UK
__UACCUM_MAX__ 0XFFFFFFFFP-16UK
__UACCUM_EPSILON__ 0x1P-16UK
__LACCUM_FBIT__ 31
__LACCUM_IBIT__ 32
__LACCUM_MIN__ (-0X1P31LK-0X1P31LK)
__LACCUM_MAX__ 0X7FFFFFFFFFFFFFFFP-31LK
__LACCUM_EPSILON__ 0x1P-31LK
__ULACCUM_FBIT__ 32
__ULACCUM_IBIT__ 32
__ULACCUM_MIN__ 0.0ULK
__ULACCUM_MAX__ 0XFFFFFFFFFFFFFFFFP-32ULK
__ULACCUM_EPSILON__ 0x1P-32ULK
__LLACCUM_FBIT__ 47
__LLACCUM_IBIT__ 16
__LLACCUM_MIN__ (-0X1P15LLK-0X1P15LLK)
__LLACCUM_MAX__ 0X7FFFFFFFFFFFFFFFP-47LLK
__LLACCUM_EPSILON__ 0x1P-47LLK
__ULLACCUM_FBIT__ 48
__ULLACCUM_IBIT__ 16
__ULLACCUM_MIN__ 0.0ULLK
__ULLACCUM_MAX__ 0XFFFFFFFFFFFFFFFFP-48ULLK
__ULLACCUM_EPSILON__ 0x1P-48ULLK
__QQ_FBIT__ 7
__QQ_IBIT__ 0
__HQ_FBIT__ 15
__HQ_IBIT__ 0
__SQ_FBIT__ 31
__SQ_IBIT__ 0
__DQ_FBIT__ 63
__DQ_IBIT__ 0
__TQ_FBIT__ 127
__TQ_IBIT__ 0
__UQQ_FBIT__ 8
__UQQ_IBIT__ 0
__UHQ_FBIT__ 16
__UHQ_IBIT__ 0
__USQ_FBIT__ 32
__USQ_IBIT__ 0
__UDQ_FBIT__ 64
__UDQ_IBIT__ 0
__UTQ_FBIT__ 128
__UTQ_IBIT__ 0
__HA_FBIT__ 7
__HA_IBIT__ 8
__SA_FBIT__ 15
__SA_IBIT__ 16
__DA_FBIT__ 31
__DA_IBIT__ 32
__TA_FBIT__ 47
__TA_IBIT__ 16
__UHA_FBIT__ 8
__UHA_IBIT__ 8
__USA_FBIT__ 16
__USA_IBIT__ 16
__UDA_FBIT__ 32
__UDA_IBIT__ 32
__UTA_FBIT__ 48
__UTA_IBIT__ 16
__REGISTER_PREFIX__ 
__USER_LABEL_PREFIX__ 
__GNUC_STDC_INLINE__ 1
__GCC_ATOMIC_BOOL_LOCK_FREE 1
__GCC_ATOMIC_CHAR_LOCK_FREE 1
__GCC_ATOMIC_CHAR16_T_LOCK_FREE 1
__GCC_ATOMIC_CHAR32_T_LOCK_FREE 1
__GCC_ATOMIC_WCHAR_T_LOCK_FREE 1
__GCC_ATOMIC_SHORT_LOCK_FREE 1
__GCC_ATOMIC_INT_LOCK_FREE 1
__GCC_ATOMIC_LONG_LOCK_FREE 1
__GCC_ATOMIC_LLONG_LOCK_FREE 1
__GCC_ATOMIC_TEST_AND_SET_TRUEVAL 1
__GCC_ATOMIC_POINTER_LOCK_FREE 1
__GCC_HAVE_DWARF2_CFI_ASM 1
__PRAGMA_REDEFINE_EXTNAME 1
__SIZEOF_WCHAR_T__ 2
__SIZEOF_WINT_T__ 2
__SIZEOF_PTRDIFF_T__ 2
__AVR 1
__AVR__ 1
AVR 1
__AVR_ARCH__ 5
__AVR_HAVE_MOVW__ 1
__AVR_HAVE_LPMX__ 1
__AVR_ENHANCED__ 1
__AVR_HAVE_MUL__ 1
__AVR_HAVE_JMP_CALL__ 1
__AVR_MEGA__ 1
__AVR_2_BYTE_PC__ 1
__AVR_HAVE_16BIT_SP__ 1
__AVR_HAVE_SPH__ 1
__AVR_SFR_OFFSET__ 0x20
__WITH_AVRLIBC__ 1
__BUILTIN_AVR_NOP 1
__BUILTIN_AVR_SEI 1
__BUILTIN_AVR_CLI 1
__BUILTIN_AVR_WDR 1
__BUILTIN_AVR_SLEEP 1
__BUILTIN_AVR_SWAP 1
__BUILTIN_AVR_FMUL 1
__BUILTIN_AVR_FMULS 1
__BUILTIN_AVR_FMULSU 1
__BUILTIN_AVR_DELAY_CYCLES 1
__BUILTIN_AVR_NOPS 1
__BUILTIN_AVR_INSERT_BITS 1
__BUILTIN_AVR_FLASH_SEGMENT 1
__BUILTIN_AVR_ABSHR 1
__BUILTIN_AVR_ABSR 1
__BUILTIN_AVR_ABSLR 1
__BUILTIN_AVR_ABSLLR 1
__BUILTIN_AVR_ABSHK 1
__BUILTIN_AVR_ABSK 1
__BUILTIN_AVR_ABSLK 1
__BUILTIN_AVR_ABSLLK 1
__BUILTIN_AVR_ROUNDHR 1
__BUILTIN_AVR_ROUNDR 1
__BUILTIN_AVR_ROUNDLR 1
__BUILTIN_AVR_ROUNDLLR 1
__BUILTIN_AVR_ROUNDUHR 1
__BUILTIN_AVR_ROUNDUR 1
__BUILTIN_AVR_ROUNDULR 1
__BUILTIN_AVR_ROUNDULLR 1
__BUILTIN_AVR_ROUNDHK 1
__BUILTIN_AVR_ROUNDK 1
__BUILTIN_AVR_ROUNDLK 1
__BUILTIN_AVR_ROUNDLLK 1
__BUILTIN_AVR_ROUNDUHK 1
__BUILTIN_AVR_ROUNDUK 1
__BUILTIN_AVR_ROUNDULK 1
__BUILTIN_AVR_ROUNDULLK 1
__BUILTIN_AVR_COUNTLSHR 1
__BUILTIN_AVR_COUNTLSR 1
__BUILTIN_AVR_COUNTLSLR 1
__BUILTIN_AVR_COUNTLSLLR 1
__BUILTIN_AVR_COUNTLSUHR 1
__BUILTIN_AVR_COUNTLSUR 1
__BUILTIN_AVR_COUNTLSULR 1
__BUILTIN_AVR_COUNTLSULLR 1
__BUILTIN_AVR_COUNTLSHK 1
__BUILTIN_AVR_COUNTLSK 1
__BUILTIN_AVR_COUNTLSLK 1
__BUILTIN_AVR_COUNTLSLLK 1
__BUILTIN_AVR_COUNTLSUHK 1
__BUILTIN_AVR_COUNTLSUK 1
__BUILTIN_AVR_COUNTLSULK 1
__BUILTIN_AVR_COUNTLSULLK 1
__BUILTIN_AVR_BITSHR 1
__BUILTIN_AVR_BITSR 1
__BUILTIN_AVR_BITSLR 1
__BUILTIN_AVR_BITSLLR 1
__BUILTIN_AVR_BITSUHR 1
__BUILTIN_AVR_BITSUR 1
__BUILTIN_AVR_BITSULR 1
__BUILTIN_AVR_BITSULLR 1
__BUILTIN_AVR_BITSHK 1
__BUILTIN_AVR_BITSK 1
__BUILTIN_AVR_BITSLK 1
__BUILTIN_AVR_BITSLLK 1
__BUILTIN_AVR_BITSUHK 1
__BUILTIN_AVR_BITSUK 1
__BUILTIN_AVR_BITSULK 1
__BUILTIN_AVR_BITSULLK 1
__BUILTIN_AVR_HRBITS 1
__BUILTIN_AVR_RBITS 1
__BUILTIN_AVR_LRBITS 1
__BUILTIN_AVR_LLRBITS 1
__BUILTIN_AVR_UHRBITS 1
__BUILTIN_AVR_URBITS 1
__BUILTIN_AVR_ULRBITS 1
__BUILTIN_AVR_ULLRBITS 1
__BUILTIN_AVR_HKBITS 1
__BUILTIN_AVR_KBITS 1
__BUILTIN_AVR_LKBITS 1
__BUILTIN_AVR_LLKBITS 1
__BUILTIN_AVR_UHKBITS 1
__BUILTIN_AVR_UKBITS 1
__BUILTIN_AVR_ULKBITS 1
__BUILTIN_AVR_ULLKBITS 1
__BUILTIN_AVR_ABSFX 1
__BUILTIN_AVR_ROUNDFX 1
__BUILTIN_AVR_COUNTLSFX 1
__INT24_MAX__ 8388607L
__INT24_MIN__ (-__INT24_MAX__-1)
__UINT24_MAX__ 16777215UL
__ELF__ 1`;
const ENV_COMMAND_LINE = String.raw`__AVR_ATmega328P__ 1
__AVR_DEVICE_NAME__ atmega328p
F_CPU 16000000L
ARDUINO 10607
ARDUINO_AVR_UNO 1
ARDUINO_ARCH_AVR 1`;
const ENV_SYSTEM = String.raw`_STDLIB_H_ 1
__ptr_t void *
__ATTR_CONST__ __attribute__((__const__))
__ATTR_MALLOC__ __attribute__((__malloc__))
__ATTR_NORETURN__ __attribute__((__noreturn__))
__ATTR_PURE__ __attribute__((__pure__))
__ATTR_GNU_INLINE__ __attribute__((__gnu_inline__))
labs(__i) __builtin_labs(__i)
RAND_MAX 0x7FFF
RANDOM_MAX 0x7FFFFFFF
DTOSTR_ALWAYS_SIGN 0x01 /* put '+' or ' ' for positives */
DTOSTR_PLUS_SIGN 0x02 /* put '+' rather than ' ' */
DTOSTR_UPPERCASE 0x04 /* put 'E' rather 'e' */
EXIT_SUCCESS 0
EXIT_FAILURE 1
_STRING_H_ 1
_FFS(x) (1 + (((x) & 1) == 0) + (((x) & 3) == 0) + (((x) & 7) == 0) + (((x) & 017) == 0) + (((x) & 037) == 0) + (((x) & 077) == 0) + (((x) & 0177) == 0) + (((x) & 0377) == 0) + (((x) & 0777) == 0) + (((x) & 01777) == 0) + (((x) & 03777) == 0) + (((x) & 07777) == 0) + (((x) & 017777) == 0) + (((x) & 037777) == 0) + (((x) & 077777) == 0) - (((x) & 0177777) == 0) * 16)
__MATH_H 
M_E 2.7182818284590452354
M_LOG2E 1.4426950408889634074 /* log_2 e */
M_LOG10E 0.43429448190325182765 /* log_10 e */
M_LN2 0.69314718055994530942 /* log_e 2 */
M_LN10 2.30258509299404568402 /* log_e 10 */
M_PI 3.14159265358979323846 /* pi */
M_PI_2 1.57079632679489661923 /* pi/2 */
M_PI_4 0.78539816339744830962 /* pi/4 */
M_1_PI 0.31830988618379067154 /* 1/pi */
M_2_PI 0.63661977236758134308 /* 2/pi */
M_2_SQRTPI 1.12837916709551257390 /* 2/sqrt(pi) */
M_SQRT2 1.41421356237309504880 /* sqrt(2) */
M_SQRT1_2 0.70710678118654752440 /* 1/sqrt(2) */
NAN __builtin_nan("")
INFINITY __builtin_inf()
cosf cos /**< The alias for cos().	*/
sinf sin /**< The alias for sin().	*/
tanf tan /**< The alias for tan().	*/
fabsf fabs /**< The alias for fabs().	*/
fmodf fmod /**< The alias for fmod().	*/
cbrtf cbrt /**< The alias for cbrt().	*/
hypotf hypot /**< The alias for hypot().	*/
squaref square /**< The alias for square().	*/
floorf floor /**< The alias for floor().	*/
ceilf ceil /**< The alias for ceil().	*/
frexpf frexp /**< The alias for frexp().	*/
ldexpf ldexp /**< The alias for ldexp().	*/
expf exp /**< The alias for exp().	*/
coshf cosh /**< The alias for cosh().	*/
sinhf sinh /**< The alias for sinh().	*/
tanhf tanh /**< The alias for tanh().	*/
acosf acos /**< The alias for acos().	*/
asinf asin /**< The alias for asin().	*/
atanf atan /**< The alias for atan().	*/
atan2f atan2 /**< The alias for atan2().	*/
logf log /**< The alias for log().	*/
log10f log10 /**< The alias for log10().	*/
powf pow /**< The alias for pow().	*/
isnanf isnan /**< The alias for isnan().	*/
isinff isinf /**< The alias for isinf().	*/
isfinitef isfinite /**< The alias for isfinite().	*/
copysignf copysign /**< The alias for copysign().	*/
signbitf signbit /**< The alias for signbit().	*/
fdimf fdim /**< The alias for fdim().	*/
fmaf fma /**< The alias for fma().	*/
fmaxf fmax /**< The alias for fmax().	*/
fminf fmin /**< The alias for fmin().	*/
truncf trunc /**< The alias for trunc().	*/
roundf round /**< The alias for round().	*/
lroundf lround /**< The alias for lround().	*/
lrintf lrint /**< The alias for lrint().	*/
__PGMSPACE_H_ 1
__INTTYPES_H_ 
PRId8 "d"
PRIdLEAST8 "d"
PRIdFAST8 "d"
PRIi8 "i"
PRIiLEAST8 "i"
PRIiFAST8 "i"
PRId16 "d"
PRIdLEAST16 "d"
PRIdFAST16 "d"
PRIi16 "i"
PRIiLEAST16 "i"
PRIiFAST16 "i"
PRId32 "ld"
PRIdLEAST32 "ld"
PRIdFAST32 "ld"
PRIi32 "li"
PRIiLEAST32 "li"
PRIiFAST32 "li"
PRIdPTR PRId16
PRIiPTR PRIi16
PRIo8 "o"
PRIoLEAST8 "o"
PRIoFAST8 "o"
PRIu8 "u"
PRIuLEAST8 "u"
PRIuFAST8 "u"
PRIx8 "x"
PRIxLEAST8 "x"
PRIxFAST8 "x"
PRIX8 "X"
PRIXLEAST8 "X"
PRIXFAST8 "X"
PRIo16 "o"
PRIoLEAST16 "o"
PRIoFAST16 "o"
PRIu16 "u"
PRIuLEAST16 "u"
PRIuFAST16 "u"
PRIx16 "x"
PRIxLEAST16 "x"
PRIxFAST16 "x"
PRIX16 "X"
PRIXLEAST16 "X"
PRIXFAST16 "X"
PRIo32 "lo"
PRIoLEAST32 "lo"
PRIoFAST32 "lo"
PRIu32 "lu"
PRIuLEAST32 "lu"
PRIuFAST32 "lu"
PRIx32 "lx"
PRIxLEAST32 "lx"
PRIxFAST32 "lx"
PRIX32 "lX"
PRIXLEAST32 "lX"
PRIXFAST32 "lX"
PRIoPTR PRIo16
PRIuPTR PRIu16
PRIxPTR PRIx16
PRIXPTR PRIX16
SCNd8 "hhd"
SCNdLEAST8 "hhd"
SCNdFAST8 "hhd"
SCNi8 "hhi"
SCNiLEAST8 "hhi"
SCNiFAST8 "hhi"
SCNd16 "d"
SCNdLEAST16 "d"
SCNdFAST16 "d"
SCNi16 "i"
SCNiLEAST16 "i"
SCNiFAST16 "i"
SCNd32 "ld"
SCNdLEAST32 "ld"
SCNdFAST32 "ld"
SCNi32 "li"
SCNiLEAST32 "li"
SCNiFAST32 "li"
SCNdPTR SCNd16
SCNiPTR SCNi16
SCNo8 "hho"
SCNoLEAST8 "hho"
SCNoFAST8 "hho"
SCNu8 "hhu"
SCNuLEAST8 "hhu"
SCNuFAST8 "hhu"
SCNx8 "hhx"
SCNxLEAST8 "hhx"
SCNxFAST8 "hhx"
SCNo16 "o"
SCNoLEAST16 "o"
SCNoFAST16 "o"
SCNu16 "u"
SCNuLEAST16 "u"
SCNuFAST16 "u"
SCNx16 "x"
SCNxLEAST16 "x"
SCNxFAST16 "x"
SCNo32 "lo"
SCNoLEAST32 "lo"
SCNoFAST32 "lo"
SCNu32 "lu"
SCNuLEAST32 "lu"
SCNuFAST32 "lu"
SCNx32 "lx"
SCNxLEAST32 "lx"
SCNxFAST32 "lx"
SCNoPTR SCNo16
SCNuPTR SCNu16
SCNxPTR SCNx16
_AVR_IO_H_ 
_AVR_SFR_DEFS_H_ 1
_SFR_ASM_COMPAT 0
_MMIO_BYTE(mem_addr) (*(volatile uint8_t *)(mem_addr))
_MMIO_WORD(mem_addr) (*(volatile uint16_t *)(mem_addr))
_MMIO_DWORD(mem_addr) (*(volatile uint32_t *)(mem_addr))
__SFR_OFFSET 0x20
_SFR_MEM8(mem_addr) _MMIO_BYTE(mem_addr)
_SFR_MEM16(mem_addr) _MMIO_WORD(mem_addr)
_SFR_MEM32(mem_addr) _MMIO_DWORD(mem_addr)
_SFR_IO8(io_addr) _MMIO_BYTE((io_addr) + __SFR_OFFSET)
_SFR_IO16(io_addr) _MMIO_WORD((io_addr) + __SFR_OFFSET)
_SFR_MEM_ADDR(sfr) ((uint16_t) &(sfr))
_SFR_IO_ADDR(sfr) (_SFR_MEM_ADDR(sfr) - __SFR_OFFSET)
_SFR_IO_REG_P(sfr) (_SFR_MEM_ADDR(sfr) < 0x40 + __SFR_OFFSET)
_SFR_ADDR(sfr) _SFR_MEM_ADDR(sfr)
_SFR_BYTE(sfr) _MMIO_BYTE(_SFR_ADDR(sfr))
_SFR_WORD(sfr) _MMIO_WORD(_SFR_ADDR(sfr))
_SFR_DWORD(sfr) _MMIO_DWORD(_SFR_ADDR(sfr))
_BV(bit) (1 << (bit))
_VECTOR(N) __vector_ ## N
bit_is_set(sfr,bit) (_SFR_BYTE(sfr) & _BV(bit))
bit_is_clear(sfr,bit) (!(_SFR_BYTE(sfr) & _BV(bit)))
loop_until_bit_is_set(sfr,bit) do { } while (bit_is_clear(sfr, bit))
loop_until_bit_is_clear(sfr,bit) do { } while (bit_is_set(sfr, bit))
_AVR_IOXXX_H_ "iom328p.h"
_AVR_IOM328P_H_ 1
PINB _SFR_IO8(0x03)
PINB0 0
PINB1 1
PINB2 2
PINB3 3
PINB4 4
PINB5 5
PINB6 6
PINB7 7
DDRB _SFR_IO8(0x04)
DDB0 0
DDB1 1
DDB2 2
DDB3 3
DDB4 4
DDB5 5
DDB6 6
DDB7 7
PORTB _SFR_IO8(0x05)
PORTB0 0
PORTB1 1
PORTB2 2
PORTB3 3
PORTB4 4
PORTB5 5
PORTB6 6
PORTB7 7
PINC _SFR_IO8(0x06)
PINC0 0
PINC1 1
PINC2 2
PINC3 3
PINC4 4
PINC5 5
PINC6 6
DDRC _SFR_IO8(0x07)
DDC0 0
DDC1 1
DDC2 2
DDC3 3
DDC4 4
DDC5 5
DDC6 6
PORTC _SFR_IO8(0x08)
PORTC0 0
PORTC1 1
PORTC2 2
PORTC3 3
PORTC4 4
PORTC5 5
PORTC6 6
PIND _SFR_IO8(0x09)
PIND0 0
PIND1 1
PIND2 2
PIND3 3
PIND4 4
PIND5 5
PIND6 6
PIND7 7
DDRD _SFR_IO8(0x0A)
DDD0 0
DDD1 1
DDD2 2
DDD3 3
DDD4 4
DDD5 5
DDD6 6
DDD7 7
PORTD _SFR_IO8(0x0B)
PORTD0 0
PORTD1 1
PORTD2 2
PORTD3 3
PORTD4 4
PORTD5 5
PORTD6 6
PORTD7 7
TIFR0 _SFR_IO8(0x15)
TOV0 0
OCF0A 1
OCF0B 2
TIFR1 _SFR_IO8(0x16)
TOV1 0
OCF1A 1
OCF1B 2
ICF1 5
TIFR2 _SFR_IO8(0x17)
TOV2 0
OCF2A 1
OCF2B 2
PCIFR _SFR_IO8(0x1B)
PCIF0 0
PCIF1 1
PCIF2 2
EIFR _SFR_IO8(0x1C)
INTF0 0
INTF1 1
EIMSK _SFR_IO8(0x1D)
INT0 0
INT1 1
GPIOR0 _SFR_IO8(0x1E)
GPIOR00 0
GPIOR01 1
GPIOR02 2
GPIOR03 3
GPIOR04 4
GPIOR05 5
GPIOR06 6
GPIOR07 7
EECR _SFR_IO8(0x1F)
EERE 0
EEPE 1
EEMPE 2
EERIE 3
EEPM0 4
EEPM1 5
EEDR _SFR_IO8(0x20)
EEDR0 0
EEDR1 1
EEDR2 2
EEDR3 3
EEDR4 4
EEDR5 5
EEDR6 6
EEDR7 7
EEAR _SFR_IO16(0x21)
EEARL _SFR_IO8(0x21)
EEAR0 0
EEAR1 1
EEAR2 2
EEAR3 3
EEAR4 4
EEAR5 5
EEAR6 6
EEAR7 7
EEARH _SFR_IO8(0x22)
EEAR8 0
EEAR9 1
_EEPROM_REG_LOCATIONS_ 1F2021
GTCCR _SFR_IO8(0x23)
PSRSYNC 0
PSRASY 1
TSM 7
TCCR0A _SFR_IO8(0x24)
WGM00 0
WGM01 1
COM0B0 4
COM0B1 5
COM0A0 6
COM0A1 7
TCCR0B _SFR_IO8(0x25)
CS00 0
CS01 1
CS02 2
WGM02 3
FOC0B 6
FOC0A 7
TCNT0 _SFR_IO8(0x26)
TCNT0_0 0
TCNT0_1 1
TCNT0_2 2
TCNT0_3 3
TCNT0_4 4
TCNT0_5 5
TCNT0_6 6
TCNT0_7 7
OCR0A _SFR_IO8(0x27)
OCR0A_0 0
OCR0A_1 1
OCR0A_2 2
OCR0A_3 3
OCR0A_4 4
OCR0A_5 5
OCR0A_6 6
OCR0A_7 7
OCR0B _SFR_IO8(0x28)
OCR0B_0 0
OCR0B_1 1
OCR0B_2 2
OCR0B_3 3
OCR0B_4 4
OCR0B_5 5
OCR0B_6 6
OCR0B_7 7
GPIOR1 _SFR_IO8(0x2A)
GPIOR10 0
GPIOR11 1
GPIOR12 2
GPIOR13 3
GPIOR14 4
GPIOR15 5
GPIOR16 6
GPIOR17 7
GPIOR2 _SFR_IO8(0x2B)
GPIOR20 0
GPIOR21 1
GPIOR22 2
GPIOR23 3
GPIOR24 4
GPIOR25 5
GPIOR26 6
GPIOR27 7
SPCR _SFR_IO8(0x2C)
SPR0 0
SPR1 1
CPHA 2
CPOL 3
MSTR 4
DORD 5
SPE 6
SPIE 7
SPSR _SFR_IO8(0x2D)
SPI2X 0
WCOL 6
SPIF 7
SPDR _SFR_IO8(0x2E)
SPDR0 0
SPDR1 1
SPDR2 2
SPDR3 3
SPDR4 4
SPDR5 5
SPDR6 6
SPDR7 7
ACSR _SFR_IO8(0x30)
ACIS0 0
ACIS1 1
ACIC 2
ACIE 3
ACI 4
ACO 5
ACBG 6
ACD 7
SMCR _SFR_IO8(0x33)
SE 0
SM0 1
SM1 2
SM2 3
MCUSR _SFR_IO8(0x34)
PORF 0
EXTRF 1
BORF 2
WDRF 3
MCUCR _SFR_IO8(0x35)
IVCE 0
IVSEL 1
PUD 4
BODSE 5
BODS 6
SPMCSR _SFR_IO8(0x37)
SELFPRGEN 0 /* only for backwards compatibility with previous

		     * avr-libc versions; not an official name */
SPMEN 0
PGERS 1
PGWRT 2
BLBSET 3
RWWSRE 4
SIGRD 5
RWWSB 6
SPMIE 7
WDTCSR _SFR_MEM8(0x60)
WDP0 0
WDP1 1
WDP2 2
WDE 3
WDCE 4
WDP3 5
WDIE 6
WDIF 7
CLKPR _SFR_MEM8(0x61)
CLKPS0 0
CLKPS1 1
CLKPS2 2
CLKPS3 3
CLKPCE 7
PRR _SFR_MEM8(0x64)
PRADC 0
PRUSART0 1
PRSPI 2
PRTIM1 3
PRTIM0 5
PRTIM2 6
PRTWI 7
__AVR_HAVE_PRR ((1<<PRADC)|(1<<PRUSART0)|(1<<PRSPI)|(1<<PRTIM1)|(1<<PRTIM0)|(1<<PRTIM2)|(1<<PRTWI))
__AVR_HAVE_PRR_PRADC 
__AVR_HAVE_PRR_PRUSART0 
__AVR_HAVE_PRR_PRSPI 
__AVR_HAVE_PRR_PRTIM1 
__AVR_HAVE_PRR_PRTIM0 
__AVR_HAVE_PRR_PRTIM2 
__AVR_HAVE_PRR_PRTWI 
OSCCAL _SFR_MEM8(0x66)
CAL0 0
CAL1 1
CAL2 2
CAL3 3
CAL4 4
CAL5 5
CAL6 6
CAL7 7
PCICR _SFR_MEM8(0x68)
PCIE0 0
PCIE1 1
PCIE2 2
EICRA _SFR_MEM8(0x69)
ISC00 0
ISC01 1
ISC10 2
ISC11 3
PCMSK0 _SFR_MEM8(0x6B)
PCINT0 0
PCINT1 1
PCINT2 2
PCINT3 3
PCINT4 4
PCINT5 5
PCINT6 6
PCINT7 7
PCMSK1 _SFR_MEM8(0x6C)
PCINT8 0
PCINT9 1
PCINT10 2
PCINT11 3
PCINT12 4
PCINT13 5
PCINT14 6
PCMSK2 _SFR_MEM8(0x6D)
PCINT16 0
PCINT17 1
PCINT18 2
PCINT19 3
PCINT20 4
PCINT21 5
PCINT22 6
PCINT23 7
TIMSK0 _SFR_MEM8(0x6E)
TOIE0 0
OCIE0A 1
OCIE0B 2
TIMSK1 _SFR_MEM8(0x6F)
TOIE1 0
OCIE1A 1
OCIE1B 2
ICIE1 5
TIMSK2 _SFR_MEM8(0x70)
TOIE2 0
OCIE2A 1
OCIE2B 2
ADC _SFR_MEM16(0x78)
ADCW _SFR_MEM16(0x78)
ADCL _SFR_MEM8(0x78)
ADCL0 0
ADCL1 1
ADCL2 2
ADCL3 3
ADCL4 4
ADCL5 5
ADCL6 6
ADCL7 7
ADCH _SFR_MEM8(0x79)
ADCH0 0
ADCH1 1
ADCH2 2
ADCH3 3
ADCH4 4
ADCH5 5
ADCH6 6
ADCH7 7
ADCSRA _SFR_MEM8(0x7A)
ADPS0 0
ADPS1 1
ADPS2 2
ADIE 3
ADIF 4
ADATE 5
ADSC 6
ADEN 7
ADCSRB _SFR_MEM8(0x7B)
ADTS0 0
ADTS1 1
ADTS2 2
ACME 6
ADMUX _SFR_MEM8(0x7C)
MUX0 0
MUX1 1
MUX2 2
MUX3 3
ADLAR 5
REFS0 6
REFS1 7
DIDR0 _SFR_MEM8(0x7E)
ADC0D 0
ADC1D 1
ADC2D 2
ADC3D 3
ADC4D 4
ADC5D 5
DIDR1 _SFR_MEM8(0x7F)
AIN0D 0
AIN1D 1
TCCR1A _SFR_MEM8(0x80)
WGM10 0
WGM11 1
COM1B0 4
COM1B1 5
COM1A0 6
COM1A1 7
TCCR1B _SFR_MEM8(0x81)
CS10 0
CS11 1
CS12 2
WGM12 3
WGM13 4
ICES1 6
ICNC1 7
TCCR1C _SFR_MEM8(0x82)
FOC1B 6
FOC1A 7
TCNT1 _SFR_MEM16(0x84)
TCNT1L _SFR_MEM8(0x84)
TCNT1L0 0
TCNT1L1 1
TCNT1L2 2
TCNT1L3 3
TCNT1L4 4
TCNT1L5 5
TCNT1L6 6
TCNT1L7 7
TCNT1H _SFR_MEM8(0x85)
TCNT1H0 0
TCNT1H1 1
TCNT1H2 2
TCNT1H3 3
TCNT1H4 4
TCNT1H5 5
TCNT1H6 6
TCNT1H7 7
ICR1 _SFR_MEM16(0x86)
ICR1L _SFR_MEM8(0x86)
ICR1L0 0
ICR1L1 1
ICR1L2 2
ICR1L3 3
ICR1L4 4
ICR1L5 5
ICR1L6 6
ICR1L7 7
ICR1H _SFR_MEM8(0x87)
ICR1H0 0
ICR1H1 1
ICR1H2 2
ICR1H3 3
ICR1H4 4
ICR1H5 5
ICR1H6 6
ICR1H7 7
OCR1A _SFR_MEM16(0x88)
OCR1AL _SFR_MEM8(0x88)
OCR1AL0 0
OCR1AL1 1
OCR1AL2 2
OCR1AL3 3
OCR1AL4 4
OCR1AL5 5
OCR1AL6 6
OCR1AL7 7
OCR1AH _SFR_MEM8(0x89)
OCR1AH0 0
OCR1AH1 1
OCR1AH2 2
OCR1AH3 3
OCR1AH4 4
OCR1AH5 5
OCR1AH6 6
OCR1AH7 7
OCR1B _SFR_MEM16(0x8A)
OCR1BL _SFR_MEM8(0x8A)
OCR1BL0 0
OCR1BL1 1
OCR1BL2 2
OCR1BL3 3
OCR1BL4 4
OCR1BL5 5
OCR1BL6 6
OCR1BL7 7
OCR1BH _SFR_MEM8(0x8B)
OCR1BH0 0
OCR1BH1 1
OCR1BH2 2
OCR1BH3 3
OCR1BH4 4
OCR1BH5 5
OCR1BH6 6
OCR1BH7 7
TCCR2A _SFR_MEM8(0xB0)
WGM20 0
WGM21 1
COM2B0 4
COM2B1 5
COM2A0 6
COM2A1 7
TCCR2B _SFR_MEM8(0xB1)
CS20 0
CS21 1
CS22 2
WGM22 3
FOC2B 6
FOC2A 7
TCNT2 _SFR_MEM8(0xB2)
TCNT2_0 0
TCNT2_1 1
TCNT2_2 2
TCNT2_3 3
TCNT2_4 4
TCNT2_5 5
TCNT2_6 6
TCNT2_7 7
OCR2A _SFR_MEM8(0xB3)
OCR2B _SFR_MEM8(0xB4)
OCR2_0 0
OCR2_1 1
OCR2_2 2
OCR2_3 3
OCR2_4 4
OCR2_5 5
OCR2_6 6
OCR2_7 7
ASSR _SFR_MEM8(0xB6)
TCR2BUB 0
TCR2AUB 1
OCR2BUB 2
OCR2AUB 3
TCN2UB 4
AS2 5
EXCLK 6
TWBR _SFR_MEM8(0xB8)
TWBR0 0
TWBR1 1
TWBR2 2
TWBR3 3
TWBR4 4
TWBR5 5
TWBR6 6
TWBR7 7
TWSR _SFR_MEM8(0xB9)
TWPS0 0
TWPS1 1
TWS3 3
TWS4 4
TWS5 5
TWS6 6
TWS7 7
TWAR _SFR_MEM8(0xBA)
TWGCE 0
TWA0 1
TWA1 2
TWA2 3
TWA3 4
TWA4 5
TWA5 6
TWA6 7
TWDR _SFR_MEM8(0xBB)
TWD0 0
TWD1 1
TWD2 2
TWD3 3
TWD4 4
TWD5 5
TWD6 6
TWD7 7
TWCR _SFR_MEM8(0xBC)
TWIE 0
TWEN 2
TWWC 3
TWSTO 4
TWSTA 5
TWEA 6
TWINT 7
TWAMR _SFR_MEM8(0xBD)
TWAM0 0
TWAM1 1
TWAM2 2
TWAM3 3
TWAM4 4
TWAM5 5
TWAM6 6
UCSR0A _SFR_MEM8(0xC0)
MPCM0 0
U2X0 1
UPE0 2
DOR0 3
FE0 4
UDRE0 5
TXC0 6
RXC0 7
UCSR0B _SFR_MEM8(0xC1)
TXB80 0
RXB80 1
UCSZ02 2
TXEN0 3
RXEN0 4
UDRIE0 5
TXCIE0 6
RXCIE0 7
UCSR0C _SFR_MEM8(0xC2)
UCPOL0 0
UCSZ00 1
UCPHA0 1
UCSZ01 2
UDORD0 2
USBS0 3
UPM00 4
UPM01 5
UMSEL00 6
UMSEL01 7
UBRR0 _SFR_MEM16(0xC4)
UBRR0L _SFR_MEM8(0xC4)
UBRR0_0 0
UBRR0_1 1
UBRR0_2 2
UBRR0_3 3
UBRR0_4 4
UBRR0_5 5
UBRR0_6 6
UBRR0_7 7
UBRR0H _SFR_MEM8(0xC5)
UBRR0_8 0
UBRR0_9 1
UBRR0_10 2
UBRR0_11 3
UDR0 _SFR_MEM8(0xC6)
UDR0_0 0
UDR0_1 1
UDR0_2 2
UDR0_3 3
UDR0_4 4
UDR0_5 5
UDR0_6 6
UDR0_7 7
INT0_vect_num 1
INT0_vect _VECTOR(1) /* External Interrupt Request 0 */
INT1_vect_num 2
INT1_vect _VECTOR(2) /* External Interrupt Request 1 */
PCINT0_vect_num 3
PCINT0_vect _VECTOR(3) /* Pin Change Interrupt Request 0 */
PCINT1_vect_num 4
PCINT1_vect _VECTOR(4) /* Pin Change Interrupt Request 0 */
PCINT2_vect_num 5
PCINT2_vect _VECTOR(5) /* Pin Change Interrupt Request 1 */
WDT_vect_num 6
WDT_vect _VECTOR(6) /* Watchdog Time-out Interrupt */
TIMER2_COMPA_vect_num 7
TIMER2_COMPA_vect _VECTOR(7) /* Timer/Counter2 Compare Match A */
TIMER2_COMPB_vect_num 8
TIMER2_COMPB_vect _VECTOR(8) /* Timer/Counter2 Compare Match A */
TIMER2_OVF_vect_num 9
TIMER2_OVF_vect _VECTOR(9) /* Timer/Counter2 Overflow */
TIMER1_CAPT_vect_num 10
TIMER1_CAPT_vect _VECTOR(10) /* Timer/Counter1 Capture Event */
TIMER1_COMPA_vect_num 11
TIMER1_COMPA_vect _VECTOR(11) /* Timer/Counter1 Compare Match A */
TIMER1_COMPB_vect_num 12
TIMER1_COMPB_vect _VECTOR(12) /* Timer/Counter1 Compare Match B */
TIMER1_OVF_vect_num 13
TIMER1_OVF_vect _VECTOR(13) /* Timer/Counter1 Overflow */
TIMER0_COMPA_vect_num 14
TIMER0_COMPA_vect _VECTOR(14) /* TimerCounter0 Compare Match A */
TIMER0_COMPB_vect_num 15
TIMER0_COMPB_vect _VECTOR(15) /* TimerCounter0 Compare Match B */
TIMER0_OVF_vect_num 16
TIMER0_OVF_vect _VECTOR(16) /* Timer/Couner0 Overflow */
SPI_STC_vect_num 17
SPI_STC_vect _VECTOR(17) /* SPI Serial Transfer Complete */
USART_RX_vect_num 18
USART_RX_vect _VECTOR(18) /* USART Rx Complete */
USART_UDRE_vect_num 19
USART_UDRE_vect _VECTOR(19) /* USART, Data Register Empty */
USART_TX_vect_num 20
USART_TX_vect _VECTOR(20) /* USART Tx Complete */
ADC_vect_num 21
ADC_vect _VECTOR(21) /* ADC Conversion Complete */
EE_READY_vect_num 22
EE_READY_vect _VECTOR(22) /* EEPROM Ready */
ANALOG_COMP_vect_num 23
ANALOG_COMP_vect _VECTOR(23) /* Analog Comparator */
TWI_vect_num 24
TWI_vect _VECTOR(24) /* Two-wire Serial Interface */
SPM_READY_vect_num 25
SPM_READY_vect _VECTOR(25) /* Store Program Memory Read */
_VECTORS_SIZE (26 * 4)
SPM_PAGESIZE 128
RAMSTART (0x100)
RAMEND 0x8FF /* Last On-Chip SRAM Location */
XRAMSIZE 0
XRAMEND RAMEND
E2END 0x3FF
E2PAGESIZE 4
FLASHEND 0x7FFF
FUSE_MEMORY_SIZE 3
FUSE_CKSEL0 (unsigned char)~_BV(0) /* Select Clock Source */
FUSE_CKSEL1 (unsigned char)~_BV(1) /* Select Clock Source */
FUSE_CKSEL2 (unsigned char)~_BV(2) /* Select Clock Source */
FUSE_CKSEL3 (unsigned char)~_BV(3) /* Select Clock Source */
FUSE_SUT0 (unsigned char)~_BV(4) /* Select start-up time */
FUSE_SUT1 (unsigned char)~_BV(5) /* Select start-up time */
FUSE_CKOUT (unsigned char)~_BV(6) /* Clock output */
FUSE_CKDIV8 (unsigned char)~_BV(7) /* Divide clock by 8 */
LFUSE_DEFAULT (FUSE_CKSEL0 & FUSE_CKSEL2 & FUSE_CKSEL3 & FUSE_SUT0 & FUSE_CKDIV8)
FUSE_BOOTRST (unsigned char)~_BV(0)
FUSE_BOOTSZ0 (unsigned char)~_BV(1)
FUSE_BOOTSZ1 (unsigned char)~_BV(2)
FUSE_EESAVE (unsigned char)~_BV(3) /* EEPROM memory is preserved through chip erase */
FUSE_WDTON (unsigned char)~_BV(4) /* Watchdog Timer Always On */
FUSE_SPIEN (unsigned char)~_BV(5) /* Enable Serial programming and Data Downloading */
FUSE_DWEN (unsigned char)~_BV(6) /* debugWIRE Enable */
FUSE_RSTDISBL (unsigned char)~_BV(7) /* External reset disable */
HFUSE_DEFAULT (FUSE_BOOTSZ0 & FUSE_BOOTSZ1 & FUSE_SPIEN)
FUSE_BODLEVEL0 (unsigned char)~_BV(0) /* Brown-out Detector trigger level */
FUSE_BODLEVEL1 (unsigned char)~_BV(1) /* Brown-out Detector trigger level */
FUSE_BODLEVEL2 (unsigned char)~_BV(2) /* Brown-out Detector trigger level */
EFUSE_DEFAULT (0xFF)
__LOCK_BITS_EXIST 
__BOOT_LOCK_BITS_0_EXIST 
__BOOT_LOCK_BITS_1_EXIST 
SIGNATURE_0 0x1E
SIGNATURE_1 0x95
SIGNATURE_2 0x0F
SLEEP_MODE_IDLE (0x00<<1)
SLEEP_MODE_ADC (0x01<<1)
SLEEP_MODE_PWR_DOWN (0x02<<1)
SLEEP_MODE_PWR_SAVE (0x03<<1)
SLEEP_MODE_STANDBY (0x06<<1)
SLEEP_MODE_EXT_STANDBY (0x07<<1)
_AVR_PORTPINS_H_ 1
PORT7 7
PORT6 6
PORT5 5
PORT4 4
PORT3 3
PORT2 2
PORT1 1
PORT0 0
DD7 7
DD6 6
DD5 5
DD4 4
DD3 3
DD2 2
DD1 1
DD0 0
PIN7 7
PIN6 6
PIN5 5
PIN4 4
PIN3 3
PIN2 2
PIN1 1
PIN0 0
PB0 PORTB0
PB1 PORTB1
PB2 PORTB2
PB3 PORTB3
PB4 PORTB4
PB5 PORTB5
PB6 PORTB6
PB7 PORTB7
PC0 PORTC0
PC1 PORTC1
PC2 PORTC2
PC3 PORTC3
PC4 PORTC4
PC5 PORTC5
PC6 PORTC6
PD0 PORTD0
PD1 PORTD1
PD2 PORTD2
PD3 PORTD3
PD4 PORTD4
PD5 PORTD5
PD6 PORTD6
PD7 PORTD7
_AVR_COMMON_H 
SPL _SFR_IO8(0x3D)
SP _SFR_IO16(0x3D)
SPH _SFR_IO8(0x3E)
SREG _SFR_IO8(0x3F)
SREG_C (0)
SREG_Z (1)
SREG_N (2)
SREG_V (3)
SREG_S (4)
SREG_H (5)
SREG_T (6)
SREG_I (7)
XL r26
XH r27
YL r28
YH r29
ZL r30
ZH r31
AVR_STATUS_REG SREG
AVR_STATUS_ADDR _SFR_IO_ADDR(SREG)
AVR_STACK_POINTER_REG SP
AVR_STACK_POINTER_ADDR _SFR_IO_ADDR(SP)
_HAVE_AVR_STACK_POINTER_HI 1
AVR_STACK_POINTER_HI_REG SPH
AVR_STACK_POINTER_HI_ADDR _SFR_IO_ADDR(SPH)
AVR_STACK_POINTER_LO_REG SPL
AVR_STACK_POINTER_LO_ADDR _SFR_IO_ADDR(SPL)
_AVR_VERSION_H_ 
__AVR_LIBC_VERSION_STRING__ "2.0.0"
__AVR_LIBC_VERSION__ 20000UL
__AVR_LIBC_DATE_STRING__ "20150208"
__AVR_LIBC_DATE_ 20150208UL
__AVR_LIBC_MAJOR__ 2
__AVR_LIBC_MINOR__ 0
__AVR_LIBC_REVISION__ 0
_AVR_FUSE_H_ 1
FUSEMEM __attribute__((__used__, __section__ (".fuse")))
FUSES __fuse_t __fuse FUSEMEM
_AVR_LOCK_H_ 1
LOCKMEM __attribute__((__used__, __section__ (".lock")))
LOCKBITS unsigned char __lock LOCKMEM
LB_MODE_1 (0xFF)
LB_MODE_2 (0xFE)
LB_MODE_3 (0xFC)
BLB0_MODE_1 (0xFF)
BLB0_MODE_2 (0xFB)
BLB0_MODE_3 (0xF3)
BLB0_MODE_4 (0xF7)
BLB1_MODE_1 (0xFF)
BLB1_MODE_2 (0xEF)
BLB1_MODE_3 (0xCF)
BLB1_MODE_4 (0xDF)
LOCKBITS_DEFAULT (0xFF)
__ATTR_PROGMEM__ __attribute__((__progmem__))
PROGMEM __ATTR_PROGMEM__
PGM_P const char *
PGM_VOID_P const void *
PSTR(s) (__extension__({static const char __c[] PROGMEM = (s); &__c[0];}))
__LPM_classic__(addr) (__extension__({ uint16_t __addr16 = (uint16_t)(addr); uint8_t __result; __asm__ __volatile__ ( "lpm" "\n\t" "mov %0, r0" "\n\t" : "=r" (__result) : "z" (__addr16) : "r0" ); __result; }))
__LPM_tiny__(addr) (__extension__({ uint16_t __addr16 = (uint16_t)(addr) + __AVR_TINY_PM_BASE_ADDRESS__; uint8_t __result; __asm__ ( "ld %0, z" "\n\t" : "=r" (__result) : "z" (__addr16) ); __result; }))
__LPM_enhanced__(addr) (__extension__({ uint16_t __addr16 = (uint16_t)(addr); uint8_t __result; __asm__ __volatile__ ( "lpm %0, Z" "\n\t" : "=r" (__result) : "z" (__addr16) ); __result; }))
__LPM_word_classic__(addr) (__extension__({ uint16_t __addr16 = (uint16_t)(addr); uint16_t __result; __asm__ __volatile__ ( "lpm" "\n\t" "mov %A0, r0" "\n\t" "adiw r30, 1" "\n\t" "lpm" "\n\t" "mov %B0, r0" "\n\t" : "=r" (__result), "=z" (__addr16) : "1" (__addr16) : "r0" ); __result; }))
__LPM_word_tiny__(addr) (__extension__({ uint16_t __addr16 = (uint16_t)(addr) + __AVR_TINY_PM_BASE_ADDRESS__; uint16_t __result; __asm__ ( "ld %A0, z+" "\n\t" "ld %B0, z" "\n\t" : "=r" (__result), "=z" (__addr16) : "1" (__addr16) ); __result; }))
__LPM_word_enhanced__(addr) (__extension__({ uint16_t __addr16 = (uint16_t)(addr); uint16_t __result; __asm__ __volatile__ ( "lpm %A0, Z+" "\n\t" "lpm %B0, Z" "\n\t" : "=r" (__result), "=z" (__addr16) : "1" (__addr16) ); __result; }))
__LPM_dword_classic__(addr) (__extension__({ uint16_t __addr16 = (uint16_t)(addr); uint32_t __result; __asm__ __volatile__ ( "lpm" "\n\t" "mov %A0, r0" "\n\t" "adiw r30, 1" "\n\t" "lpm" "\n\t" "mov %B0, r0" "\n\t" "adiw r30, 1" "\n\t" "lpm" "\n\t" "mov %C0, r0" "\n\t" "adiw r30, 1" "\n\t" "lpm" "\n\t" "mov %D0, r0" "\n\t" : "=r" (__result), "=z" (__addr16) : "1" (__addr16) : "r0" ); __result; }))
__LPM_dword_tiny__(addr) (__extension__({ uint16_t __addr16 = (uint16_t)(addr) + __AVR_TINY_PM_BASE_ADDRESS__; uint32_t __result; __asm__ ( "ld %A0, z+" "\n\t" "ld %B0, z+" "\n\t" "ld %C0, z+" "\n\t" "ld %D0, z" "\n\t" : "=r" (__result), "=z" (__addr16) : "1" (__addr16) ); __result; }))
__LPM_dword_enhanced__(addr) (__extension__({ uint16_t __addr16 = (uint16_t)(addr); uint32_t __result; __asm__ __volatile__ ( "lpm %A0, Z+" "\n\t" "lpm %B0, Z+" "\n\t" "lpm %C0, Z+" "\n\t" "lpm %D0, Z" "\n\t" : "=r" (__result), "=z" (__addr16) : "1" (__addr16) ); __result; }))
__LPM_float_classic__(addr) (__extension__({ uint16_t __addr16 = (uint16_t)(addr); float __result; __asm__ __volatile__ ( "lpm" "\n\t" "mov %A0, r0" "\n\t" "adiw r30, 1" "\n\t" "lpm" "\n\t" "mov %B0, r0" "\n\t" "adiw r30, 1" "\n\t" "lpm" "\n\t" "mov %C0, r0" "\n\t" "adiw r30, 1" "\n\t" "lpm" "\n\t" "mov %D0, r0" "\n\t" : "=r" (__result), "=z" (__addr16) : "1" (__addr16) : "r0" ); __result; }))
__LPM_float_tiny__(addr) (__extension__({ uint16_t __addr16 = (uint16_t)(addr) + __AVR_TINY_PM_BASE_ADDRESS__; float __result; __asm__ ( "ld %A0, z+" "\n\t" "ld %B0, z+" "\n\t" "ld %C0, z+" "\n\t" "ld %D0, z" "\n\t" : "=r" (__result), "=z" (__addr16) : "1" (__addr16) ); __result; }))
__LPM_float_enhanced__(addr) (__extension__({ uint16_t __addr16 = (uint16_t)(addr); float __result; __asm__ __volatile__ ( "lpm %A0, Z+" "\n\t" "lpm %B0, Z+" "\n\t" "lpm %C0, Z+" "\n\t" "lpm %D0, Z" "\n\t" : "=r" (__result), "=z" (__addr16) : "1" (__addr16) ); __result; }))
__LPM(addr) __LPM_enhanced__(addr)
__LPM_word(addr) __LPM_word_enhanced__(addr)
__LPM_dword(addr) __LPM_dword_enhanced__(addr)
__LPM_float(addr) __LPM_float_enhanced__(addr)
pgm_read_byte_near(address_short) __LPM((uint16_t)(address_short))
pgm_read_word_near(address_short) __LPM_word((uint16_t)(address_short))
pgm_read_dword_near(address_short) __LPM_dword((uint16_t)(address_short))
pgm_read_float_near(address_short) __LPM_float((uint16_t)(address_short))
pgm_read_ptr_near(address_short) (void*)__LPM_word((uint16_t)(address_short))
pgm_read_byte(address_short) pgm_read_byte_near(address_short)
pgm_read_word(address_short) pgm_read_word_near(address_short)
pgm_read_dword(address_short) pgm_read_dword_near(address_short)
pgm_read_float(address_short) pgm_read_float_near(address_short)
pgm_read_ptr(address_short) pgm_read_ptr_near(address_short)
pgm_get_far_address(var) ({ uint_farptr_t tmp; __asm__ __volatile__( "ldi	%A0, lo8(%1)" "\n\t" "ldi	%B0, hi8(%1)" "\n\t" "ldi	%C0, hh8(%1)" "\n\t" "clr	%D0" "\n\t" : "=d" (tmp) : "p" (&(var)) ); tmp; })
_AVR_INTERRUPT_H_ 
__STRINGIFY(x) #x
sei() __asm__ __volatile__ ("sei" ::: "memory")
cli() __asm__ __volatile__ ("cli" ::: "memory")
__INTR_ATTRS used, externally_visible
ISR(vector,...) extern "C" void vector (void) __attribute__ ((signal,__INTR_ATTRS)) __VA_ARGS__; void vector (void)
SIGNAL(vector) extern "C" void vector(void) __attribute__ ((signal, __INTR_ATTRS)); void vector (void)
EMPTY_INTERRUPT(vector) extern "C" void vector(void) __attribute__ ((signal,naked,__INTR_ATTRS)); void vector (void) { __asm__ __volatile__ ("reti" ::); }
ISR_ALIAS(vector,tgt) extern "C" void vector (void) __attribute__((signal, naked, __INTR_ATTRS)); void vector (void) { asm volatile ("jmp " __STRINGIFY(tgt) ::); }
reti() __asm__ __volatile__ ("reti" ::)
BADISR_vect __vector_default
ISR_BLOCK 
ISR_NOBLOCK __attribute__((interrupt))
ISR_NAKED __attribute__((naked))
ISR_ALIASOF(v) __attribute__((alias(__STRINGIFY(v))))
__CTYPE_H_ 1
_STDIO_H_ 1
__SRD 0x0001 /* OK to read */
__SWR 0x0002 /* OK to write */
__SSTR 0x0004 /* this is an sprintf/snprintf string */
__SPGM 0x0008 /* fmt string is in progmem */
__SERR 0x0010 /* found error */
__SEOF 0x0020 /* found EOF */
__SUNGET 0x040 /* ungetc() happened */
__SMALLOC 0x80 /* handle is malloc()ed */
stdin (__iob[0])
stdout (__iob[1])
stderr (__iob[2])
EOF (-1)
fdev_set_udata(stream,u) do { (stream)->udata = u; } while(0)
fdev_get_udata(stream) ((stream)->udata)
fdev_setup_stream(stream,p,g,f) do { (stream)->put = p; (stream)->get = g; (stream)->flags = f; (stream)->udata = 0; } while(0)
_FDEV_SETUP_READ __SRD /**< fdev_setup_stream() with read intent */
_FDEV_SETUP_WRITE __SWR /**< fdev_setup_stream() with write intent */
_FDEV_SETUP_RW (__SRD|__SWR) /**< fdev_setup_stream() with read/write intent */
_FDEV_ERR (-1)
_FDEV_EOF (-2)
FDEV_SETUP_STREAM(p,g,f) { .put = p, .get = g, .flags = f, .udata = 0, }
fdev_close() ((void)0)
putc(__c,__stream) fputc(__c, __stream)
putchar(__c) fputc(__c, stdout)
getc(__stream) fgetc(__stream)
getchar() fgetc(stdin)
clearerror(s) do { (s)->flags &= ~(__SERR | __SEOF); } while(0)
feof(s) ((s)->flags & __SEOF)
ferror(s) ((s)->flags & __SERR)
BUFSIZ 1024
_IONBF 0
SEEK_SET 0
SEEK_CUR 1
SEEK_END 2
_AVR_EEPROM_H_ 1
EEMEM __attribute__((section(".eeprom")))
eeprom_is_ready() bit_is_clear (EECR, EEPE)
eeprom_busy_wait() do {} while (!eeprom_is_ready())
_EEPUT(addr,val) eeprom_write_byte ((uint8_t *)(addr), (uint8_t)(val))
__EEPUT(addr,val) eeprom_write_byte ((uint8_t *)(addr), (uint8_t)(val))
_EEGET(var,addr) (var) = eeprom_read_byte ((const uint8_t *)(addr))
__EEGET(var,addr) (var) = eeprom_read_byte ((const uint8_t *)(addr))
_UTIL_DELAY_H_ 1
__HAS_DELAY_CYCLES 1
_UTIL_DELAY_BASIC_H_ 1`;
const ENV_SYSTEM_C = String.raw`__size_t__ /* BeOS */
__SIZE_T__ /* Cray Unicos/Mk */
_SIZE_T 
_SYS_SIZE_T_H 
_T_SIZE_ 
_T_SIZE 
__SIZE_T 
_SIZE_T_ 
_BSD_SIZE_T_ 
_SIZE_T_DEFINED_ 
_SIZE_T_DEFINED 
_BSD_SIZE_T_DEFINED_ /* Darwin */
_SIZE_T_DECLARED /* FreeBSD 5 */
___int_size_t_h 
_GCC_SIZE_T 
_SIZET_ 
__size_t 
__wchar_t__ /* BeOS */
__WCHAR_T__ /* Cray Unicos/Mk */
_WCHAR_T 
_T_WCHAR_ 
_T_WCHAR 
__WCHAR_T 
_WCHAR_T_ 
_WCHAR_T_DEFINED_ 
_WCHAR_T_DEFINED 
_WCHAR_T_H 
___int_wchar_t_h 
__INT_WCHAR_T_H 
_GCC_WCHAR_T 
_WCHAR_T_DECLARED 
_STDBOOL_H 
_Bool bool
__bool_true_false_are_defined 1
__STDC_LIMIT_MACROS 
__STDC_CONSTANT_MACROS 
__STDINT_H_ 
__USING_MINT8 0
__CONCATenate(left,right) left ## right
__CONCAT(left,right) __CONCATenate(left, right)
INT8_MAX 0x7f
INT8_MIN (-INT8_MAX - 1)
UINT8_MAX (INT8_MAX * 2 + 1)
INT16_MAX 0x7fff
INT16_MIN (-INT16_MAX - 1)
UINT16_MAX (__CONCAT(INT16_MAX, U) * 2U + 1U)
INT32_MAX 0x7fffffffL
INT32_MIN (-INT32_MAX - 1L)
UINT32_MAX (__CONCAT(INT32_MAX, U) * 2UL + 1UL)
INT64_MAX 0x7fffffffffffffffLL
INT64_MIN (-INT64_MAX - 1LL)
UINT64_MAX (__CONCAT(INT64_MAX, U) * 2ULL + 1ULL)
INT_LEAST8_MAX INT8_MAX
INT_LEAST8_MIN INT8_MIN
UINT_LEAST8_MAX UINT8_MAX
INT_LEAST16_MAX INT16_MAX
INT_LEAST16_MIN INT16_MIN
UINT_LEAST16_MAX UINT16_MAX
INT_LEAST32_MAX INT32_MAX
INT_LEAST32_MIN INT32_MIN
UINT_LEAST32_MAX UINT32_MAX
INT_LEAST64_MAX INT64_MAX
INT_LEAST64_MIN INT64_MIN
UINT_LEAST64_MAX UINT64_MAX
INT_FAST8_MAX INT8_MAX
INT_FAST8_MIN INT8_MIN
UINT_FAST8_MAX UINT8_MAX
INT_FAST16_MAX INT16_MAX
INT_FAST16_MIN INT16_MIN
UINT_FAST16_MAX UINT16_MAX
INT_FAST32_MAX INT32_MAX
INT_FAST32_MIN INT32_MIN
UINT_FAST32_MAX UINT32_MAX
INT_FAST64_MAX INT64_MAX
INT_FAST64_MIN INT64_MIN
UINT_FAST64_MAX UINT64_MAX
INTPTR_MAX INT16_MAX
INTPTR_MIN INT16_MIN
UINTPTR_MAX UINT16_MAX
INTMAX_MAX INT64_MAX
INTMAX_MIN INT64_MIN
UINTMAX_MAX UINT64_MAX
PTRDIFF_MAX INT16_MAX
PTRDIFF_MIN INT16_MIN
SIG_ATOMIC_MAX INT8_MAX
SIG_ATOMIC_MIN INT8_MIN
SIZE_MAX UINT16_MAX
WCHAR_MAX __WCHAR_MAX__
WCHAR_MIN __WCHAR_MIN__
WINT_MAX __WINT_MAX__
WINT_MIN __WINT_MIN__
INT8_C(c) __INT8_C(c)
INT16_C(c) __INT16_C(c)
INT32_C(c) __INT32_C(c)
INT64_C(c) __INT64_C(c)
UINT8_C(c) __UINT8_C(c)
UINT16_C(c) __UINT16_C(c)
UINT32_C(c) __UINT32_C(c)
UINT64_C(c) __UINT64_C(c)
INTMAX_C(c) __INTMAX_C(c)
UINTMAX_C(c) __UINTMAX_C(c)
_GCC_WRAP_STDINT_H 
_STDARG_H 
_ANSI_STDARG_H_ 
__GNUC_VA_LIST 
va_start(v,l) __builtin_va_start(v,l)
va_end(v) __builtin_va_end(v)
va_arg(v,l) __builtin_va_arg(v,l)
va_copy(d,s) __builtin_va_copy(d,s)
__va_copy(d,s) __builtin_va_copy(d,s)
_VA_LIST_ 
_VA_LIST 
_VA_LIST_DEFINED 
_VA_LIST_T_H 
__va_list__ 
_STDDEF_H 
_STDDEF_H_ 
_ANSI_STDDEF_H 
_PTRDIFF_T 
_T_PTRDIFF_ 
_T_PTRDIFF 
__PTRDIFF_T 
_PTRDIFF_T_ 
_BSD_PTRDIFF_T_ 
___int_ptrdiff_t_h 
_GCC_PTRDIFF_T 
_PTRDIFF_T_DECLARED 
NULL __null
offsetof(TYPE,MEMBER) __builtin_offsetof (TYPE, MEMBER)
_GCC_MAX_ALIGN_T 
_GXX_NULLPTR_T `;
const ENV_CORE = String.raw`Arduino_h 
Binary_h 
HIGH 0x1
LOW 0x0
INPUT 0x0
OUTPUT 0x1
INPUT_PULLUP 0x2
PI 3.1415926535897932384626433832795
HALF_PI 1.5707963267948966192313216916398
TWO_PI 6.283185307179586476925286766559
DEG_TO_RAD 0.017453292519943295769236907684886
RAD_TO_DEG 57.295779513082320876798154814105
EULER 2.718281828459045235360287471352
SERIAL 0x0
DISPLAY 0x1
LSBFIRST 0
MSBFIRST 1
CHANGE 1
FALLING 2
RISING 3
INTERNAL 3
DEFAULT 1
EXTERNAL 0
min(a,b) ((a)<(b)?(a):(b))
max(a,b) ((a)>(b)?(a):(b))
abs(x) ((x)>0?(x):-(x))
constrain(amt,low,high) ((amt)<(low)?(low):((amt)>(high)?(high):(amt)))
round(x) ((x)>=0?(long)((x)+0.5):(long)((x)-0.5))
radians(deg) ((deg)*DEG_TO_RAD)
degrees(rad) ((rad)*RAD_TO_DEG)
sq(x) ((x)*(x))
interrupts() sei()
noInterrupts() cli()
clockCyclesPerMicrosecond() ( F_CPU / 1000000L )
clockCyclesToMicroseconds(a) ( (a) / clockCyclesPerMicrosecond() )
microsecondsToClockCycles(a) ( (a) * clockCyclesPerMicrosecond() )
lowByte(w) ((uint8_t) ((w) & 0xff))
highByte(w) ((uint8_t) ((w) >> 8))
bitRead(value,bit) (((value) >> (bit)) & 0x01)
bitSet(value,bit) ((value) |= (1UL << (bit)))
bitClear(value,bit) ((value) &= ~(1UL << (bit)))
bitToggle(value,bit) ((value) ^= (1UL << (bit)))
bitWrite(value,bit,bitvalue) ((bitvalue) ? bitSet(value, bit) : bitClear(value, bit))
_NOP() do { __asm__ volatile ("nop"); } while (0)
bit(b) (1UL << (b))
digitalPinToPort(P) ( pgm_read_byte( digital_pin_to_port_PGM + (P) ) )
digitalPinToBitMask(P) ( pgm_read_byte( digital_pin_to_bit_mask_PGM + (P) ) )
digitalPinToTimer(P) ( pgm_read_byte( digital_pin_to_timer_PGM + (P) ) )
analogInPinToBit(P) (P)
portOutputRegister(P) ( (volatile uint8_t *)( pgm_read_word( port_to_output_PGM + (P))) )
portInputRegister(P) ( (volatile uint8_t *)( pgm_read_word( port_to_input_PGM + (P))) )
portModeRegister(P) ( (volatile uint8_t *)( pgm_read_word( port_to_mode_PGM + (P))) )
NOT_A_PIN 0
NOT_A_PORT 0
NOT_AN_INTERRUPT -1
NOT_ON_TIMER 0
TIMER0A 1
TIMER0B 2
TIMER1A 3
TIMER1B 4
TIMER1C 5
TIMER2 6
TIMER2A 7
TIMER2B 8
TIMER3A 9
TIMER3B 10
TIMER3C 11
TIMER4A 12
TIMER4B 13
TIMER4C 14
TIMER4D 15
TIMER5A 16
TIMER5B 17
TIMER5C 18
Character_h 
String_class_h 
F(string_literal) (reinterpret_cast<const __FlashStringHelper *>(PSTR(string_literal)))
HardwareSerial_h 
Stream_h 
Print_h 
Printable_h 
DEC 10
HEX 16
OCT 8
BIN 2
SERIAL_TX_BUFFER_SIZE 64
SERIAL_RX_BUFFER_SIZE 64
SERIAL_5N1 0x00
SERIAL_6N1 0x02
SERIAL_7N1 0x04
SERIAL_8N1 0x06
SERIAL_5N2 0x08
SERIAL_6N2 0x0A
SERIAL_7N2 0x0C
SERIAL_8N2 0x0E
SERIAL_5E1 0x20
SERIAL_6E1 0x22
SERIAL_7E1 0x24
SERIAL_8E1 0x26
SERIAL_5E2 0x28
SERIAL_6E2 0x2A
SERIAL_7E2 0x2C
SERIAL_8E2 0x2E
SERIAL_5O1 0x30
SERIAL_6O1 0x32
SERIAL_7O1 0x34
SERIAL_8O1 0x36
SERIAL_5O2 0x38
SERIAL_6O2 0x3A
SERIAL_7O2 0x3C
SERIAL_8O2 0x3E
HAVE_HWSERIAL0 
__USBAPI__ 
USB_EP_SIZE 64
word(...) makeWord(__VA_ARGS__)
Pins_Arduino_h 
NUM_DIGITAL_PINS 20
NUM_ANALOG_INPUTS 6
analogInputToDigitalPin(p) ((p < 6) ? (p) + 14 : -1)
digitalPinHasPWM(p) ((p) == 3 || (p) == 5 || (p) == 6 || (p) == 9 || (p) == 10 || (p) == 11)
PIN_SPI_SS (10)
PIN_SPI_MOSI (11)
PIN_SPI_MISO (12)
PIN_SPI_SCK (13)
PIN_WIRE_SDA (18)
PIN_WIRE_SCL (19)
LED_BUILTIN 13
PIN_A0 (14)
PIN_A1 (15)
PIN_A2 (16)
PIN_A3 (17)
PIN_A4 (18)
PIN_A5 (19)
PIN_A6 (20)
PIN_A7 (21)
digitalPinToPCICR(p) (((p) >= 0 && (p) <= 21) ? (&PCICR) : ((uint8_t *)0))
digitalPinToPCICRbit(p) (((p) <= 7) ? 2 : (((p) <= 13) ? 0 : 1))
digitalPinToPCMSK(p) (((p) <= 7) ? (&PCMSK2) : (((p) <= 13) ? (&PCMSK0) : (((p) <= 21) ? (&PCMSK1) : ((uint8_t *)0))))
digitalPinToPCMSKbit(p) (((p) <= 7) ? (p) : (((p) <= 13) ? ((p) - 8) : ((p) - 14)))
digitalPinToInterrupt(p) ((p) == 2 ? 0 : ((p) == 3 ? 1 : NOT_AN_INTERRUPT))
SERIAL_PORT_MONITOR Serial
SERIAL_PORT_HARDWARE Serial`;
// END ENVIRONMENT
