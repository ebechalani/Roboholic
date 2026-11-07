import type { BoardConfig, BoardEvent, BuzzerPeripheral as BuzzerContract, BuzzerState, IBoard } from '../types';
import { PERIPHERAL_IDS } from '../types';

/** Frequency an active buzzer produces on its own when its pin is HIGH. */
const ACTIVE_BUZZER_HZ = 2500;

/** The two kinds of buzzer: 'active' makes its own sound, 'passive' needs `tone()`. */
export type BuzzerType = BoardConfig['buzzerType'];

/** Optional settings of a `BuzzerPeripheral`. */
export interface BuzzerOptions {
  /** Peripheral id. Defaults to the ZERO1 board's `PERIPHERAL_IDS.BUZZER`; a board with several buzzers gives each its own. */
  id?: string;
  /**
   * Which kind of buzzer this one is. When absent the buzzer follows the
   * board-wide `config.buzzerType`, as the buzzer of the ZERO1 board does.
   */
  type?: BuzzerType;
}

/**
 * A buzzer between a pin and GND (the ZERO1 board has one).
 *
 * `tone()` on its pin always sounds at the requested frequency. An active
 * buzzer (the buzzer's own `options.type`, or else the board's
 * `config.buzzerType`, where 'active' is the default) also sounds on a plain
 * `digitalWrite(pin, HIGH)`, at a fixed pitch; a passive buzzer stays silent
 * without `tone()`. `state.level` mirrors the pin.
 */
export class BuzzerPeripheral implements BuzzerContract {
  readonly id: string;
  readonly state: BuzzerState = { freq: null, level: 0 };
  private board: IBoard | null = null;
  private readonly type: BuzzerType | undefined;

  constructor(
    readonly pin: number,
    options: BuzzerOptions = {},
  ) {
    this.id = options.id ?? PERIPHERAL_IDS.BUZZER;
    this.type = options.type;
  }

  attach(board: IBoard): void {
    this.board = board;
    board.on((e) => this.onEvent(e));
  }

  reset(): void {
    this.state.level = 0;
    this.state.freq = null;
  }

  /** Re-evaluate the sound from the pin (call after `config.buzzerType` changed). */
  refresh(): void {
    if (!this.board) return;
    const { level, tone } = this.board.pins[this.pin];
    this.state.level = level;
    const type = this.type ?? this.board.config.buzzerType;
    const selfSounding = type === 'active' && level === 1;
    this.state.freq = tone ?? (selfSounding ? ACTIVE_BUZZER_HZ : null);
  }

  private onEvent(e: BoardEvent): void {
    if (e.type !== 'tone' && e.type !== 'digitalWrite' && e.type !== 'analogWrite') return;
    if (e.pin === this.pin) this.refresh();
  }
}
