import type { BoardEvent, IBoard, Peripheral } from '../types';
import { PULLUP_GLOW } from './led';

/** Light output of a colour that is fully on. */
const FULL = 255;

/** Light output of the three colours of an RGB LED, 0 (dark) .. 255 (fully on) each. */
export interface RgbLedState {
  r: number;
  g: number;
  b: number;
}

/** The pins the red, green and blue legs of an RGB LED are wired to. */
export interface RgbLedPins {
  r: number;
  g: number;
  b: number;
}

/** Which leg the three colours of an RGB LED share. */
export type RgbLedCommon = 'cathode' | 'anode';

/** Optional settings of an `RgbLedPeripheral`. */
export interface RgbLedOptions {
  /**
   * 'cathode' (default): the shared leg goes to GND and a HIGH pin lights its
   * colour. 'anode': the shared leg goes to 5V and a LOW pin lights its colour.
   */
  common?: RgbLedCommon;
}

/**
 * A four-legged RGB LED: a red, a green and a blue LED in one housing, each
 * on a pin of its own (through a series resistor) and all sharing the fourth
 * leg.
 *
 * On a common-cathode LED every colour follows its pin like a single LED
 * does: `digitalWrite(pin, HIGH)` lights it fully, `analogWrite` on a PWM pin
 * dims it to the duty, and `pinMode(pin, INPUT_PULLUP)` makes it glow faintly.
 *
 * On a common-anode LED the colours sit between 5V and their pins, so it is
 * the other way round: a colour is fully on while its pin is an OUTPUT at
 * LOW, and `analogWrite(pin, 255)` turns it off. A pin the sketch has not
 * made an OUTPUT cannot pull its leg down, so that colour stays dark.
 */
export class RgbLedPeripheral implements Peripheral {
  readonly state: RgbLedState = { r: 0, g: 0, b: 0 };
  private board: IBoard | null = null;
  private readonly common: RgbLedCommon;

  constructor(
    readonly id: string,
    readonly pins: Readonly<RgbLedPins>,
    options: RgbLedOptions = {},
  ) {
    this.common = options.common ?? 'cathode';
  }

  attach(board: IBoard): void {
    this.board = board;
    board.on((e) => this.onEvent(e));
    this.refresh();
  }

  reset(): void {
    this.state.r = 0;
    this.state.g = 0;
    this.state.b = 0;
  }

  /** Recompute the three colours from their pins. */
  refresh(): void {
    if (!this.board) return;
    this.state.r = this.output(this.board, this.pins.r);
    this.state.g = this.output(this.board, this.pins.g);
    this.state.b = this.output(this.board, this.pins.b);
  }

  /** Light output of the colour wired to `pin`. */
  private output(board: IBoard, pin: number): number {
    const { mode, level, pwm } = board.pins[pin];
    if (mode === 'OUTPUT') {
      const drive = pwm ?? level * FULL;
      return this.common === 'anode' ? FULL - drive : drive;
    }
    // Not an output. A common-anode colour needs its pin to pull LOW, which an input cannot do.
    if (this.common === 'anode' || level === 0) return 0;
    // HIGH without being an output: lit like the single LED, which only dims for an explicit INPUT_PULLUP.
    return mode === 'INPUT_PULLUP' ? Math.round(PULLUP_GLOW * FULL) : FULL;
  }

  private onEvent(e: BoardEvent): void {
    if (e.type !== 'pinMode' && e.type !== 'digitalWrite' && e.type !== 'analogWrite') return;
    if (e.pin === this.pins.r || e.pin === this.pins.g || e.pin === this.pins.b) this.refresh();
  }
}
