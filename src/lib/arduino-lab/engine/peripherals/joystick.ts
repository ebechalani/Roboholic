import type { IBoard, Peripheral } from '../types';

const ADC_MAX = 1023;
/** ADC value of an axis while the stick rests in the middle. */
const CENTRE = 512;

/** What a joystick module shows the UI. */
export interface JoystickState {
  /** Left-right position as the ADC value on VRx: 0..1023, 512 in the middle. */
  x: number;
  /** Up-down position as the ADC value on VRy: 0..1023, 512 in the middle. */
  y: number;
  /** The stick is pushed down (its built-in button). */
  pressed: boolean;
}

/**
 * A two-axis thumb joystick module (KY-023): two potentiometers moved by one
 * stick, and a push button under it.
 *
 * Each axis is presented to the board as the ADC value of its pin. The
 * button has no resistor of its own: pressed it pulls SW to GND, released it
 * leaves the pin floating, so the sketch needs `INPUT_PULLUP` (and then reads
 * LOW while pressed). SW may be left unconnected (`swPin` null); the stick
 * still clicks, the board just does not see it. Where the stick is held is
 * physical, so `reset()` only presents it again.
 */
export class JoystickPeripheral implements Peripheral {
  readonly state: JoystickState = { x: CENTRE, y: CENTRE, pressed: false };
  private board: IBoard | null = null;

  constructor(
    readonly id: string,
    readonly xPin: number,
    readonly yPin: number,
    readonly swPin: number | null = null,
  ) {}

  attach(board: IBoard): void {
    this.board = board;
    // A board reset clears every pin, so present the stick again once it is done.
    board.on((e) => {
      if (e.type === 'reset') this.refresh();
    });
    this.refresh();
  }

  reset(): void {
    this.refresh();
  }

  /** Move the stick left-right: 0..1023, clamped and rounded. Values that are not numbers are ignored. */
  setX(value: number): void {
    if (Number.isFinite(value)) this.state.x = toAdc(value);
    this.refresh();
  }

  /** Move the stick up-down: 0..1023, clamped and rounded. Values that are not numbers are ignored. */
  setY(value: number): void {
    if (Number.isFinite(value)) this.state.y = toAdc(value);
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

  /** Present both axes and the button to the board again. */
  refresh(): void {
    if (!this.board) return;
    this.board.setAnalogInput(this.xPin, this.state.x);
    this.board.setAnalogInput(this.yPin, this.state.y);
    if (this.swPin !== null) this.board.setDigitalInput(this.swPin, this.state.pressed ? 0 : null);
  }
}

function toAdc(value: number): number {
  return Math.round(Math.min(ADC_MAX, Math.max(0, value)));
}
