/**
 * The switching model behind the relay part. It is written like the parts in
 * `engine/peripherals` and joins the board the same way; it sits here, with
 * the lights family, because the ZERO1 board the engine came from has no
 * relay.
 */
import type { BoardEvent, IBoard, Peripheral } from '../../../engine/types';

/** What the relay view draws. */
export interface RelayState {
  /** The relay has switched: its contact is closed and whatever it controls is on. */
  on: boolean;
}

/** Level on the IN pin that switches a relay module on. */
export type RelayTrigger = 'high' | 'low';

/** Optional settings of a `RelayPeripheral`. */
export interface RelayOptions {
  /** 'high' (default): the relay is on while IN is HIGH. 'low': it is on while IN is LOW. */
  trigger?: RelayTrigger;
}

/**
 * A relay module: a switch the sketch flips through the module's IN pin.
 *
 * The relay is on while IN is driven to its trigger level, and "driven"
 * means the pin is an OUTPUT. A pin the sketch has not set up is a floating
 * input, and that switches nothing: a low-trigger relay therefore stays off
 * until `pinMode(pin, OUTPUT)` and clicks on right then, because an output
 * starts LOW. That surprises people on the real module too.
 *
 * `analogWrite` cannot hold a relay half way; it counts as HIGH above half
 * duty, which is the pin level the board reports.
 */
export class RelayPeripheral implements Peripheral {
  readonly state: RelayState = { on: false };
  private board: IBoard | null = null;
  private readonly onLevel: 0 | 1;

  constructor(
    readonly id: string,
    readonly pin: number,
    options: RelayOptions = {},
  ) {
    this.onLevel = options.trigger === 'low' ? 0 : 1;
  }

  attach(board: IBoard): void {
    this.board = board;
    board.on((e) => this.onEvent(e));
    this.refresh();
  }

  reset(): void {
    this.state.on = false;
  }

  /** Re-read the IN pin and switch to match it. */
  refresh(): void {
    if (!this.board) return;
    const { mode, level } = this.board.pins[this.pin];
    this.state.on = mode === 'OUTPUT' && level === this.onLevel;
  }

  private onEvent(e: BoardEvent): void {
    if (e.type !== 'pinMode' && e.type !== 'digitalWrite' && e.type !== 'analogWrite') return;
    if (e.pin === this.pin) this.refresh();
  }
}
