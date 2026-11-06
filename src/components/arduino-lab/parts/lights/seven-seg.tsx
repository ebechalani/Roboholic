import type { SevenSegPartState } from '@/lib/arduino-lab/circuit/parts/lights';
import { Pcb, Silk, uid } from '../kit';
import type { PartView } from '../types';

/** The digit's dark housing, and its segments lit and unlit. */
const HOUSING = { x: 22, y: 9, w: 52, h: 62 };
const HOUSING_FILL = '#2A0A0A';
const HOUSING_EDGE = '#1A0505';
const SEGMENT_ON = '#FF3B30';
const SEGMENT_OFF = '#3D1414';

/** Thickness of a segment bar. */
const BAR = 5;

/** A horizontal segment bar with pointed ends, centred on (cx, cy). */
function hSeg(cx: number, cy: number, len: number): string {
  const h = len / 2;
  const k = BAR / 2;
  return `${cx - h},${cy} ${cx - h + k},${cy - k} ${cx + h - k},${cy - k} ${cx + h},${cy} ${cx + h - k},${cy + k} ${cx - h + k},${cy + k}`;
}

/** A vertical segment bar with pointed ends, centred on (cx, cy). */
function vSeg(cx: number, cy: number, len: number): string {
  const h = len / 2;
  const k = BAR / 2;
  return `${cx},${cy - h} ${cx + k},${cy - h + k} ${cx + k},${cy + h - k} ${cx},${cy + h} ${cx - k},${cy + h - k} ${cx - k},${cy - h + k}`;
}

/** Middle of the digit; it sits a little left of the housing's centre to leave room for the dot. */
const DIGIT_X = 43;
/**
 * The seven bars in state order a, b, c, d, e, f, g:
 * top, upper right, lower right, bottom, lower left, upper left, middle.
 */
const BARS: readonly string[] = [
  hSeg(DIGIT_X, 16, 26),
  vSeg(DIGIT_X + 13, 28.5, 24),
  vSeg(DIGIT_X + 13, 53.5, 24),
  hSeg(DIGIT_X, 66, 26),
  vSeg(DIGIT_X - 13, 53.5, 24),
  vSeg(DIGIT_X - 13, 28.5, 24),
  hSeg(DIGIT_X, 41, 26),
];
/** The decimal point, entry 7 of the state. */
const DOT = { x: 67, y: 66, r: 3 };

/**
 * A one-digit 7-segment display on its 74HC595 board. Lit segments
 * (`state.segments`, in the order a..g then the dot) are bright red with a
 * soft glow; the others stay a dark red, as on the real part.
 */
export const SevenSegView: PartView<SevenSegPartState> = ({ part, def, state }) => {
  const { w, h } = def.size;
  const lit = (i: number): boolean => state.segments[i] === true;
  const blur = uid(part, 'seg-blur');
  return (
    <g>
      <Pcb w={w} h={h} />
      <defs>
        <filter
          id={blur}
          filterUnits="userSpaceOnUse"
          x={HOUSING.x - 4}
          y={HOUSING.y - 4}
          width={HOUSING.w + 8}
          height={HOUSING.h + 8}
        >
          <feGaussianBlur stdDeviation={1.8} />
        </filter>
      </defs>
      <rect
        x={HOUSING.x}
        y={HOUSING.y}
        width={HOUSING.w}
        height={HOUSING.h}
        rx={3}
        fill={HOUSING_FILL}
        stroke={HOUSING_EDGE}
        strokeWidth={1}
      />
      {/* The glow of the lit segments, under the segments themselves. */}
      <g filter={`url(#${blur})`} fill={SEGMENT_ON} opacity={0.85}>
        {BARS.map((points, i) => (lit(i) ? <polygon key={i} points={points} /> : null))}
        {lit(7) && <circle cx={DOT.x} cy={DOT.y} r={DOT.r} />}
      </g>
      {BARS.map((points, i) => (
        <polygon key={i} points={points} fill={lit(i) ? SEGMENT_ON : SEGMENT_OFF} />
      ))}
      <circle cx={DOT.x} cy={DOT.y} r={DOT.r} fill={lit(7) ? SEGMENT_ON : SEGMENT_OFF} />
      <Silk x={w / 2} y={h - 20}>
        74HC595
      </Silk>
    </g>
  );
};
