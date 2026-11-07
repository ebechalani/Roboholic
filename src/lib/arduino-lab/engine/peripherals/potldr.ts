import type { BoardConfig, IBoard, PotLdrPeripheral as PotLdrContract, PotLdrState } from '../types';
import { PERIPHERAL_IDS } from '../types';

const ADC_MAX = 1023;
/** ADC value of the LDR divider at its darkest and brightest (it never reaches the rails). */
const LDR_ADC_MIN = 40;
const LDR_ADC_MAX = 940;

/** Which way an LDR divider moves with light (see `BoardConfig.ldrDirection`). */
export type LdrDirection = BoardConfig['ldrDirection'];

/** Settings of one potentiometer / LDR that do not come from the board it sits on. */
export interface PotLdrOptions {
  /** Peripheral id. Defaults to the ZERO1 board's `PERIPHERAL_IDS.POT_LDR`. */
  id?: string;
  /** What the pin reads from the start: the knob ('pot', the default) or the light sensor ('ldr'). */
  source?: 'pot' | 'ldr';
  /**
   * Direction of this LDR's divider. When absent the part follows the
   * board-wide `config.ldrDirection`, as the LDR of the ZERO1 board does.
   */
  ldrDirection?: LdrDirection;
}

/**
 * ADC value an LDR divider presents for a light level of 0..100 %: 40..940
 * when brighter reads higher, 940..40 when brighter reads lower.
 */
export function ldrDividerAdc(light: number, direction: LdrDirection): number {
  const span = (light / 100) * (LDR_ADC_MAX - LDR_ADC_MIN);
  return Math.round(direction === 'brighter-higher' ? LDR_ADC_MIN + span : LDR_ADC_MAX - span);
}

/**
 * The potentiometer and the LDR (light sensor), which share one analog pin
 * through the POT/LDR slide switch.
 *
 * Whatever the switch selects is presented to the board as the pin's ADC
 * value: the knob position directly, or the light level mapped through the
 * LDR divider in the direction given by `options.ldrDirection` or else by
 * `config.ldrDirection`. The knob, the light and the switch are physical, so
 * `reset()` keeps them.
 *
 * A stand-alone potentiometer or light sensor is the same part with the
 * switch left in one position (`options.source`).
 */
export class PotLdrPeripheral implements PotLdrContract {
  readonly id: string;
  readonly state: PotLdrState = { source: 'pot', pot: 512, light: 60, adc: 512 };
  private board: IBoard | null = null;
  private readonly ldrDirection: LdrDirection | undefined;

  constructor(
    readonly pin: number,
    options: PotLdrOptions = {},
  ) {
    this.id = options.id ?? PERIPHERAL_IDS.POT_LDR;
    this.ldrDirection = options.ldrDirection;
    if (options.source === 'ldr') {
      this.state.source = 'ldr';
      this.state.adc = this.ldrAdc();
    }
  }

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

  setSource(source: 'pot' | 'ldr'): void {
    this.state.source = source;
    this.refresh();
  }

  setPot(value: number): void {
    if (Number.isFinite(value)) this.state.pot = Math.round(Math.min(ADC_MAX, Math.max(0, value)));
    this.refresh();
  }

  setLight(percent: number): void {
    if (Number.isFinite(percent)) this.state.light = Math.min(100, Math.max(0, percent));
    this.refresh();
  }

  /** Recompute the ADC value (after a setter or a `config.ldrDirection` change) and present it to the board. */
  refresh(): void {
    this.state.adc = this.state.source === 'pot' ? this.state.pot : this.ldrAdc();
    this.board?.setAnalogInput(this.pin, this.state.adc);
  }

  private ldrAdc(): number {
    const direction = this.ldrDirection ?? this.board?.config.ldrDirection ?? 'brighter-higher';
    return ldrDividerAdc(this.state.light, direction);
  }
}
