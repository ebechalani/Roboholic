/**
 * Words and choices for the UNO's header holes: what the inspector offers in
 * a terminal's pin drop-down, and how a hole is called in a sentence.
 */
import { resolveTerminals } from '@/lib/arduino-lab/circuit/build';
import { UNO_HEADER_PINS, headerPin } from '@/lib/arduino-lab/circuit/uno';
import { netToPin, type Circuit, type NetId, type TerminalDef, type Wire } from '@/lib/arduino-lab/circuit/types';

/** One entry of a pin drop-down. */
export interface PinChoice {
  /** `HeaderPin.id` of the hole. */
  id: string;
  label: string;
}

/** A titled group of entries. */
export interface PinGroup {
  label: string;
  pins: PinChoice[];
}

const HOLE_NAMES: Readonly<Record<string, string>> = {
  D0: 'Pin 0 (RX)',
  D1: 'Pin 1 (TX)',
  A4: 'A4 (SDA)',
  A5: 'A5 (SCL)',
  SDA: 'SDA (top row)',
  SCL: 'SCL (top row)',
  '5V': '5V',
  '3V3': '3.3V',
  VIN: 'VIN',
  'GND.1': 'GND',
  'GND.2': 'GND (second hole)',
  'GND.3': 'GND (top row)',
};

/** What a hole is called: 'Pin 7', 'Pin 9 ~', 'A0', '5V', 'GND (top row)'. */
export function holeName(pinId: string): string {
  const named = HOLE_NAMES[pinId];
  if (named) return named;
  const hole = headerPin(pinId);
  if (!hole) return pinId;
  if (/^D\d+$/.test(hole.id)) return `Pin ${hole.id.slice(1)}${hole.pwm ? ' ~' : ''}`;
  return hole.label || hole.id;
}

const choice = (id: string): PinChoice => ({ id, label: holeName(id) });
const choices = (ids: readonly string[]): PinChoice[] => ids.map(choice);

/** D2…D13, lowest first. */
const DIGITAL_IDS = UNO_HEADER_PINS.filter((p) => /^D\d+$/.test(p.id) && p.id !== 'D0' && p.id !== 'D1')
  .map((p) => p.id)
  .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
const PWM_IDS = DIGITAL_IDS.filter((id) => headerPin(id)?.pwm);
const PLAIN_IDS = DIGITAL_IDS.filter((id) => !headerPin(id)?.pwm);
const ANALOG_IDS = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
const SERIAL_IDS = ['D0', 'D1'];
const GROUND_IDS = ['GND.1', 'GND.2', 'GND.3'];

/**
 * The holes that suit a terminal, grouped the way the inspector lists them.
 * The best choices come first.
 */
export function pinGroups(terminal: Pick<TerminalDef, 'need' | 'allowPower'>): PinGroup[] {
  switch (terminal.need) {
    case 'power':
      return [{ label: 'Power', pins: choices(['5V', '3V3']) }];
    case 'ground':
      return [{ label: 'Ground', pins: choices(GROUND_IDS) }];
    case 'analog':
      return [{ label: 'Analog pins', pins: choices(ANALOG_IDS) }];
    case 'sda':
      return [{ label: 'I2C data (SDA)', pins: choices(['A4', 'SDA']) }];
    case 'scl':
      return [{ label: 'I2C clock (SCL)', pins: choices(['A5', 'SCL']) }];
    case 'digital':
    case 'pwm': {
      const groups: PinGroup[] =
        terminal.need === 'pwm'
          ? [
              { label: 'PWM pins (~), best for this part', pins: choices(PWM_IDS) },
              { label: 'Other digital pins', pins: choices(PLAIN_IDS) },
            ]
          : [{ label: 'Digital pins', pins: choices(DIGITAL_IDS) }];
      groups.push({ label: 'Analog pins (they work as digital pins too)', pins: choices(ANALOG_IDS) });
      groups.push({ label: 'Serial pins (better left free)', pins: choices(SERIAL_IDS) });
      if (terminal.allowPower) groups.push({ label: 'Always on or off', pins: choices(['5V', '3V3', 'GND.1']) });
      return groups;
    }
  }
}

/** True when one of the groups offers this hole. */
export function offersPin(groups: readonly PinGroup[], pinId: string): boolean {
  return groups.some((g) => g.pins.some((p) => p.id === pinId));
}

/**
 * Which parts use each numbered pin for a signal: net -> labels of the parts
 * wired to it. Supply and I2C terminals do not count (they are meant to be shared).
 */
export function pinUsers(circuit: Circuit): Map<NetId, { partId: string; label: string }[]> {
  const users = new Map<NetId, { partId: string; label: string }[]>();
  for (const part of circuit.parts) {
    for (const t of resolveTerminals(circuit, part)) {
      if (!t.net || netToPin(t.net) === null) continue;
      if (t.def.need === 'power' || t.def.need === 'ground' || t.def.need === 'sda' || t.def.need === 'scl') continue;
      const list = users.get(t.net) ?? [];
      if (!list.some((u) => u.partId === part.id)) list.push({ partId: part.id, label: part.label });
      users.set(t.net, list);
    }
  }
  return users;
}

/** Where a wire goes, in words: "LED 1 (S) to Pin 13". */
export function wireWords(circuit: Circuit, wire: Wire): string {
  const part = circuit.parts.find((p) => p.id === wire.part);
  const terminal = part ? resolveTerminals(circuit, part).find((t) => t.def.id === wire.terminal) : undefined;
  const from = part ? `${part.label}${terminal ? ` (${terminal.def.label})` : ''}` : 'A part';
  return `${from} to ${holeName(wire.pin)}`;
}
