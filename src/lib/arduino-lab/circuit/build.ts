/**
 * Turns a `Circuit` into something that runs: checks the wiring, then builds
 * an engine `Board` with one runtime per correctly wired part.
 *
 * Wiring is logic-level. A wire joins one part terminal to one header hole of
 * the UNO, so the "net" of a terminal is simply the net of that hole; there is
 * no breadboard and no electrical solver (docs/ARDUINO_LAB.md §2).
 */
import type { Clock } from '../engine/types';
import { Board } from '../engine/runtime/board';
import { LedPeripheral } from '../engine/peripherals/led';
import { defaultProps, defaultValues, partModule } from './catalog';
import { headerPin } from './uno';
import {
  ANALOG_NETS,
  PWM_NETS,
  netCodeName,
  netToPin,
  type BuildContext,
  type BuiltCircuit,
  type BuiltPart,
  type Circuit,
  type CircuitIssue,
  type HeaderPin,
  type NetId,
  type Part,
  type PartDef,
  type PartProps,
  type PartValues,
  type TerminalDef,
  type Wire,
} from './types';

/** Engine id of the UNO's own LED on pin 13 (always present). */
export const BUILTIN_LED_ID = 'led-builtin';

/** A terminal together with what it is wired to. */
export interface ResolvedTerminal {
  def: TerminalDef;
  /** The wire on this terminal, or null. */
  wire: Wire | null;
  /** The hole that wire ends on, or null. */
  hole: HeaderPin | null;
  /** The net of that hole, or null when the terminal is not wired. */
  net: NetId | null;
}

/** `part.props` merged over the defaults of its type. */
export function effectiveProps(def: PartDef, part: Part): PartProps {
  return { ...defaultProps(def), ...part.props };
}

/** Control positions merged over the defaults of the part type. */
export function effectiveValues(def: PartDef, values: PartValues | undefined): PartValues {
  return { ...defaultValues(def), ...(values ?? {}) };
}

/** Every terminal of a part with the wire, hole and net it is connected to. */
export function resolveTerminals(circuit: Circuit, part: Part): ResolvedTerminal[] {
  const partMod = partModule(part.type);
  if (!partMod) return [];
  const terminals = partMod.def.terminals(effectiveProps(partMod.def, part));
  return terminals.map((def) => {
    // A terminal takes one wire; if a broken project has several, the first one counts.
    const wire = circuit.wires.find((w) => w.part === part.id && w.terminal === def.id) ?? null;
    const hole = wire ? (headerPin(wire.pin) ?? null) : null;
    return { def, wire, hole, net: hole?.net ?? null };
  });
}

const isIo = (net: NetId) => netToPin(net) !== null;

/** "pin 7", "pin A0", "5V", "GND". */
function netWords(net: NetId): string {
  if (!isIo(net)) return net === '3V3' ? '3.3V' : net;
  return `pin ${netCodeName(net)}`;
}

/** The wiring problems of one terminal. */
function terminalIssues(part: Part, t: ResolvedTerminal): CircuitIssue[] {
  const { def, net } = t;
  const at = { partId: part.id, terminal: def.id, ...(t.hole ? { pin: t.hole.id } : {}) };
  const error = (message: string): CircuitIssue => ({ severity: 'error', message: `${part.label}: ${message}`, ...at });
  const warning = (message: string): CircuitIssue => ({ severity: 'warning', message: `${part.label}: ${message}`, ...at });
  const name = def.label;

  if (net === null) {
    if (def.optional) return [];
    switch (def.need) {
      case 'power':
        return [error(`${name} is not connected. Wire it to 5V.`)];
      case 'ground':
        return [error(`${name} is not connected. Wire it to GND.`)];
      case 'analog':
        return [error(`${name} is not connected. Wire it to an analog pin (A0–A5).`)];
      case 'sda':
        return [error(`${name} is not connected. Wire it to A4 (SDA).`)];
      case 'scl':
        return [error(`${name} is not connected. Wire it to A5 (SCL).`)];
      default:
        return [error(`${name} is not connected. Wire it to a numbered pin.`)];
    }
  }

  const out: CircuitIssue[] = [];
  switch (def.need) {
    case 'power':
      if (net === '3V3') out.push(warning(`${name} is on 3.3V. This part is made for 5V and may not work.`));
      else if (net !== '5V') out.push(error(`${name} must go to 5V, not ${netWords(net)}.`));
      break;
    case 'ground':
      if (net !== 'GND') out.push(error(`${name} must go to GND, not ${netWords(net)}.`));
      break;
    case 'analog':
      if (!ANALOG_NETS.includes(net)) out.push(error(`${name} needs an analog pin (A0–A5), not ${netWords(net)}.`));
      break;
    case 'sda':
      if (net !== 'A4') out.push(error(`${name} must go to A4 (the SDA pin), not ${netWords(net)}.`));
      break;
    case 'scl':
      if (net !== 'A5') out.push(error(`${name} must go to A5 (the SCL pin), not ${netWords(net)}.`));
      break;
    case 'digital':
    case 'pwm':
      if (!isIo(net)) {
        if (!def.allowPower || net === 'VIN') out.push(error(`${name} must go to a numbered pin, not ${netWords(net)}.`));
      } else if (def.need === 'pwm' && !PWM_NETS.includes(net)) {
        out.push(warning(`${netWords(net)} cannot do analogWrite, so ${name} is only fully on or off. Use a ~ pin (3, 5, 6, 9, 10, 11) for smooth control.`));
      }
      break;
  }
  if (net === 'D0' || net === 'D1') {
    out.push(warning(`pins 0 and 1 are also the USB serial line. Serial.print and uploading can misbehave — use pins 2–13.`));
  }
  return out;
}

/** Terminals that are not part of the "who drives this pin" bookkeeping. */
const isBusOrSupply = (def: TerminalDef) =>
  def.need === 'power' || def.need === 'ground' || def.need === 'sda' || def.need === 'scl';

/**
 * Check a circuit while it is being edited: missing and misplaced wires,
 * parts fighting over a pin, and each part type's own rules. Returns issues
 * in part order, errors and warnings together.
 */
export function checkCircuit(circuit: Circuit): CircuitIssue[] {
  const issues: CircuitIssue[] = [];
  /** I/O net -> the signal terminals wired to it. */
  const users = new Map<NetId, { part: Part; def: TerminalDef }[]>();

  for (const part of circuit.parts) {
    const partMod = partModule(part.type);
    if (!partMod) {
      issues.push({ severity: 'error', message: `${part.label}: this kind of part is not supported here.`, partId: part.id });
      continue;
    }
    const resolved = resolveTerminals(circuit, part);
    for (const t of resolved) {
      issues.push(...terminalIssues(part, t));
      if (t.net && isIo(t.net) && !isBusOrSupply(t.def)) {
        const list = users.get(t.net) ?? [];
        list.push({ part, def: t.def });
        users.set(t.net, list);
      }
    }
    if (partMod.check) {
      const byId = new Map(resolved.map((t) => [t.def.id, t]));
      const net = (terminal: string) => byId.get(terminal)?.net ?? null;
      const extra = partMod.check({
        circuit,
        part,
        props: effectiveProps(partMod.def, part),
        net,
        pin: (terminal: string) => {
          const n = net(terminal);
          return n ? netToPin(n) : null;
        },
      });
      issues.push(...extra);
    }
  }

  for (const [net, list] of users) {
    const drivers = list.filter((u) => u.def.drives);
    if (drivers.length > 1) {
      const names = drivers.map((u) => u.part.label);
      const message = `${joinNames(names)} are all connected to ${netWords(net)}. Each of them needs a pin of its own.`;
      // The first part keeps the pin; the others are the ones that have to move.
      for (const u of drivers.slice(1)) {
        issues.push({ severity: 'error', message, partId: u.part.id, terminal: u.def.id });
      }
    } else if (drivers.length === 1 && list.length > 1) {
      const names = list.map((u) => u.part.label);
      issues.push({
        severity: 'warning',
        message: `${joinNames(names)} share ${netWords(net)}. A pin is either an input or an output, so one of them will not behave as expected.`,
        partId: drivers[0].part.id,
        terminal: drivers[0].def.id,
      });
    }
  }
  return issues;
}

function joinNames(names: string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The issues that belong to one part. */
export function issuesOfPart(issues: readonly CircuitIssue[], partId: string): CircuitIssue[] {
  return issues.filter((i) => i.partId === partId);
}

/** True when the part has no 'error' issue (warnings do not stop it from working). */
export function partWorks(issues: readonly CircuitIssue[], partId: string): boolean {
  return !issues.some((i) => i.partId === partId && i.severity === 'error');
}

/**
 * Build the board for a simulation run: a fresh UNO with its built-in LED and
 * one runtime for every part that is wired correctly. Parts with an error are
 * left out (drawn, but dead) and reported in `issues`.
 */
export function buildCircuit(
  circuit: Circuit,
  clock: Clock,
  values: Readonly<Record<string, PartValues>> = {},
): BuiltCircuit {
  const board = new Board(clock);
  board.addPeripheral(new LedPeripheral(BUILTIN_LED_ID, 13));

  const issues = checkCircuit(circuit);
  const parts = new Map<string, BuiltPart>();

  for (const part of circuit.parts) {
    const partMod = partModule(part.type);
    if (!partMod) continue;
    const built: BuiltPart = { part, module: partMod, working: false, runtime: null };
    parts.set(part.id, built);
    if (!partWorks(issues, part.id)) continue;

    const byId = new Map(resolveTerminals(circuit, part).map((t) => [t.def.id, t]));
    const net = (terminal: string) => byId.get(terminal)?.net ?? null;
    const ctx: BuildContext = {
      board,
      part,
      props: effectiveProps(partMod.def, part),
      values: effectiveValues(partMod.def, values[part.id]),
      net,
      pin: (terminal: string) => {
        const n = net(terminal);
        return n ? netToPin(n) : null;
      },
    };
    try {
      const runtime = partMod.build(ctx);
      for (const p of runtime.peripherals) board.addPeripheral(p);
      built.runtime = runtime;
      built.working = true;
    } catch (err) {
      // A bug in one part must not stop the rest of the circuit from running.
      console.error(`part '${part.type}' could not be built`, err);
      issues.push({ severity: 'error', message: `${part.label}: this part could not be simulated.`, partId: part.id });
    }
  }
  return { board, parts, issues };
}
