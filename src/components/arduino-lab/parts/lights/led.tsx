import type { LedState } from '@/lib/arduino-lab/circuit/parts/lights';
import { GlowGradient, LED_COLORS, Pcb, Silk, mix, uid } from '../kit';
import type { PartView } from '../types';
import { clamp01, num } from './geometry';

/** Centre height of the LED on its board, the radius of its dome and of its halo. */
const DOME_Y = 27;
const DOME_R = 10;
const HALO_R = 20;

/**
 * A 5 mm LED seen from above: a dome in the part's colour on a small board.
 * The dome fades from its unlit tint to the full colour with
 * `state.brightness`, and the halo around it follows.
 */
export const LedView: PartView<LedState> = ({ part, def, props, state }) => {
  const { w, h } = def.size;
  const look = LED_COLORS[String(props.color)] ?? LED_COLORS.red;
  const level = state.on ? clamp01(state.brightness) : 0;
  const glow = uid(part, 'led-glow');
  const cx = w / 2;
  return (
    <g>
      <Pcb w={w} h={h} />
      <defs>
        <GlowGradient id={glow} color={look.on} />
      </defs>
      <circle cx={cx} cy={DOME_Y} r={HALO_R} fill={`url(#${glow})`} opacity={num(level)} />
      {/* The rim the dome stands on, then the dome and the shine on it. */}
      <circle cx={cx} cy={DOME_Y} r={DOME_R + 1.6} fill={mix(look.off, '#000000', 0.45)} />
      <circle cx={cx} cy={DOME_Y} r={DOME_R} fill={mix(look.off, look.on, level)} />
      <circle cx={cx - 3.4} cy={DOME_Y - 3.6} r={2.6} fill="#FFFFFF" opacity={num(0.22 + 0.5 * level)} />
      <Silk x={cx} y={49}>
        LED
      </Silk>
    </g>
  );
};
