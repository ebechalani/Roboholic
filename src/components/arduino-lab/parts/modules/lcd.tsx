import { lcdAddress, lcdAddressName } from '@/lib/arduino-lab/circuit/parts/modules';
import type { LcdState } from '@/lib/arduino-lab/engine/types';
import { PLASTIC, Pcb, Silk } from '../kit';
import type { PartView } from '../types';
import { GLYPH_COLS, GLYPH_ROWS, romGlyph } from './lcd-font';
import { num } from './svg';

/** The glass with the backlight on and off, and the dark dots of the characters (the ZERO1 board's colours). */
const GLASS_ON = '#a4d65e';
const GLASS_OFF = '#7c8a6c';
const INK = '#1b3d1a';

/** The display this part draws: 16 characters on each of 2 rows. */
const COLS = 16;
const ROWS = 2;
/** Columns of display memory per row on the HD44780 (only 16 are visible). */
const MEMORY_COLS = 40;

/** The black frame around the glass, and the glass itself, on a 228 x 98 body. */
const BEZEL = { x: 10, y: 12, w: 208, h: 60 };
const GLASS = { x: 15, y: 16, w: 198, h: 52 };

/** One dot of a character, and the distance from one dot to the next. */
const DOT = 1.7;
const DOT_PITCH = 2;
/** A character cell is 5 x 8 dots. */
const CELL_W = GLYPH_COLS * DOT_PITCH;
const CELL_H = GLYPH_ROWS * DOT_PITCH;
/** Top-left corner of the first cell, and the distance from one cell to the next. */
const CELLS_X = 19;
const CELLS_Y = 24;
const COL_PITCH = 12;
const ROW_PITCH = 20;

/** How strongly an empty cell shows on the glass, and how dark the blinking block is. */
const CELL_SHADE = 0.07;
const BLOCK_SHADE = 0.45;

/** Top-left corner of the cell at (row, col). */
const cellX = (col: number): number => CELLS_X + col * COL_PITCH;
const cellY = (row: number): number => CELLS_Y + row * ROW_PITCH;

/**
 * The lit dots of one glyph as an SVG path, relative to the cell's top-left
 * corner. A glyph is rows of 5-bit masks whose highest bit is the left dot.
 */
function dotsPath(glyph: readonly number[]): string {
  let d = '';
  for (let row = 0; row < GLYPH_ROWS; row++) {
    const bits = glyph[row] ?? 0;
    for (let col = 0; col < GLYPH_COLS; col++) {
      if ((bits >> (GLYPH_COLS - 1 - col)) & 1) {
        d += `M${num(col * DOT_PITCH)} ${num(row * DOT_PITCH)}h${DOT}v${DOT}h-${DOT}z`;
      }
    }
  }
  return d;
}

/** Paths of the built-in characters by code: they never change, so each is built once. */
const ROM_PATHS = new Map<number, string>();

/**
 * The dots a cell shows for a character code. The HD44780 shows the sketch's
 * own 8 characters (`createChar`) for codes 0..7 and again for 8..15;
 * everything else comes from the character ROM.
 */
function cellPath(code: number, customChars: readonly (readonly number[])[]): string {
  if (code >= 0 && code < 16) return dotsPath(customChars[code & 7] ?? []);
  let path = ROM_PATHS.get(code);
  if (path === undefined) {
    path = dotsPath(romGlyph(code));
    ROM_PATHS.set(code, path);
  }
  return path;
}

/** The cell positions of the glass, for the faint squares an LCD shows behind its characters. */
const CELLS: readonly { row: number; col: number }[] = Array.from({ length: ROWS * COLS }, (_, i) => ({
  row: Math.floor(i / COLS),
  col: i % COLS,
}));

/**
 * A 16x2 character LCD with its I2C backpack: the glass lights up green when
 * the sketch calls `lcd.backlight()`, and every character is drawn dot by
 * dot from `state.chars`, the sketch's own characters included. The cursor
 * is an underline (`lcd.cursor()`) or a shaded block (`lcd.blink()`; a
 * drawing has no clock, so the block does not flash). The address printed
 * on the board is the one the sketch has to use.
 */
export const LcdView: PartView<LcdState> = ({ def, props, state }) => {
  const { w, h } = def.size;
  const backlit = state.backlight && state.backlightSwitch;
  const rows = Math.min(ROWS, state.chars.length);

  // The cursor lives in display memory; it is only drawn when its column is inside the visible window.
  const cursorCol = (((state.cursorCol - state.scroll) % MEMORY_COLS) + MEMORY_COLS) % MEMORY_COLS;
  const cursorOnScreen = state.displayOn && cursorCol < COLS && state.cursorRow >= 0 && state.cursorRow < ROWS;

  return (
    <g>
      <Pcb w={w} h={h} />
      <rect x={BEZEL.x} y={BEZEL.y} width={BEZEL.w} height={BEZEL.h} rx={3} fill={PLASTIC} />
      <rect x={GLASS.x} y={GLASS.y} width={GLASS.w} height={GLASS.h} rx={2} fill={backlit ? GLASS_ON : GLASS_OFF} />
      <g fill={INK} opacity={CELL_SHADE}>
        {CELLS.map(({ row, col }) => (
          <rect key={`${row}-${col}`} x={cellX(col)} y={cellY(row)} width={CELL_W} height={CELL_H} />
        ))}
      </g>
      {state.displayOn && (
        <g fill={INK}>
          {state.chars.slice(0, rows).map((line, row) =>
            line.slice(0, COLS).map((code, col) => {
              const d = cellPath(code, state.customChars);
              return d === '' ? null : (
                <path key={`${row}-${col}`} d={d} transform={`translate(${cellX(col)} ${cellY(row)})`} />
              );
            }),
          )}
        </g>
      )}
      {cursorOnScreen && state.cursorVisible && (
        <rect
          x={cellX(cursorCol)}
          y={cellY(state.cursorRow) + CELL_H - DOT_PITCH}
          width={CELL_W - (DOT_PITCH - DOT)}
          height={DOT}
          fill={INK}
        />
      )}
      {cursorOnScreen && state.blink && (
        <rect
          x={cellX(cursorCol)}
          y={cellY(state.cursorRow)}
          width={CELL_W - (DOT_PITCH - DOT)}
          height={CELL_H - (DOT_PITCH - DOT)}
          fill={INK}
          opacity={BLOCK_SHADE}
        />
      )}
      <Silk x={BEZEL.x} y={80} anchor="start">
        LCD 16x2
      </Silk>
      <Silk x={BEZEL.x + BEZEL.w} y={80} anchor="end">
        {`I2C ${lcdAddressName(lcdAddress(props))}`}
      </Silk>
    </g>
  );
};
