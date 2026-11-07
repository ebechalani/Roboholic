/**
 * Arduino C++ code generator for the lab's blocks (docs/ARDUINO_LAB.md §10,
 * "BlocksEditor"), generalised from the ZERO1 simulator's block generator.
 *
 * `generator.generate(workspace, circuit)` returns one complete sketch: the
 * `#include`s, pin constants and library objects of the parts the blocks use,
 * the variables, helper and user functions, then `setup()` (Serial, pin
 * modes, library start-up, then the student's "when the Arduino starts"
 * blocks) and `loop()` (the "forever" blocks). The same text runs in the
 * simulator (it stays inside the transpiler's subset: no function-like
 * macros, no structs) and compiles for a real UNO.
 *
 * Per-block generators live in `generator-builtin.ts` (Blockly's own blocks)
 * and `generator-lab.ts` (the lab's blocks). They call `usePart`, `usePin`,
 * `useHelper`, `useSerial` … to say what the finished sketch needs.
 */
import * as Blockly from 'blockly';
import { checkCircuit } from '../circuit/build';
import { partModule } from '../circuit/catalog';
import { KNOWN_RUNTIME_NAMES } from '../engine/transpiler/signatures';
import type { Circuit, CircuitIssue, Part, TerminalDef } from '../circuit/types';
import { LOOP_HAT_TYPE, SETUP_HAT_TYPE } from './blocks';
import {
  INCLUDE_ORDER,
  PART_LIBRARIES,
  circuitPinMode,
  partCodeNames,
  partProblem,
  partProps,
  terminalCode,
  terminalPin,
  type PartCodeNames,
  type PartNeeds,
  type PinModeName,
} from './parts';
import { inferTypes, type CType, type TypingResult } from './typing';

/**
 * C operator precedence for the generated expressions (lower binds tighter).
 * `valueToCode` adds parentheses only where the outer operator binds at least
 * as tightly as the inner one.
 */
export enum Order {
  ATOMIC = 0,
  UNARY_POSTFIX = 1,
  UNARY_PREFIX = 2,
  MULTIPLICATIVE = 3,
  ADDITIVE = 4,
  SHIFT = 5,
  RELATIONAL = 6,
  EQUALITY = 7,
  BITWISE_AND = 8,
  BITWISE_XOR = 9,
  BITWISE_OR = 10,
  LOGICAL_AND = 11,
  LOGICAL_OR = 12,
  CONDITIONAL = 13,
  ASSIGNMENT = 14,
  NONE = 99,
}

/** Helper functions a sketch may contain (each emitted once, in this order). */
export type HelperName =
  | 'showDigit'
  | 'readDistanceCm'
  | 'isPrime'
  | 'toUpper'
  | 'toLower'
  | 'toTitle'
  | 'trimText'
  | 'trimLeft'
  | 'trimRight';

/** Helper functions, verbatim. */
export const HELPERS: Readonly<Record<HelperName, string>> = {
  showDigit: `// Shows a digit (0-9) on a 7-segment display driven by a 74HC595 shift register.
void showDigit(int digit, int dataPin, int latchPin, int clockPin, int bitOrder, bool commonAnode) {
  const byte DIGITS[10] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F};
  byte pattern = 0;
  if (digit >= 0 && digit <= 9) pattern = DIGITS[digit];
  if (commonAnode) pattern = 255 - pattern;
  digitalWrite(latchPin, LOW);
  shiftOut(dataPin, clockPin, bitOrder, pattern);
  digitalWrite(latchPin, HIGH);
}`,
  readDistanceCm: `// Measures a distance in centimetres with an ultrasonic sensor (0 when nothing answers).
int readDistanceCm(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long duration = pulseIn(echoPin, HIGH, 30000);
  return duration / 58;
}`,
  isPrime: `bool isPrime(long n) {
  if (n < 2) return false;
  for (long d = 2; d * d <= n; d++) {
    if (n % d == 0) return false;
  }
  return true;
}`,
  toUpper: `String toUpper(String text) {
  text.toUpperCase();
  return text;
}`,
  toLower: `String toLower(String text) {
  text.toLowerCase();
  return text;
}`,
  toTitle: `String toTitle(String text) {
  bool newWord = true;
  for (unsigned int i = 0; i < text.length(); i++) {
    char c = text.charAt(i);
    if (c == ' ') {
      newWord = true;
    } else if (newWord) {
      text.setCharAt(i, toUpperCase(c));
      newWord = false;
    } else {
      text.setCharAt(i, toLowerCase(c));
    }
  }
  return text;
}`,
  trimText: `String trimText(String text) {
  text.trim();
  return text;
}`,
  trimLeft: `String trimLeft(String text) {
  while (text.length() > 0 && isSpace(text.charAt(0))) {
    text.remove(0, 1);
  }
  return text;
}`,
  trimRight: `String trimRight(String text) {
  while (text.length() > 0 && isSpace(text.charAt(text.length() - 1))) {
    text.remove(text.length() - 1);
  }
  return text;
}`,
};

const HELPER_ORDER = Object.keys(HELPERS) as HelperName[];

/** C++ keywords and Arduino type names: never used as variable, function or part names. */
const CPP_KEYWORDS = [
  'alignas', 'alignof', 'and', 'and_eq', 'asm', 'auto', 'bitand', 'bitor', 'bool', 'break', 'case', 'catch', 'char',
  'char16_t', 'char32_t', 'class', 'compl', 'const', 'constexpr', 'const_cast', 'continue', 'decltype', 'default',
  'delete', 'do', 'double', 'dynamic_cast', 'else', 'enum', 'explicit', 'export', 'extern', 'false', 'float', 'for',
  'friend', 'goto', 'if', 'inline', 'int', 'long', 'mutable', 'namespace', 'new', 'noexcept', 'not', 'not_eq', 'nullptr',
  'operator', 'or', 'or_eq', 'private', 'protected', 'public', 'register', 'reinterpret_cast', 'return', 'short',
  'signed', 'sizeof', 'static', 'static_assert', 'static_cast', 'struct', 'switch', 'template', 'this', 'thread_local',
  'throw', 'true', 'try', 'typedef', 'typeid', 'typename', 'union', 'unsigned', 'using', 'virtual', 'void', 'volatile',
  'wchar_t', 'while', 'xor', 'xor_eq',
  'boolean', 'byte', 'word', 'setup', 'loop', 'main',
];

/** Names the sketch itself declares (helpers, library classes) that nothing else may take. */
const GENERATED_NAMES = [
  ...HELPER_ORDER, 'DIGITS', 'Servo', 'LiquidCrystal_I2C', 'DHT', 'Adafruit_NeoPixel', 'Wire',
];

/** Every reserved word, for part names and the Blockly name database. */
export const RESERVED_WORDS: ReadonlySet<string> = new Set([...CPP_KEYWORDS, ...KNOWN_RUNTIME_NAMES, ...GENERATED_NAMES]);

/** Default initialiser of a variable of the given type. */
export function defaultValue(type: CType): string {
  switch (type) {
    case 'String':
      return '""';
    case 'bool':
      return 'false';
    case 'float':
      return '0.0';
    default:
      return '0';
  }
}

/** Format a Blockly number field as a C literal (`2.5`, `-3`, `100`). */
export function formatNumber(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return String(n);
}

/** A comment line for the sketch: one line, nothing that could end it early. */
export function commentLine(text: string): string {
  return `// ${text.replace(/[\r\n]+/g, ' ').trim()}\n`;
}

const REPEAT_COUNTER_BASES = ['i', 'j', 'k'];

/** `(a == b)` → `a == b`, but only when the first `(` closes at the very end (string literals are skipped). */
function stripOuterParentheses(code: string): string {
  if (!code.startsWith('(') || !code.endsWith(')')) return code;
  let depth = 0;
  let inString = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0 && i < code.length - 1) return code;
    }
  }
  return code.slice(1, -1);
}

/** A part the blocks use, with the terminals they use. */
interface UsedPart {
  part: Part;
  names: PartCodeNames;
  terminals: Set<string>;
}

/** What a part block gets back from `usePart`: the names to write in its code. */
export interface PartHandle {
  part: Part;
  /** The part's library object: `servo1`. */
  object: string;
  /** The pin constant of a terminal: `LED_1_PIN`. */
  pin(terminal: string): string;
}

/**
 * Blockly code generator that produces an Arduino sketch for a circuit.
 *
 * Per-run state (used parts, pins, helpers, the code of every hat) is reset
 * by `init()` and assembled by `finish()`.
 */
export class ArduinoGenerator extends Blockly.CodeGenerator {
  readonly ORDER_ATOMIC = Order.ATOMIC;
  readonly ORDER_NONE = Order.NONE;

  // ---- per-run state (reset by init) --------------------------------------
  private circuit: Circuit = { board: 'uno', parts: [], wires: [] };
  private issues: CircuitIssue[] = [];
  private names = new Map<string, PartCodeNames>();
  private parts = new Map<string, UsedPart>();
  private rawPins = new Map<string, PinModeName>();
  private builtinLed = false;
  private helpers = new Set<HelperName>();
  private serialUsed = false;
  private setupParts: string[] = [];
  private loopParts: string[] = [];
  private functionParts: string[] = [];
  private typing: TypingResult | null = null;
  private workspace: Blockly.Workspace | null = null;
  /** Sanitised names of every user variable and procedure (to keep loop counters distinct). */
  private userNames = new Set<string>();
  /** Comment lines waiting for the statement being generated, innermost statement last. */
  private noteFrames: string[][] = [];

  constructor() {
    super('Arduino');
    this.INDENT = '  ';
    this.isInitialized = false;
    this.addReservedWords([...RESERVED_WORDS].join(','));
    this.ORDER_OVERRIDES = [
      [Order.UNARY_POSTFIX, Order.UNARY_POSTFIX],
      [Order.LOGICAL_AND, Order.LOGICAL_AND],
      [Order.LOGICAL_OR, Order.LOGICAL_OR],
    ];
  }

  /** Generate the sketch of a workspace for a circuit. */
  generate(workspace: Blockly.Workspace, circuit: Circuit): string {
    this.circuit = circuit;
    return this.workspaceToCode(workspace);
  }

  // ---- Blockly hooks --------------------------------------------------------

  /** Reset the per-run state, name the parts, infer the variable types and set up the name database. */
  override init(workspace: Blockly.Workspace): void {
    super.init(workspace);
    this.issues = checkCircuit(this.circuit);
    this.names = partCodeNames(this.circuit, RESERVED_WORDS);
    this.parts = new Map();
    this.rawPins = new Map();
    this.builtinLed = false;
    this.helpers = new Set();
    this.serialUsed = false;
    this.setupParts = [];
    this.loopParts = [];
    this.functionParts = [];
    this.noteFrames = [];
    this.workspace = workspace;
    this.typing = inferTypes(workspace);

    // Variables and functions must not take a part's name or one of its pin constants.
    const taken: string[] = [...this.RESERVED_WORDS_.split(',')];
    for (const [id, names] of this.names) {
      taken.push(names.object, names.constant);
      const part = this.circuit.parts.find((p) => p.id === id);
      for (const suffix of part ? pinSuffixes(part) : []) taken.push(`${names.constant}_${suffix}`);
    }
    this.nameDB_ = new Blockly.Names(taken.filter((w) => w.length > 0).join(','));
    this.nameDB_.setVariableMap(workspace.getVariableMap());
    this.nameDB_.populateVariables(workspace);
    this.nameDB_.populateProcedures(workspace);

    this.userNames = new Set();
    for (const v of workspace.getVariableMap().getAllVariables()) this.userNames.add(this.getVariableName(v.getId()));
    for (const list of Blockly.Procedures.allProcedures(workspace)) {
      for (const [name] of list) this.userNames.add(this.getProcedureName(name));
    }
    this.isInitialized = true;
  }

  /**
   * Generate the sketch of a workspace. Only the two hats and the function
   * definitions produce code; every other top-level block is ignored.
   */
  override workspaceToCode(workspace?: Blockly.Workspace): string {
    if (!workspace) throw new Error('workspaceToCode needs a workspace');
    this.init(workspace);
    for (const block of workspace.getTopBlocks(true)) {
      if (
        block.type === SETUP_HAT_TYPE ||
        block.type === LOOP_HAT_TYPE ||
        block.type === 'procedures_defnoreturn' ||
        block.type === 'procedures_defreturn'
      ) {
        this.blockToCode(block);
      }
    }
    return this.finish('');
  }

  /** Each statement block gets a frame for the comment lines its value inputs add (see `note`). */
  override blockToCode(block: Blockly.Block | null, opt_thisOnly?: boolean): string | [string, number] {
    if (!block || block.outputConnection) return super.blockToCode(block, opt_thisOnly);
    this.noteFrames.push([]);
    try {
      return super.blockToCode(block, opt_thisOnly);
    } finally {
      this.noteFrames.pop();
    }
  }

  /** Assemble the final sketch from the state collected while generating. */
  override finish(_code: string): string {
    const used = this.circuit.parts.map((p) => this.parts.get(p.id)).filter((u): u is UsedPart => u !== undefined);
    const sections: string[] = ['// Made with blocks in the RoboHolic Arduino Lab'];

    const headers = new Set<string>();
    for (const u of used) for (const h of PART_LIBRARIES[u.part.type]?.includes ?? []) headers.add(h);
    const includes = INCLUDE_ORDER.filter((h) => headers.has(h));
    if (includes.length) sections.push(includes.map((h) => `#include <${h}>`).join('\n'));

    // Pin constants, part by part, in the order the part's terminals come.
    const pinLines: string[] = [];
    const pinModes: string[] = [];
    const configured = new Set<string>();
    for (const u of used) {
      const terminals = partTerminalDefs(u.part).filter((t) => u.terminals.has(t.id));
      for (const t of terminals) {
        const code = terminalCode(u.part, t.id);
        const pin = terminalPin(this.circuit, u.part, t.id);
        if (!code || pin === null) continue;
        const name = `${u.names.constant}_${code.suffix}`;
        pinLines.push(`const int ${name} = ${pin};  // the ${t.label} pin of ${u.part.label}`);
        if (code.mode && !configured.has(pin)) pinModes.push(`pinMode(${name}, ${code.mode});`);
        configured.add(pin);
      }
    }
    if (pinLines.length) sections.push(pinLines.join('\n'));

    const objectLines: string[] = [];
    const startLines: string[] = [];
    for (const u of used) {
      const library = PART_LIBRARIES[u.part.type];
      if (!library) continue;
      const pins = this.pinsOf(u);
      objectLines.push(library.declare(u.names.object, pins, partProps(u.part)));
      startLines.push(...library.setup(u.names.object, pins));
    }
    if (objectLines.length) sections.push(objectLines.join('\n'));

    const variableLines = this.globalVariableLines();
    if (variableLines.length) sections.push(variableLines.join('\n'));

    for (const name of HELPER_ORDER) if (this.helpers.has(name)) sections.push(HELPERS[name]);
    sections.push(...this.functionParts);

    const setupLines: string[] = [];
    if (this.serialUsed) setupLines.push('Serial.begin(9600);');
    setupLines.push(...pinModes);
    for (const [pin, mode] of this.rawPins) {
      if (configured.has(pin)) continue;
      setupLines.push(`pinMode(${pin}, ${mode === 'OUTPUT' ? mode : (circuitPinMode(this.circuit, pin) ?? mode)});`);
    }
    if (this.builtinLed && !configured.has('13') && !this.rawPins.has('13')) setupLines.push('pinMode(LED_BUILTIN, OUTPUT);');
    setupLines.push(...startLines);
    let setupBody = setupLines.map((l) => this.INDENT + l + '\n').join('');
    const userSetup = this.setupParts.join('');
    if (userSetup) setupBody += (setupBody ? '\n' : '') + userSetup;
    sections.push(`void setup() {\n${setupBody}}`);
    sections.push(`void loop() {\n${this.loopParts.join('')}}`);

    return sections.join('\n\n').replace(/[ \t]+\n/g, '\n') + '\n';
  }

  /** Statement chaining, with the block's comment and its notes in front of its code. */
  override scrub_(block: Blockly.Block, code: string, thisOnly = false): string {
    let result = code;
    if (!block.outputConnection) {
      const frame = this.noteFrames[this.noteFrames.length - 1];
      if (frame && frame.length > 0) {
        result = frame.map(commentLine).join('') + result;
        frame.length = 0;
      }
      const comment = block.getCommentText();
      if (comment) result = comment.split('\n').map((line) => commentLine(line)).join('') + result;
    }
    if (thisOnly) return result;
    const next = block.nextConnection?.targetBlock() ?? null;
    return result + this.blockToCode(next);
  }

  /** Orphan values never reach the sketch. */
  override scrubNakedValue(_line: string): string {
    return '';
  }

  // ---- helpers for the per-block generators --------------------------------

  /** The types inferred for the current workspace. */
  get types(): TypingResult {
    if (!this.typing) throw new Error('ArduinoGenerator.init() must run before generating code');
    return this.typing;
  }

  /**
   * Add a comment line in front of the statement being generated: what a
   * value block says when it cannot read its part ("Button 1 is not wired
   * yet"), since an expression cannot hold a line of its own.
   */
  note(text: string): void {
    const frame = this.noteFrames[this.noteFrames.length - 1];
    if (frame && !frame.includes(text)) frame.push(text);
  }

  /**
   * The part chosen in a block's `PART` drop-down, registered as used (its
   * pin constants, `pinMode` lines, library object and start-up lines go into
   * the sketch). When the block cannot drive the part (it is gone, not wired,
   * wired to 5V…) the reason becomes a comment line and null is returned: the
   * block then generates nothing (a statement) or a harmless default (a value).
   */
  usePart(block: Blockly.Block, needs: PartNeeds): PartHandle | null {
    const partId = String(block.getFieldValue('PART') ?? '');
    const problem = partProblem(this.circuit, partId, needs, this.issues);
    if (problem && problem.severity === 'error') {
      this.note(problem.message);
      return null;
    }
    const part = this.circuit.parts.find((p) => p.id === partId);
    const names = this.names.get(partId);
    if (!part || !names) return null;
    let used = this.parts.get(partId);
    if (!used) {
      used = { part, names, terminals: new Set() };
      this.parts.set(partId, used);
    }
    for (const t of needs.terminals) used.terminals.add(t);
    const handle = used;
    return {
      part,
      object: names.object,
      pin: (terminal: string) => {
        handle.terminals.add(terminal);
        const code = terminalCode(part, terminal);
        return `${names.constant}_${code?.suffix ?? terminal.toUpperCase()}`;
      },
    };
  }

  /** Declare that the sketch uses a pin by its number (the advanced Pins blocks). */
  usePin(pin: string, mode: PinModeName | null): string {
    if (mode === 'OUTPUT' || (mode !== null && !this.rawPins.has(pin))) this.rawPins.set(pin, mode);
    return pin;
  }

  /** Declare that the sketch switches the UNO's own LED (pin 13). */
  useBuiltinLed(): string {
    this.builtinLed = true;
    return 'LED_BUILTIN';
  }

  /** Declare that the sketch prints on Serial (adds `Serial.begin(9600)`). */
  useSerial(): void {
    this.serialUsed = true;
  }

  /** Declare that the sketch needs a helper function; returns its name. */
  useHelper(name: HelperName): string {
    this.helpers.add(name);
    return name;
  }

  /** Add the statements of a "when the Arduino starts" block to `setup()`. */
  addSetupCode(code: string): void {
    this.setupParts.push(code);
  }

  /** Add the statements of a "forever" block to `loop()`. */
  addLoopCode(code: string): void {
    this.loopParts.push(code);
  }

  /** Add a user function definition (emitted before `setup()`). */
  addFunction(code: string): void {
    this.functionParts.push(code);
  }

  /**
   * Code of a value input, or the default for its check type (`0`, `""` or
   * `false`) when nothing is connected.
   */
  value(block: Blockly.Block, name: string, order: Order, fallback?: string): string {
    const code = this.valueToCode(block, name, order);
    if (code) return code;
    if (fallback !== undefined) return fallback;
    const check = block.getInput(name)?.connection?.getCheck() ?? null;
    if (check?.includes('String')) return '""';
    if (check?.includes('Boolean')) return 'false';
    return '0';
  }

  /** Code of a Boolean input written inside `if (…)` / `while (…)`, without a redundant outer pair of parentheses. */
  condition(block: Blockly.Block, name: string): string {
    return stripOuterParentheses(this.value(block, name, Order.NONE, 'false'));
  }

  /** A `math_number` literal connected to the input, or null when the input holds anything else. */
  literalNumber(block: Blockly.Block, name: string): number | null {
    const target = block.getInputTargetBlock(name);
    if (!target || target.type !== 'math_number') return null;
    const n = Number(target.getFieldValue('NUM'));
    return Number.isFinite(n) ? n : null;
  }

  /** A C string literal with escapes. */
  quote(text: string): string {
    const escaped = text
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\t/g, '\\t');
    return `"${escaped}"`;
  }

  /** Sanitised C name of the variable selected in a `VAR` field. */
  variableName(block: Blockly.Block, field = 'VAR'): string {
    return this.getVariableName(this.variableId(block, field));
  }

  /** Id of the variable selected in a `VAR` field. */
  variableId(block: Blockly.Block, field = 'VAR'): string {
    const f = block.getField(field);
    const variable = f instanceof Blockly.FieldVariable ? f.getVariable() : null;
    return variable ? variable.getId() : String(block.getFieldValue(field));
  }

  /** C type of the variable selected in a `VAR` field. */
  variableType(block: Blockly.Block, field = 'VAR'): CType {
    return this.types.variables.get(this.variableId(block, field)) ?? 'int';
  }

  /**
   * Name of the local counter of a `controls_repeat_ext` block: `i` for the
   * outermost loop, `j`, `k` for nested ones, then `i2`, `j2`, …; names taken
   * by user variables are skipped.
   */
  repeatCounter(block: Blockly.Block): string {
    let depth = 0;
    for (let parent = block.getSurroundParent(); parent; parent = parent.getSurroundParent()) {
      if (parent.type === 'controls_repeat_ext') depth++;
    }
    let index = 0;
    for (let round = 1; ; round++) {
      for (const base of REPEAT_COUNTER_BASES) {
        const name = round === 1 ? base : `${base}${round}`;
        if (this.userNames.has(name)) continue;
        if (index === depth) return name;
        index++;
      }
    }
  }

  /** The pin constants of a used part, by terminal id. */
  private pinsOf(u: UsedPart): Record<string, string> {
    const pins: Record<string, string> = {};
    for (const t of u.terminals) {
      const code = terminalCode(u.part, t);
      if (code) pins[t] = `${u.names.constant}_${code.suffix}`;
    }
    return pins;
  }

  /** Declarations of the global variables (every used variable that is not only a function parameter). */
  private globalVariableLines(): string[] {
    const workspace = this.workspace;
    if (!workspace) return [];
    const allBlocks = workspace.getAllBlocks(false);
    const definitions = allBlocks.filter((b) => b.type === 'procedures_defnoreturn' || b.type === 'procedures_defreturn');
    const paramIds = new Set<string>();
    for (const def of definitions) for (const v of def.getVarModels()) paramIds.add(v.getId());

    const lines: string[] = [];
    for (const variable of Blockly.Variables.allUsedVarModels(workspace)) {
      const id = variable.getId();
      if (paramIds.has(id)) {
        // Skip a parameter unless it is also used outside the function(s) that
        // declare it. (Call blocks list the parameters too; they do not count.)
        const usedElsewhere = allBlocks.some((b) => {
          if (b.type === 'procedures_callnoreturn' || b.type === 'procedures_callreturn') return false;
          if (!b.getVarModels().some((v) => v.getId() === id)) return false;
          const root = b.getRootBlock();
          if (root.type !== 'procedures_defnoreturn' && root.type !== 'procedures_defreturn') return true;
          return !root.getVarModels().some((v) => v.getId() === id);
        });
        if (!usedElsewhere) continue;
      }
      const type = this.types.variables.get(id) ?? 'int';
      lines.push(`${type} ${this.getVariableName(id)} = ${defaultValue(type)};`);
    }
    return lines;
  }
}

/** The terminals of a part, with its settings applied, in the order they sit on the part. */
function partTerminalDefs(part: Part): TerminalDef[] {
  const def = partModule(part.type)?.def;
  return def ? def.terminals(partProps(part)) : [];
}

/** The suffixes of a part's pin constants (`PIN`, `RED`, …), to keep variables off them. */
function pinSuffixes(part: Part): string[] {
  return partTerminalDefs(part)
    .map((t) => terminalCode(part, t.id)?.suffix)
    .filter((s): s is string => s !== undefined);
}
