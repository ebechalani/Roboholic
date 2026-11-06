/**
 * Smoke tests for the drawings of the "modules" part family
 * (docs/ARDUINO_LAB.md §6): every view is rendered to static markup inside an
 * <svg>, once idle and once in a moved / running / lit state, and the tests
 * assert that the markup changes the way a student would see it. They also
 * check the rules every body has to keep: the board first, everything inside
 * the body, nothing in the strip the canvas prints the terminal labels on.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PART_VIEWS } from '@/components/arduino-lab/parts';
import { PCB } from '@/components/arduino-lab/parts/kit';
import { MODULE_VIEWS } from '@/components/arduino-lab/parts/modules';
import { defaultProps, defaultValues, partModule } from '@/lib/arduino-lab/circuit/catalog';
import { TERMINAL_LABEL_BAND } from '@/lib/arduino-lab/circuit/layout';
import { MODULE_PARTS } from '@/lib/arduino-lab/circuit/parts/modules';
import type { Part, PartProps, PartValues } from '@/lib/arduino-lab/circuit/types';
import { LcdPeripheral } from '@/lib/arduino-lab/engine/peripherals/lcd';
import type { LcdState } from '@/lib/arduino-lab/engine/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface RenderOptions {
  /** State to draw; the module's idle state when left out. */
  state?: unknown;
  props?: PartProps;
  values?: PartValues;
  running?: boolean;
  id?: string;
}

/** Render the drawing of a part type inside an <svg>, as the canvas would. */
function render(type: string, options: RenderOptions = {}): string {
  const mod = partModule(type);
  const View = MODULE_VIEWS[type];
  if (!mod || !View) throw new Error(`no module or view for '${type}'`);
  const props = { ...defaultProps(mod.def), ...(options.props ?? {}) };
  const values = { ...defaultValues(mod.def), ...(options.values ?? {}) };
  const part: Part = { id: options.id ?? 'p1', type, label: 'Part 1', x: 0, y: 0, props };
  const running = options.running ?? options.state !== undefined;
  return renderToStaticMarkup(
    <svg>
      <View
        part={part}
        def={mod.def}
        props={props}
        state={options.state ?? mod.idle(props, values)}
        values={values}
        running={running}
        working
        onControl={() => {}}
      />
    </svg>,
  );
}

/** The attributes of every element with the given tag name, in document order. */
function elements(html: string, tag: string): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (const match of html.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, 'g'))) {
    const attrs: Record<string, string> = {};
    for (const attr of match[1].matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[attr[1]] = attr[2];
    out.push(attrs);
  }
  return out;
}

/** The text of every <text> element, in document order. */
const texts = (html: string): string[] => [...html.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);

/** How many times `needle` occurs in `html`. */
const count = (html: string, needle: string): number => html.split(needle).length - 1;

/** A real LCD state after a few library calls. */
function lcdState(drive: (lcd: LcdPeripheral) => void): LcdState {
  const lcd = new LcdPeripheral(0x27, 16, 2);
  drive(lcd);
  return lcd.state;
}

const print = (lcd: LcdPeripheral, text: string): void => {
  for (const ch of text) lcd.writeChar(ch.charCodeAt(0));
};

/** The dots of the characters on the glass: one translated <path> per cell that shows something. */
const glyphs = (html: string): Record<string, string>[] =>
  elements(html, 'path').filter((p) => p.transform?.startsWith('translate('));

const GLASS_OFF = '#7c8a6c';
const GLASS_ON = '#a4d65e';

// ---------------------------------------------------------------------------
// Rules every drawing keeps
// ---------------------------------------------------------------------------

/** One example of each part doing something, to check the rules on more than the idle drawing. */
const BUSY: Record<string, RenderOptions> = {
  servo: { state: { attached: true, angle: 90, target: 90 } },
  'dc-motor': { state: { running: true, speed: 1, angle: 0 } },
  ultrasonic: { state: { distanceCm: 400, lastPingAt: 12 } },
  dht: { state: { temperature: -10, humidity: 100 }, props: { model: 'DHT22' } },
  'lcd-i2c': {
    state: lcdState((lcd) => {
      lcd.backlight(true);
      print(lcd, 'WWWWWWWWWWWWWWWW');
      lcd.setCursor(15, 1);
      lcd.cursor(true);
      lcd.blink(true);
    }),
  },
};

describe('module drawings: shared rules', () => {
  it('has a drawing for each of the five part types, registered with the lab', () => {
    expect(Object.keys(MODULE_VIEWS)).toEqual(MODULE_PARTS.map((m) => m.def.type));
    for (const type of Object.keys(MODULE_VIEWS)) expect(PART_VIEWS[type]).toBe(MODULE_VIEWS[type]);
  });

  it('starts every body with the module board, at the size of the part', () => {
    for (const mod of MODULE_PARTS) {
      const html = render(mod.def.type);
      const first = elements(html, 'rect')[0];
      expect(first).toMatchObject({
        x: '0',
        y: '0',
        width: String(mod.def.size.w),
        height: String(mod.def.size.h),
        rx: '6',
        fill: PCB,
      });
    }
  });

  it('never writes a broken number into the markup', () => {
    for (const mod of MODULE_PARTS) {
      for (const html of [render(mod.def.type), render(mod.def.type, BUSY[mod.def.type])]) {
        expect(html).not.toContain('NaN');
        expect(html).not.toContain('undefined');
        expect(html).not.toContain('Infinity');
      }
    }
  });

  it('keeps everything inside the body and out of the terminal label strip', () => {
    for (const mod of MODULE_PARTS) {
      const { w, h } = mod.def.size;
      const floor = h - TERMINAL_LABEL_BAND;
      for (const html of [render(mod.def.type), render(mod.def.type, BUSY[mod.def.type])]) {
        // Everything after the board itself.
        for (const rect of elements(html, 'rect').slice(1)) {
          const [x, y, width, height] = [rect.x, rect.y, rect.width, rect.height].map(Number);
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x + width).toBeLessThanOrEqual(w);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y + height).toBeLessThanOrEqual(floor);
        }
        for (const circle of elements(html, 'circle')) {
          const [cx, cy, r] = [circle.cx, circle.cy, circle.r].map(Number);
          expect(cx - r).toBeGreaterThanOrEqual(0);
          expect(cx + r).toBeLessThanOrEqual(w);
          expect(cy - r).toBeGreaterThanOrEqual(0);
          expect(cy + r).toBeLessThanOrEqual(floor);
        }
        for (const text of elements(html, 'text')) {
          expect(Number(text['font-size'])).toBeGreaterThanOrEqual(7);
          expect(Number(text.y)).toBeLessThanOrEqual(floor);
          expect(Number(text.y) - Number(text['font-size'])).toBeGreaterThanOrEqual(0);
          expect(Number(text.x)).toBeGreaterThanOrEqual(0);
          expect(Number(text.x)).toBeLessThanOrEqual(w);
        }
      }
    }
  });

  it('gives <defs> ids the id of the part, so two parts never share one', () => {
    for (const mod of MODULE_PARTS) {
      const html = render(mod.def.type, { id: 'part-a' });
      const ids = [...html.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]);
      for (const id of ids) {
        expect(id.startsWith('part-a-')).toBe(true);
        expect(html).toContain(`url(#${id})`);
      }
      expect(new Set(ids).size).toBe(ids.length);
    }
    // The motor's metal can is one of them.
    expect(render('dc-motor', { id: 'm1' })).toContain('id="m1-can"');
    expect(render('dc-motor', { id: 'm2' })).toContain('url(#m2-can)');
  });

  it('draws the same thing whether or not the simulation runs: these parts have nothing to press', () => {
    for (const mod of MODULE_PARTS) {
      const type = mod.def.type;
      expect(render(type, { running: true })).toBe(render(type, { running: false }));
      expect(render(type, { running: true })).not.toContain('cursor:pointer');
    }
  });
});

// ---------------------------------------------------------------------------
// Servo
// ---------------------------------------------------------------------------

describe('servo drawing', () => {
  it('points the horn straight up at rest and prints the angle', () => {
    const html = render('servo');
    expect(html).toContain('transform="rotate(0 42 36)"');
    expect(texts(html)).toEqual(['90°', 'SG90']);
  });

  it('turns the horn to the angle of the state', () => {
    const at = (angle: number): string => render('servo', { state: { attached: true, angle, target: angle } });
    expect(at(0)).toContain('transform="rotate(-90 42 36)"');
    expect(at(180)).toContain('transform="rotate(90 42 36)"');
    expect(at(135.257)).toContain('transform="rotate(45.26 42 36)"');
    expect(texts(at(0))[0]).toBe('0°');
    expect(texts(at(135.257))[0]).toBe('135°');
    expect(at(0)).not.toBe(render('servo'));
  });

  it('follows the horn on its way, not the angle the sketch asked for', () => {
    const html = render('servo', { state: { attached: true, angle: 100, target: 180 } });
    expect(html).toContain('transform="rotate(10 42 36)"');
    expect(texts(html)[0]).toBe('100°');
  });
});

// ---------------------------------------------------------------------------
// DC motor
// ---------------------------------------------------------------------------

describe('dc-motor drawing', () => {
  it('is switched off at rest', () => {
    const html = render('dc-motor');
    expect(html).toContain('transform="rotate(0 36 34)"');
    expect(texts(html)).toEqual(['OFF']);
    // Three blades on the shaft.
    expect(elements(html, 'ellipse')).toHaveLength(3);
  });

  it('turns the propeller to the angle of the state and prints the speed', () => {
    const half = render('dc-motor', { state: { running: true, speed: 0.5, angle: 123.456 } });
    expect(half).toContain('transform="rotate(123.46 36 34)"');
    expect(texts(half)).toEqual(['50%']);

    const full = render('dc-motor', { state: { running: true, speed: 1, angle: 300 } });
    expect(full).toContain('transform="rotate(300 36 34)"');
    expect(texts(full)).toEqual(['100%']);
    expect(full).not.toBe(half);
  });

  it('keeps the propeller where it stopped', () => {
    const html = render('dc-motor', { state: { running: false, speed: 0, angle: 200 } });
    expect(html).toContain('transform="rotate(200 36 34)"');
    expect(texts(html)).toEqual(['OFF']);
  });
});

// ---------------------------------------------------------------------------
// Ultrasonic sensor
// ---------------------------------------------------------------------------

describe('ultrasonic drawing', () => {
  const PING = '#93C5FD';

  it('prints the distance of the control when nothing runs', () => {
    expect(texts(render('ultrasonic'))).toEqual(['T', '50 cm', 'R']);
    expect(texts(render('ultrasonic', { values: { distance: 215 } }))).toEqual(['T', '215 cm', 'R']);
    expect(render('ultrasonic')).not.toContain(PING);
  });

  it('prints the distance of the state while running', () => {
    const html = render('ultrasonic', { state: { distanceCm: 123.4, lastPingAt: null } });
    expect(texts(html)).toEqual(['T', '123 cm', 'R']);
    expect(html).not.toContain(PING);
  });

  it('rings both eyes once the sketch has sent a ping', () => {
    const quiet = render('ultrasonic', { state: { distanceCm: 50, lastPingAt: null } });
    const pinged = render('ultrasonic', { state: { distanceCm: 50, lastPingAt: 0 } });
    expect(count(pinged, `stroke="${PING}"`)).toBe(2);
    expect(elements(pinged, 'circle').length).toBe(elements(quiet, 'circle').length + 2);
  });
});

// ---------------------------------------------------------------------------
// DHT temperature and humidity sensor
// ---------------------------------------------------------------------------

describe('dht drawing', () => {
  it('prints the readings of the controls and the model when nothing runs', () => {
    expect(texts(render('dht'))).toEqual(['24.0 °C', '55 %', 'DHT11']);
    expect(texts(render('dht', { values: { temperature: -3.5, humidity: 12 } }))).toEqual(['-3.5 °C', '12 %', 'DHT11']);
  });

  it('prints the readings of the state while running', () => {
    const html = render('dht', { state: { temperature: 30.5, humidity: 80 } });
    expect(texts(html)).toEqual(['30.5 °C', '80 %', 'DHT11']);
    expect(html).not.toBe(render('dht'));
  });

  it('changes its label and its housing with the model', () => {
    const dht11 = render('dht', { props: { model: 'DHT11' } });
    const dht22 = render('dht', { props: { model: 'DHT22' } });
    expect(texts(dht22)[2]).toBe('DHT22');
    // A DHT11 is blue, a DHT22 white.
    expect(elements(dht11, 'rect')[1].fill).toBe('#3B9BFF');
    expect(elements(dht22, 'rect')[1].fill).toBe('#F3F4F6');
  });
});

// ---------------------------------------------------------------------------
// LCD 16x2 with an I2C backpack
// ---------------------------------------------------------------------------

describe('lcd-i2c drawing', () => {
  it('is dark and empty at rest, with its 32 character cells', () => {
    const html = render('lcd-i2c');
    const rects = elements(html, 'rect');
    // The board, the bezel, the glass and 2 x 16 cells.
    expect(rects).toHaveLength(3 + 32);
    expect(rects[2].fill).toBe(GLASS_OFF);
    expect(glyphs(html)).toEqual([]);
    expect(texts(html)).toEqual(['LCD 16x2', 'I2C 0x27']);
  });

  it('prints the address a sketch has to use', () => {
    expect(texts(render('lcd-i2c', { props: { address: '0x3F' } }))).toEqual(['LCD 16x2', 'I2C 0x3F']);
  });

  it('lights the glass when the sketch turns the backlight on', () => {
    const lit = render('lcd-i2c', { state: lcdState((lcd) => lcd.backlight(true)) });
    expect(elements(lit, 'rect')[2].fill).toBe(GLASS_ON);
    const dark = render('lcd-i2c', { state: lcdState((lcd) => lcd.backlight(false)) });
    expect(elements(dark, 'rect')[2].fill).toBe(GLASS_OFF);
  });

  it('draws each character dot by dot in its own cell', () => {
    const html = render('lcd-i2c', {
      state: lcdState((lcd) => {
        print(lcd, 'Hi');
        lcd.setCursor(15, 1);
        print(lcd, '8');
      }),
    });
    const cells = glyphs(html);
    // Blank cells draw nothing.
    expect(cells.map((p) => p.transform)).toEqual(['translate(19 24)', 'translate(31 24)', 'translate(199 44)']);
    // 'H' is two uprights of 7 dots and a bar of 3 between them; '8' has 17 dots as well.
    expect(count(cells[0].d, 'M')).toBe(17);
    expect(cells[0].d.startsWith('M0 0h1.7v1.7h-1.7zM8 0h1.7v1.7h-1.7z')).toBe(true);
    // 'i': a dot, a gap, then the stem and its foot.
    expect(count(cells[1].d, 'M')).toBe(1 + 2 + 3 + 3);
    expect(cells[0].d).not.toBe(cells[1].d);
    // Every dot stays inside its 10 x 16 cell.
    for (const cell of cells) {
      for (const dot of cell.d.matchAll(/M([\d.]+) ([\d.]+)/g)) {
        expect(Number(dot[1]) + 1.7).toBeLessThanOrEqual(10);
        expect(Number(dot[2]) + 1.7).toBeLessThanOrEqual(16);
      }
    }
  });

  it('changes when the text changes', () => {
    const hello = render('lcd-i2c', { state: lcdState((lcd) => print(lcd, 'Hello')) });
    const world = render('lcd-i2c', { state: lcdState((lcd) => print(lcd, 'World')) });
    expect(glyphs(hello)).toHaveLength(5);
    expect(hello).not.toBe(world);
    expect(hello).not.toBe(render('lcd-i2c'));
  });

  it('draws the characters a sketch made with createChar', () => {
    const heart = [0b00000, 0b01010, 0b11111, 0b11111, 0b01110, 0b00100, 0b00000, 0b00000];
    const html = render('lcd-i2c', {
      state: lcdState((lcd) => {
        lcd.createChar(3, heart);
        lcd.writeChar(3);
        // Codes 8..15 show the same eight characters again.
        lcd.writeChar(11);
      }),
    });
    const cells = glyphs(html);
    expect(cells).toHaveLength(2);
    expect(count(cells[0].d, 'M')).toBe(2 + 5 + 5 + 3 + 1);
    expect(cells[0].d.startsWith('M2 2h1.7v1.7h-1.7zM6 2h1.7v1.7h-1.7z')).toBe(true);
    expect(cells[1].d).toBe(cells[0].d);

    // An empty slot is an empty cell.
    const empty = render('lcd-i2c', { state: lcdState((lcd) => lcd.writeChar(5)) });
    expect(glyphs(empty)).toEqual([]);
  });

  it('shows a question mark for a code the font has no picture of, and the degree sign for 223', () => {
    const unknown = glyphs(render('lcd-i2c', { state: lcdState((lcd) => lcd.writeChar(0x90)) }));
    const question = glyphs(render('lcd-i2c', { state: lcdState((lcd) => lcd.writeChar(63)) }));
    expect(unknown[0].d).toBe(question[0].d);

    const degree = glyphs(render('lcd-i2c', { state: lcdState((lcd) => lcd.writeChar(223)) }));
    expect(count(degree[0].d, 'M')).toBe(8);
  });

  it('draws the cursor as an underline in the cell after the text', () => {
    const html = render('lcd-i2c', {
      state: lcdState((lcd) => {
        print(lcd, 'Hi');
        lcd.cursor(true);
      }),
    });
    const rects = elements(html, 'rect');
    expect(rects).toHaveLength(3 + 32 + 1);
    // Third cell of the first row, on its lowest row of dots.
    expect(rects[rects.length - 1]).toMatchObject({ x: '43', y: '38', height: '1.7' });
  });

  it('draws the blinking cursor as a shaded block over its cell', () => {
    const html = render('lcd-i2c', {
      state: lcdState((lcd) => {
        lcd.setCursor(4, 1);
        lcd.blink(true);
      }),
    });
    const rects = elements(html, 'rect');
    expect(rects).toHaveLength(3 + 32 + 1);
    expect(rects[rects.length - 1]).toMatchObject({ x: '67', y: '44', opacity: '0.45' });
  });

  it('hides the cursor when it is outside the 16 visible columns', () => {
    const html = render('lcd-i2c', {
      state: lcdState((lcd) => {
        lcd.setCursor(20, 0);
        lcd.cursor(true);
        lcd.blink(true);
      }),
    });
    expect(elements(html, 'rect')).toHaveLength(3 + 32);

    // Scrolling the display brings it into view: memory column 20 is now the 15th visible one.
    const scrolled = render('lcd-i2c', {
      state: lcdState((lcd) => {
        lcd.setCursor(20, 0);
        lcd.cursor(true);
        for (let i = 0; i < 6; i++) lcd.scrollDisplayLeft();
      }),
    });
    const rects = elements(scrolled, 'rect');
    expect(rects).toHaveLength(3 + 32 + 1);
    expect(rects[rects.length - 1].x).toBe(String(19 + 14 * 12));
  });

  it('shows nothing while the display is switched off, but keeps the backlight', () => {
    const html = render('lcd-i2c', {
      state: lcdState((lcd) => {
        lcd.backlight(true);
        print(lcd, 'Hello');
        lcd.cursor(true);
        lcd.display(false);
      }),
    });
    expect(glyphs(html)).toEqual([]);
    expect(elements(html, 'rect')).toHaveLength(3 + 32);
    expect(elements(html, 'rect')[2].fill).toBe(GLASS_ON);
  });

  it('fills both rows without leaving the glass', () => {
    const html = render('lcd-i2c', BUSY['lcd-i2c']);
    const cells = glyphs(html);
    expect(cells).toHaveLength(16);
    const glass = elements(html, 'rect')[2];
    const [gx, gy, gw, gh] = [glass.x, glass.y, glass.width, glass.height].map(Number);
    // The 32 cells, wherever a character can appear.
    for (const cell of elements(html, 'rect').slice(3, 3 + 32)) {
      const [x, y, width, height] = [cell.x, cell.y, cell.width, cell.height].map(Number);
      expect(x).toBeGreaterThan(gx);
      expect(x + width).toBeLessThan(gx + gw);
      expect(y).toBeGreaterThan(gy);
      expect(y + height).toBeLessThan(gy + gh);
    }
  });
});
