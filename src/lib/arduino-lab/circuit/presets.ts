/**
 * Starting circuits (docs/ARDUINO_LAB.md §11): a bare UNO, the ZERO1 Smart
 * Board expressed as parts and wires, and the small builder that the presets
 * and the example projects use to write a circuit down in a few lines.
 *
 * The builder lays its parts out the way the canvas expects them: in rows
 * above the board, pins lined up, far enough apart that neither the names
 * nor the sliders of two neighbours touch.
 */
import { Z1 } from '../engine/types';
import { defaultProps, partModule } from './catalog';
import { TERMINAL_STUB } from './layout';
import { UNO_SIZE, defaultHoleForNet, headerPin } from './uno';
import { pinToNet, type Circuit, type Part, type PartDef, type PartProps, type Wire } from './types';

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

/** Free space between the pins of the row nearest the board and the board's top edge: room for the wires to bend. */
export const BOARD_CLEARANCE = 60;
/** Free space between two neighbours in a row. */
export const PART_GAP = 20;
/** Free space between a row and the row above it. */
export const ROW_GAP = 20;

// What the canvas draws around a body (see `partBounds` in the canvas's
// geometry): the part's name above it and, while the simulation runs, one
// slider per range control stacked above the name.
/** Room above a body for the part's name. */
const LABEL_ROOM = 18;
/** Average width of one character of that name (11 px text). */
const LABEL_CHAR_WIDTH = 6.4;
/** Size of one slider. */
const SLIDER_WIDTH = 120;
const SLIDER_HEIGHT = 30;

/** The space one part needs on the canvas, measured from its body. */
interface Footprint {
  /** Full width: the body, or its name or its sliders when those are wider. */
  width: number;
  /** Room needed above the body's top edge. */
  above: number;
  /** Room needed below the body's top edge: the body and the pins under it. */
  below: number;
}

/** The space a part of this type takes with this name. The width is even, so a body centred in it lands on whole pixels. */
function footprintOf(def: PartDef, label: string): Footprint {
  const sliders = def.controls.filter((c) => c.kind === 'range').length;
  const widest = Math.max(def.size.w, label.length * LABEL_CHAR_WIDTH, sliders > 0 ? SLIDER_WIDTH : 0);
  return {
    width: 2 * Math.ceil(widest / 2),
    above: LABEL_ROOM + sliders * SLIDER_HEIGHT,
    below: def.size.h + TERMINAL_STUB,
  };
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

/** How one part of a circuit is written down. */
export interface PartSpec {
  /**
   * Id of the part, unique in the circuit. It is also the id of the part's
   * engine peripheral and the key of its control positions. Default: the
   * type with a number, 'led-1', as the palette would name it.
   */
  id?: string;
  /** Name shown above the part. Default: the type's prefix with a number, 'LED 1'. */
  label?: string;
  /** Settings that differ from the defaults of the type. */
  props?: PartProps;
  /**
   * Terminal id → header hole (`HeaderPin.id`: 'D9', 'A0', 'GND.2'). The
   * supply terminals may be left out: they go to 5V and GND by themselves.
   */
  wires?: Readonly<Record<string, string>>;
}

/** Writes a circuit down part by part; `build()` gives every part its place on the canvas. */
export interface CircuitBuilder {
  /** Add a part to the current row, to the right of the parts already in it, with its wires. */
  add(type: string, spec?: PartSpec): CircuitBuilder;
  /** Start a new row above the current one. */
  row(): CircuitBuilder;
  /** The finished circuit. The builder can go on being used; every call gives a fresh copy. */
  build(): Circuit;
}

/** A part waiting for its place. */
interface Placed {
  part: Part;
  def: PartDef;
}

/** The first of `<prefix>1`, `<prefix>2`, … that is not taken yet. */
function firstFree(prefix: string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) {
    const name = `${prefix}${n}`;
    if (!taken.has(name)) return name;
  }
}

/**
 * Start a circuit. Parts are added row by row, the first row being the one
 * nearest the board:
 *
 *     circuitBuilder()
 *       .add('led', { label: 'LED', wires: { sig: 'D13' } })
 *       .add('button', { wires: { sig: 'D2' } })
 *       .build();
 *
 * Every supply terminal that is not wired by hand goes to 5V or GND, as it
 * does for a part taken from the palette. A part type, a terminal or a hole
 * that does not exist is a mistake in the code that describes the circuit,
 * so it throws instead of quietly leaving a part unwired.
 */
export function circuitBuilder(): CircuitBuilder {
  const rows: Placed[][] = [[]];
  const wires: Wire[] = [];
  const ids = new Set<string>();
  const labels = new Set<string>();

  const builder: CircuitBuilder = {
    add(type, spec = {}) {
      const def = partModule(type)?.def;
      if (!def) throw new Error(`circuitBuilder: there is no part type '${type}'`);

      const id = spec.id ?? firstFree(`${def.type}-`, ids);
      const label = spec.label ?? firstFree(`${def.labelPrefix} `, labels);
      if (ids.has(id)) throw new Error(`circuitBuilder: two parts are called '${id}'`);
      if (labels.has(label)) throw new Error(`circuitBuilder: two parts are labelled '${label}'`);
      ids.add(id);
      labels.add(label);

      const props: PartProps = { ...defaultProps(def), ...(spec.props ?? {}) };
      const terminals = def.terminals(props);
      const wanted = spec.wires ?? {};
      for (const terminal of Object.keys(wanted)) {
        if (!terminals.some((t) => t.id === terminal)) {
          throw new Error(`circuitBuilder: '${id}' (${def.type}) has no terminal '${terminal}'`);
        }
      }
      for (const terminal of terminals) {
        const supply = terminal.need === 'power' ? '5V' : terminal.need === 'ground' ? 'GND' : null;
        const hole = wanted[terminal.id] ?? (supply ? defaultHoleForNet(supply) : undefined);
        if (hole === undefined) continue;
        if (!headerPin(hole)?.net) throw new Error(`circuitBuilder: '${id}' is wired to '${hole}', which is not a hole a wire can go into`);
        wires.push({ id: `wire-${wires.length + 1}`, part: id, terminal: terminal.id, pin: hole });
      }

      // The place is given in build(), once the whole row is known.
      rows[rows.length - 1].push({ part: { id, type: def.type, label, x: 0, y: 0, props }, def });
      return builder;
    },

    row() {
      if (rows[rows.length - 1].length > 0) rows.push([]);
      return builder;
    },

    build() {
      const parts: Part[] = [];
      /** Canvas y where the pins of the row being placed end. */
      let pinsEnd = -BOARD_CLEARANCE;
      for (const row of rows) {
        if (row.length === 0) continue;
        const prints = row.map(({ part, def }) => footprintOf(def, part.label));
        const rowWidth = prints.reduce((sum, f) => sum + f.width, 0) + (row.length - 1) * PART_GAP;
        // Centred over the board; the bodies stand on one line so that the wires of a row leave at the same height.
        let left = Math.round((UNO_SIZE.w - rowWidth) / 2);
        let rowTop = pinsEnd;
        row.forEach(({ part, def }, i) => {
          const print = prints[i];
          const x = left + (print.width - def.size.w) / 2;
          const y = pinsEnd - print.below;
          parts.push({ ...part, x: Math.round(x), y, props: { ...part.props } });
          left += print.width + PART_GAP;
          rowTop = Math.min(rowTop, y - print.above);
        });
        pinsEnd = rowTop - ROW_GAP;
      }
      return { board: 'uno', parts, wires: wires.map((w) => ({ ...w })) };
    },
  };
  return builder;
}

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

/** A bare Arduino UNO. */
export function blankPreset(): Circuit {
  return { board: 'uno', parts: [], wires: [] };
}

/**
 * Part ids of the ZERO1 preset. They are the ids the engine's own ZERO1
 * board gives its peripherals (`PERIPHERAL_IDS`), except that the
 * potentiometer and the light sensor are two parts here.
 */
export const ZERO1_PARTS = {
  LED_RED: 'led-red',
  LED_GREEN: 'led-green',
  RGB: 'rgb',
  BUZZER: 'buzzer',
  SEVEN_SEG: 'sevenseg',
  MOTOR: 'motor',
  SERVO: 'servo',
  POT: 'pot',
  LDR: 'ldr',
  BTN_A: 'button-a',
  BTN_B: 'button-b',
  DHT: 'dht22',
  ULTRASONIC: 'ultrasonic',
  LCD: 'lcd',
} as const;

/** What can be chosen about the ZERO1 preset. */
export interface Zero1PresetOptions {
  /**
   * Which part feeds pin A3. The real board has a potentiometer and a light
   * sensor on that pin and a small POT / LDR slide switch that chooses
   * between them; here the choice is which of the two is on the canvas.
   * Default 'pot'.
   */
  a3?: 'pot' | 'ldr';
}

/** The header hole printed with the name of an engine pin: 6 → 'D6', 17 → 'A3'. */
function holeOfPin(pin: number): string {
  return defaultHoleForNet(pinToNet(pin));
}

/**
 * The ZERO1 Smart Board as parts and wires: every part of the real board on
 * the pin it is soldered to (the `Z1` pin map; zero1smartboard/docs/PINOUT.md),
 * set up the way the board is built - buttons with pull-down resistors, an
 * active buzzer, one NeoPixel, a DHT22, the LCD at 0x27 and a common-cathode
 * 7-segment digit behind a 74HC595.
 *
 * Three rows: the parts on pins 12 to 6 nearest the board, in the order of
 * the header; above them the plug-in modules on pins 5 to 2 and the knob on
 * A3; at the top the parts on the analog side. Each row has a GND hole of
 * its own, which keeps the black wires from bundling into one.
 */
export function zero1Preset(options: Zero1PresetOptions = {}): Circuit {
  const P = ZERO1_PARTS;
  const a3 = holeOfPin(Z1.POT_LDR);
  const builder = circuitBuilder()
    .add('seven-seg', {
      id: P.SEVEN_SEG,
      label: '7-segment',
      props: { common: 'cathode', order: 'Q0=a' },
      wires: { data: holeOfPin(Z1.SEG_DATA), latch: holeOfPin(Z1.SEG_LATCH), clock: holeOfPin(Z1.SEG_CLK) },
    })
    .add('neopixel', { id: P.RGB, label: 'RGB LED', props: { shape: 'single' }, wires: { din: holeOfPin(Z1.RGB) } })
    .add('buzzer', { id: P.BUZZER, label: 'Buzzer', props: { kind: 'active' }, wires: { sig: holeOfPin(Z1.BUZZER) } })
    .add('button', {
      id: P.BTN_A,
      label: 'Button 1',
      props: { wiring: 'pulldown', color: 'red' },
      wires: { sig: holeOfPin(Z1.BTN_A) },
    })
    .add('button', {
      id: P.BTN_B,
      label: 'Button 2',
      props: { wiring: 'pulldown', color: 'blue' },
      wires: { sig: holeOfPin(Z1.BTN_B) },
    })
    .row()
    .add('dht', { id: P.DHT, label: 'DHT22', props: { model: 'DHT22' }, wires: { data: holeOfPin(Z1.DHT22), gnd: 'GND.2' } })
    .add('servo', { id: P.SERVO, label: 'Servo', wires: { sig: holeOfPin(Z1.SERVO), gnd: 'GND.2' } })
    .add('ultrasonic', {
      id: P.ULTRASONIC,
      label: 'Ultrasonic',
      wires: { trig: holeOfPin(Z1.US_TRIG), echo: holeOfPin(Z1.US_ECHO), gnd: 'GND.2' },
    });

  if (options.a3 === 'ldr') {
    builder.add('ldr', {
      id: P.LDR,
      label: 'Light sensor',
      props: { direction: 'brighter-higher' },
      wires: { sig: a3, gnd: 'GND.2' },
    });
  } else {
    builder.add('potentiometer', { id: P.POT, label: 'Potentiometer', wires: { sig: a3, gnd: 'GND.2' } });
  }

  return builder
    .row()
    .add('dc-motor', { id: P.MOTOR, label: 'Motor', wires: { sig: holeOfPin(Z1.MOTOR_IN1), gnd: 'GND.3' } })
    .add('led', { id: P.LED_RED, label: 'Red LED', props: { color: 'red' }, wires: { sig: holeOfPin(Z1.LED_RED), gnd: 'GND.3' } })
    .add('led', {
      id: P.LED_GREEN,
      label: 'Green LED',
      props: { color: 'green' },
      wires: { sig: holeOfPin(Z1.LED_GREEN), gnd: 'GND.3' },
    })
    .add('lcd-i2c', {
      id: P.LCD,
      label: 'LCD',
      props: { address: '0x27' },
      wires: { sda: holeOfPin(Z1.LCD_SDA), scl: holeOfPin(Z1.LCD_SCL), gnd: 'GND.3' },
    })
    .build();
}
