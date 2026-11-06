import type { BuzzerState } from '@/lib/arduino-lab/circuit/parts/lights';
import { PLASTIC, Pcb, SILK, Silk } from '../kit';
import type { PartView } from '../types';
import { num } from './geometry';

/** Centre height of the buzzer's can on its board, and the can's radius. */
const CAN_Y = 29;
const CAN_R = 19;
/** Radii of the sound arcs on either side of the can, and how far up and down they reach. */
const WAVES = [22.5, 26.5];
const WAVE_REACH = (35 * Math.PI) / 180;

/** One sound arc beside the can: `side` is 1 for the right, -1 for the left. */
function wave(cx: number, r: number, side: 1 | -1): string {
  const x = num(cx + side * r * Math.cos(WAVE_REACH));
  const dy = r * Math.sin(WAVE_REACH);
  return `M${x} ${num(CAN_Y - dy)} A${r} ${r} 0 0 ${side === 1 ? 1 : 0} ${x} ${num(CAN_Y + dy)}`;
}

/**
 * A buzzer seen from above: a black can with its sound hole. While it
 * sounds (`state.freq` is not null) arcs spread from both sides and the
 * pitch is printed under it; while it is silent the label says which kind of
 * buzzer it is.
 */
export const BuzzerView: PartView<BuzzerState> = ({ def, props, state }) => {
  const { w, h } = def.size;
  const cx = w / 2;
  const sounding = state.freq !== null;
  return (
    <g>
      <Pcb w={w} h={h} />
      <circle cx={cx} cy={CAN_Y} r={CAN_R} fill={PLASTIC} stroke="#000000" strokeWidth={1} />
      <circle cx={cx} cy={CAN_Y} r={CAN_R - 5} fill="none" stroke="#3A404C" strokeWidth={1.2} />
      <circle cx={cx} cy={CAN_Y} r={3.2} fill="#05070A" stroke="#3A404C" strokeWidth={0.8} />
      <Silk x={cx - 10} y={CAN_Y - 6} size={9} bold>
        +
      </Silk>
      {sounding && (
        <g fill="none" stroke={SILK} strokeWidth={1.6} strokeLinecap="round">
          {WAVES.map((r, i) => (
            <g key={r} opacity={i === 0 ? 0.95 : 0.6}>
              <path d={wave(cx, r, 1)} />
              <path d={wave(cx, r, -1)} />
            </g>
          ))}
        </g>
      )}
      <Silk x={cx} y={h - 19} bold={sounding}>
        {state.freq !== null ? `${Math.round(state.freq)} Hz` : props.kind === 'passive' ? 'PASSIVE' : 'ACTIVE'}
      </Silk>
    </g>
  );
};
