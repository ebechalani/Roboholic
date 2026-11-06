import type { IBoard, Peripheral } from '../types';

const ADC_MAX = 1023;
/** Output at power-on: mid-scale, like a potentiometer left in the middle. */
const DEFAULT_LEVEL = 512;

/** What an analog sensor module shows the UI. */
export interface AnalogSensorState {
  /** The ADC value (0..1023) the sensor presents on its output. */
  value: number;
}

/**
 * A sensor module with one analog output: an LM35 temperature sensor, a
 * microphone, a gas sensor, a soil moisture probe and the like.
 *
 * To the board they are all a voltage on an analog pin, so the model is the
 * same for every one of them: the level set with `setLevel()` is what
 * `analogRead()` returns. What the level stands for (degrees, loudness,
 * moisture) is up to the sketch. The surroundings do not change on `reset()`.
 */
export class AnalogSensorPeripheral implements Peripheral {
  readonly state: AnalogSensorState = { value: DEFAULT_LEVEL };
  private board: IBoard | null = null;

  constructor(
    readonly id: string,
    readonly pin: number,
  ) {}

  attach(board: IBoard): void {
    this.board = board;
    // A board reset clears every pin, so present the value again once it is done.
    board.on((e) => {
      if (e.type === 'reset') this.refresh();
    });
    this.refresh();
  }

  reset(): void {
    this.refresh();
  }

  /** Set the output, as an ADC value: clamped to 0..1023 and rounded. Values that are not numbers are ignored. */
  setLevel(value: number): void {
    if (Number.isFinite(value)) this.state.value = Math.round(Math.min(ADC_MAX, Math.max(0, value)));
    this.refresh();
  }

  /** Present the value to the board again. */
  refresh(): void {
    this.board?.setAnalogInput(this.pin, this.state.value);
  }
}
