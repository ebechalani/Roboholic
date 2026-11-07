import type { BoardConfig, BoardEvent, IBoard, SevenSegPeripheral as SevenSegContract, SevenSegState } from '../types';
import { PERIPHERAL_IDS } from '../types';

/** Outputs of the 74HC595: one per segment a..g plus the decimal point. */
const SEGMENT_COUNT = 8;

/** Whether a 1 ('cathode') or a 0 ('anode') on a 74HC595 output lights its segment. */
export type SevenSegCommon = BoardConfig['sevenSegCommon'];
/** Which 74HC595 output drives segment a: 'Q0=a' means Q0..Q6 = a..g and Q7 = dp, 'Q7=a' the reverse. */
export type SevenSegOrder = BoardConfig['sevenSegOrder'];

/** Optional settings of a `SevenSegPeripheral`. */
export interface SevenSegOptions {
  /** Peripheral id. Defaults to the ZERO1 board's `PERIPHERAL_IDS.SEVEN_SEG`; a board with several displays gives each its own. */
  id?: string;
  /**
   * Kind of digit this display has. When absent it follows the board-wide
   * `config.sevenSegCommon`, as the display of the ZERO1 board does.
   */
  common?: SevenSegCommon;
  /**
   * How this display's shift register is wired to its segments. When absent
   * it follows the board-wide `config.sevenSegOrder`.
   */
  order?: SevenSegOrder;
}

/**
 * A single 7-segment digit, driven by a 74HC595 shift register (the ZERO1
 * board has one).
 *
 * Every rising edge on the clock pin shifts the data pin's level into the
 * shift register; a rising edge on the latch pin copies the shift register to
 * the outputs (`latched`). Which output lights which segment, and whether a
 * 1 or a 0 lights it, follow the display's own `options.order` and
 * `options.common`, or else `config.sevenSegOrder` and
 * `config.sevenSegCommon`. This is exactly what `shiftOut()` followed by a
 * latch pulse produces.
 */
export class SevenSegPeripheral implements SevenSegContract {
  readonly id: string;
  readonly state: SevenSegState = {
    segments: new Array<boolean>(SEGMENT_COUNT).fill(false),
    latched: 0,
    shift: 0,
  };
  private board: IBoard | null = null;
  private readonly common: SevenSegCommon | undefined;
  private readonly order: SevenSegOrder | undefined;

  constructor(
    readonly dataPin: number,
    readonly latchPin: number,
    readonly clockPin: number,
    options: SevenSegOptions = {},
  ) {
    this.id = options.id ?? PERIPHERAL_IDS.SEVEN_SEG;
    this.common = options.common;
    this.order = options.order;
  }

  attach(board: IBoard): void {
    this.board = board;
    board.on((e) => this.onEvent(e));
    this.refresh();
  }

  reset(): void {
    this.state.shift = 0;
    this.state.latched = 0;
    this.refresh();
  }

  /** Recompute the lit segments from the latched byte and the settings (call after `config.sevenSeg*` changed). */
  refresh(): void {
    if (!this.board) return;
    const order = this.order ?? this.board.config.sevenSegOrder;
    const common = this.common ?? this.board.config.sevenSegCommon;
    for (let segment = 0; segment < SEGMENT_COUNT; segment++) {
      const bit = order === 'Q0=a' ? segment : SEGMENT_COUNT - 1 - segment;
      const outputHigh = ((this.state.latched >> bit) & 1) === 1;
      this.state.segments[segment] = common === 'anode' ? !outputHigh : outputHigh;
    }
  }

  private onEvent(e: BoardEvent): void {
    if (e.type !== 'digitalWrite' || !this.board) return;
    const risingEdge = e.prev === 0 && e.level === 1;
    if (!risingEdge) return;
    if (e.pin === this.clockPin) {
      const dataBit = this.board.pins[this.dataPin].level;
      this.state.shift = ((this.state.shift << 1) | dataBit) & 0xff;
    } else if (e.pin === this.latchPin) {
      this.state.latched = this.state.shift;
      this.refresh();
    }
  }
}
