import type { BoardEvent, IBoard, RgbPeripheral as RgbContract, RgbState } from '../types';
import { PERIPHERAL_IDS } from '../types';

/** Optional settings of an `RgbPeripheral`. */
export interface RgbOptions {
  /** Peripheral id. Defaults to the ZERO1 board's `PERIPHERAL_IDS.RGB`; a board with several NeoPixel parts gives each its own. */
  id?: string;
  /**
   * How many pixels the part has (a ring of 8, a strip of 12...). When given,
   * `state.pixels` remembers the colour of every one of them. When absent the
   * part is a single LED, like the one on the ZERO1 board, and only
   * `r`/`g`/`b` are kept.
   */
  pixels?: number;
}

/**
 * WS2812B ("NeoPixel") RGB LEDs driven from a single data pin: the one LED
 * on the ZERO1 board, or a ring or strip of them.
 *
 * Shows every `pixels` frame the sketch sends to its pin
 * (`Adafruit_NeoPixel::show()`); the library has already applied its
 * brightness setting. `r`/`g`/`b` are the first colour of the frame and
 * `count` is how many pixels the sketch declared.
 *
 * A part created with `options.pixels` also keeps the whole frame in
 * `state.pixels`, one entry per pixel it has: pixels the frame does not reach
 * are dark, and colours past the last pixel are counted but not displayed,
 * because there is no LED to show them.
 */
export class RgbPeripheral implements RgbContract {
  readonly id: string;
  readonly state: RgbState = { r: 0, g: 0, b: 0, count: 0 };

  constructor(
    readonly pin: number,
    options: RgbOptions = {},
  ) {
    this.id = options.id ?? PERIPHERAL_IDS.RGB;
    if (options.pixels !== undefined) {
      this.state.pixels = new Array<number>(Math.max(0, Math.trunc(options.pixels) || 0)).fill(0);
    }
  }

  attach(board: IBoard): void {
    board.on((e) => this.onEvent(e));
  }

  reset(): void {
    this.state.r = 0;
    this.state.g = 0;
    this.state.b = 0;
    this.state.count = 0;
    this.state.pixels?.fill(0);
  }

  private onEvent(e: BoardEvent): void {
    if (e.type !== 'pixels' || e.pin !== this.pin) return;
    const packed = e.colors[0] ?? 0;
    this.state.r = (packed >> 16) & 0xff;
    this.state.g = (packed >> 8) & 0xff;
    this.state.b = packed & 0xff;
    this.state.count = e.colors.length;
    const { pixels } = this.state;
    if (!pixels) return;
    // Written in place: the view holds on to this array between frames.
    for (let i = 0; i < pixels.length; i++) pixels[i] = (e.colors[i] ?? 0) & 0xffffff;
  }
}
