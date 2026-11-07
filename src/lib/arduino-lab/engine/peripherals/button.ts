import type { BoardConfig, ButtonPeripheral as ButtonContract, ButtonState, IBoard } from '../types';

/** Duration of a `click()` when none is given, in milliseconds. */
const DEFAULT_CLICK_MS = 80;

/** How a button can be wired: with a pull-down resistor, a pull-up resistor, or no resistor at all. */
export type ButtonWiring = BoardConfig['buttonWiring'];

/** Settings of one button that do not come from the board it sits on. */
export interface ButtonOptions {
  /**
   * How this button is wired. When absent the button follows the board-wide
   * `config.buttonWiring`, as the two buttons of the ZERO1 board do.
   */
  wiring?: ButtonWiring;
}

/**
 * A tactile push button (the ZERO1 board has two).
 *
 * Pressing and releasing drives the pin level the wiring produces (the
 * button's own `options.wiring`, or else the board's `config.buttonWiring`):
 * with a pull-down resistor a press reads HIGH, with a pull-up it reads LOW,
 * and with no resistor at all a released button leaves the pin floating (so
 * the sketch needs `INPUT_PULLUP`). The pressed state is physical, so
 * `reset()` only re-applies it.
 */
export class ButtonPeripheral implements ButtonContract {
  readonly state: ButtonState = { pressed: false };
  private board: IBoard | null = null;
  private readonly wiring: ButtonWiring | undefined;

  constructor(
    readonly id: string,
    readonly pin: number,
    options: ButtonOptions = {},
  ) {
    this.wiring = options.wiring;
  }

  attach(board: IBoard): void {
    this.board = board;
    // A board reset clears every pin, so drive the level again once it is done.
    board.on((e) => {
      if (e.type === 'reset') this.refresh();
    });
    this.refresh();
  }

  reset(): void {
    this.refresh();
  }

  press(): void {
    this.state.pressed = true;
    this.refresh();
  }

  release(): void {
    this.state.pressed = false;
    this.refresh();
  }

  async click(ms = DEFAULT_CLICK_MS): Promise<void> {
    this.press();
    if (this.board) await this.board.clock.sleep(ms);
    this.release();
  }

  /** Drive the pin level that matches `pressed` and the wiring (call after `config.buttonWiring` changes). */
  refresh(): void {
    if (!this.board) return;
    const wiring = this.wiring ?? this.board.config.buttonWiring;
    this.board.setDigitalInput(this.pin, wiredLevel(wiring, this.state.pressed));
  }
}

/** Level the pin sees for a given wiring; `null` is a floating pin. */
function wiredLevel(wiring: ButtonWiring, pressed: boolean): 0 | 1 | null {
  switch (wiring) {
    case 'pulldown':
      return pressed ? 1 : 0;
    case 'pullup':
      return pressed ? 0 : 1;
    case 'none':
      return pressed ? 0 : null;
  }
}
