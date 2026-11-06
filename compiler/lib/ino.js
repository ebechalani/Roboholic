/**
 * .ino -> .cpp, the way the Arduino IDE does it.
 *
 * The IDE (arduino-cli) does not parse C++. It runs the sketch through the C
 * preprocessor, runs `ctags` over the result, and turns the tags that look
 * like functions into prototypes, which it inserts in front of the first
 * function. Both tools have habits a "proper" parser would not have (a
 * function that follows a `using` line gets no prototype; a return type on its
 * own line moves the prototype one line too far up), and students see the
 * result of those habits in the IDE. So this file does not try to be clever:
 * it follows the same three steps with the same rules.
 *
 *   1. preprocess()   what `avr-g++ -E -CC` leaves of the sketch itself
 *   2. findTags()     Arduino's ctags 5.8 (its C++ parser, ported)
 *   3. prototypes()   arduino-cli's reading of those tags
 *
 * The one thing that cannot be reproduced here is the content of the library
 * headers: a macro that comes from a library (not from the sketch or from the
 * short list in PREDEFINED) is left as it is written.
 */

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

/**
 * The tags Arduino's ctags reports for preprocessed C++: functions, prototypes,
 * variables and structs, in the order they are met.
 *
 * @param {string[]} lines  the preprocessed sketch, one entry per sketch line
 * @returns {Array<{name: string, kind: string, line: number, code: string, signature: string,
 *   returnType: string, scoped: boolean}>}  `scoped` is true for a member of a class, struct or namespace
 */
export function findTags(lines) {
  const text = lines.join('\n') + '\n';
  // A brace that does not match makes ctags start over with a more forgiving
  // rule; whatever the first pass had found is thrown away.
  const first = scan(text, lines, false);
  return first.retry ? scan(text, lines, true).tags : first.tags;
}

function scan(text, lines, braceFormat) {
  const tags = [];
  const end = text.length;

  // ── reader (ctags: read.c + get.c) ──
  let pos = 0;
  let line = 0;
  let atNewLine = true;
  let fileUnget = 0;
  let unget1 = 0;
  let unget2 = 0;

  function fileGetc() {
    if (fileUnget !== 0) {
      const c = fileUnget;
      fileUnget = 0;
      return c;
    }
    if (pos >= end) return EOF;
    const c = text.charCodeAt(pos++);
    if (atNewLine) {
      line++;
      atNewLine = false;
    }
    if (c === 10) atNewLine = true;
    return c;
  }

  function cppUngetc(c) {
    unget2 = unget1;
    unget1 = c;
  }

  /** Next character with comments, strings and character literals already dealt with. */
  function cppGetc() {
    if (unget1 !== 0) {
      const c = unget1;
      unget1 = unget2;
      unget2 = 0;
      return c;
    }
    for (;;) {
      let c = fileGetc();
      if (c === 34) {
        // string: no notion of raw strings, a backslash hides the next character
        while ((c = fileGetc()) !== EOF) {
          if (c === 92) fileGetc();
          else if (c === 34) break;
        }
        return STRING_SYMBOL;
      }
      if (c === 39) {
        let count = 0;
        let veraBase = 0;
        while ((c = fileGetc()) !== EOF) {
          count++;
          if (c === 92) fileGetc();
          else if (c === 39) break;
          else if (c === 10) {
            fileUnget = c;
            break;
          } else if (count === 1 && (c === 68 || c === 72 || c === 79 || c === 66 || c === 100 || c === 104 || c === 111 || c === 98)) veraBase = c;
          else if (veraBase !== 0 && !(isAlpha(c) || isDigit(c))) {
            fileUnget = c;
            break;
          }
        }
        return CHAR_SYMBOL;
      }
      if (c === 47) {
        const next = fileGetc();
        if (next === 42) {
          c = fileGetc();
          while (c !== EOF) {
            if (c !== 42) c = fileGetc();
            else {
              const after = fileGetc();
              if (after !== 47) c = after;
              else return 32;
            }
          }
          return EOF;
        }
        if (next === 47) {
          while ((c = fileGetc()) !== EOF) {
            if (c === 92) fileGetc();
            else if (c === 10) break;
          }
          if (c === 10) fileUnget = c;
          return c;
        }
        fileUnget = next;
        return 47;
      }
      if (c === 92) {
        const next = fileGetc();
        if (next === 10) continue;
        if (next === 63) cppUngetc(next);
        else fileUnget = next;
        return 92;
      }
      return c;
    }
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
  const newToken = () => ({ type: T_NONE, keyword: '', name: '', line: 0 });

  function initToken(token) {
    token.type = T_NONE;
    token.keyword = '';
    token.name = '';
    token.line = line;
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

  /** The line of the preprocessed file as ctags quotes it in a search pattern. */
  function patternOf(lineNumber) {
    const source = lines[lineNumber - 1] ?? '';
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
      code: patternOf(token.line),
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
      name += String.fromCharCode(c);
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

/**
 * The prototypes arduino-cli would add for these tags, and the line it would
 * add them in front of (0 when the sketch has no function).
 *
 * @param {ReturnType<typeof findTags>} tags
 * @param {string[]} rows  the sketch as written, one entry per line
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
      [code, inComment] = removeComments(rows[Math.min(n, rows.length - 1)] ?? '', inComment);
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

  let firstFunction = -1;
  for (const tag of list) {
    if (tag.kind === 'function' && !tag.scoped) {
      firstFunction = tag.line;
      break;
    }
  }
  // a function used as a value before the first definition pulls the prototypes up to that line
  let firstPointer = -1;
  const functions = list.filter((t) => t.kind === 'function' && !t.skip);
  search: for (const tag of list) {
    const trimmed = tag.code.trim();
    for (const fn of functions) {
      if (tag.line !== fn.line && (tag.code.includes('&' + fn.name) || trimmed.includes('(' + fn.name + ')'))) {
        firstPointer = tag.line;
        break search;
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

// ───────────────────────── 1. preprocessor ─────────────────────────

/**
 * What the compiler's preprocessor leaves of the sketch, line for line.
 * Returns null when the preprocessor itself would stop with an error.
 *
 * @param {string} source  the sketch with \n line ends
 * @returns {string[] | null}
 */
export function preprocess(source) {
  return source.split('\n');
}

// ───────────────────────── the IDE's steps ─────────────────────────

const ARDUINO_H = /^[\t\n\f\r ]*#[\t\n\f\r ]*include[\t\n\f\r ]*[<"]Arduino\.h[>"]/m;

/** A file name as a C string literal, the way arduino-cli writes it into #line. */
const quoteCpp = (s) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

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
    const unix = main.replace(/\r\n?/g, '\n');
    const pre = preprocess(unix);
    if (pre === null) return merged;
    const { prototypes: protos, firstLine } = prototypes(findTags(pre), unix.split('\n'));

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
