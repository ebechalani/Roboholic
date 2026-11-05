/**
 * Geometry of the Arduino UNO as the lab draws it: the header holes a wire
 * can end on, and the landmarks the board view needs. Everything is in
 * board-local pixels with the origin at the top-left corner of the PCB.
 *
 * The canvas, the wire router and `circuit/build.ts` all read this table, so
 * a hole is clickable exactly where it is drawn.
 */
import type { HeaderPin, NetId } from './types';

/** PCB size. */
export const UNO_SIZE = { w: 460, h: 320 } as const;
/** Distance between neighbouring holes of a header. */
export const HEADER_PITCH = 18;
/** Y of the top header row (digital pins) and of the bottom one (power + analog). */
export const TOP_HEADER_Y = 24;
export const BOTTOM_HEADER_Y = 296;

const PWM = new Set(['D3', 'D5', 'D6', 'D9', 'D10', 'D11']);

function row(
  edge: 'top' | 'bottom',
  startX: number,
  holes: readonly (readonly [id: string, label: string, net: NetId | null])[],
): HeaderPin[] {
  const y = edge === 'top' ? TOP_HEADER_Y : BOTTOM_HEADER_Y;
  return holes.map(([id, label, net], i) => ({
    id,
    label,
    net,
    x: startX + i * HEADER_PITCH,
    y,
    edge,
    ...(PWM.has(id) ? { pwm: true } : {}),
  }));
}

/**
 * Every hole of the UNO R3 headers, in the order they sit on the real board
 * (USB connector on the left, digital pins along the top).
 */
export const UNO_HEADER_PINS: readonly HeaderPin[] = [
  // Top header, left block: I2C, AREF, GND and D13..D8.
  ...row('top', 110, [
    ['SCL', 'SCL', 'A5'],
    ['SDA', 'SDA', 'A4'],
    ['AREF', 'AREF', null],
    ['GND.3', 'GND', 'GND'],
    ['D13', '13', 'D13'],
    ['D12', '12', 'D12'],
    ['D11', '~11', 'D11'],
    ['D10', '~10', 'D10'],
    ['D9', '~9', 'D9'],
    ['D8', '8', 'D8'],
  ]),
  // Top header, right block: D7..D0.
  ...row('top', 300, [
    ['D7', '7', 'D7'],
    ['D6', '~6', 'D6'],
    ['D5', '~5', 'D5'],
    ['D4', '4', 'D4'],
    ['D3', '~3', 'D3'],
    ['D2', '2', 'D2'],
    ['D1', 'TX 1', 'D1'],
    ['D0', 'RX 0', 'D0'],
  ]),
  // Bottom header, power block.
  ...row('bottom', 164, [
    ['NC', '', null],
    ['IOREF', 'IOREF', null],
    ['RESET', 'RESET', null],
    ['3V3', '3.3V', '3V3'],
    ['5V', '5V', '5V'],
    ['GND.1', 'GND', 'GND'],
    ['GND.2', 'GND', 'GND'],
    ['VIN', 'VIN', 'VIN'],
  ]),
  // Bottom header, analog block.
  ...row('bottom', 318, [
    ['A0', 'A0', 'A0'],
    ['A1', 'A1', 'A1'],
    ['A2', 'A2', 'A2'],
    ['A3', 'A3', 'A3'],
    ['A4', 'A4', 'A4'],
    ['A5', 'A5', 'A5'],
  ]),
];

const BY_ID = new Map(UNO_HEADER_PINS.map((p) => [p.id, p]));

/** Look a hole up by its id. */
export function headerPin(id: string): HeaderPin | undefined {
  return BY_ID.get(id);
}

/** The holes that can take a wire. */
export const WIRABLE_PINS: readonly HeaderPin[] = UNO_HEADER_PINS.filter((p) => p.net !== null);

/**
 * The hole the lab reaches for when it wires a net by itself (auto power
 * wires, the pin drop-down in the inspector): the hole printed with the
 * net's own name.
 */
export function defaultHoleForNet(net: NetId): string {
  return net === 'GND' ? 'GND.1' : net;
}

/** Every hole that belongs to a net (GND has three, A4 and A5 have two). */
export function holesOfNet(net: NetId): HeaderPin[] {
  return UNO_HEADER_PINS.filter((p) => p.net === net);
}

/** Where the non-header features of the board sit, for the board view. */
export const UNO_LANDMARKS = {
  /** USB-B socket (overhangs the left edge). */
  usb: { x: -14, y: 38, w: 74, h: 66 },
  /** Barrel jack. */
  jack: { x: -6, y: 214, w: 70, h: 62 },
  /** ATmega328P DIP chip. */
  chip: { x: 246, y: 196, w: 176, h: 38 },
  /** Reset push button (clicking it restarts the sketch while simulating). */
  reset: { x: 84, y: 44, r: 9 },
  /** Status LEDs: power, the built-in LED on pin 13, and serial activity. */
  leds: {
    on: { x: 404, y: 128 },
    l: { x: 196, y: 74 },
    tx: { x: 196, y: 94 },
    rx: { x: 196, y: 110 },
  },
} as const;
