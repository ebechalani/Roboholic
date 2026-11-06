import type { IBoard, Peripheral } from '../types';

/** Which level the output of a digital sensor module takes while it senses something. */
export type ActiveLevel = 'high' | 'low';

/** What a digital sensor module shows the UI. */
export interface DigitalSensorState {
  /** True while the sensor senses its thing (motion, a magnet, a flame...). */
  active: boolean;
}

/** Settings of one digital sensor module. */
export interface DigitalSensorOptions {
  /** Output level while the sensor is active (default 'high'); it rests at the opposite level. */
  activeLevel?: ActiveLevel;
}

/**
 * A sensor module with one digital output: a PIR motion sensor, a tilt
 * switch, an IR obstacle sensor, a touch pad, a Hall sensor and the like.
 *
 * On the wire they all behave the same way: the output rests at one level
 * and takes the other for as long as the sensor senses something. Which
 * level means "sensing" depends on the module (`options.activeLevel`): a PIR
 * goes HIGH on motion, an obstacle sensor goes LOW. The module always drives
 * its output, so the pin never floats. What the sensor senses is physical,
 * so `reset()` only drives the pin again.
 */
export class DigitalSensorPeripheral implements Peripheral {
  readonly state: DigitalSensorState = { active: false };
  readonly activeLevel: ActiveLevel;
  private board: IBoard | null = null;

  constructor(
    readonly id: string,
    readonly pin: number,
    options: DigitalSensorOptions = {},
  ) {
    this.activeLevel = options.activeLevel ?? 'high';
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

  /** The sensor starts (`true`) or stops (`false`) sensing its thing. */
  setActive(active: boolean): void {
    this.state.active = active;
    this.refresh();
  }

  /** Drive the pin level that matches `active` and `activeLevel`. */
  refresh(): void {
    if (!this.board) return;
    const activeHigh = this.activeLevel === 'high';
    this.board.setDigitalInput(this.pin, this.state.active === activeHigh ? 1 : 0);
  }
}
