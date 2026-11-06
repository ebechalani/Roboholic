import type { RgbLedState } from '@/lib/arduino-lab/circuit/parts/lights';
import { GlowGradient, Pcb, Silk, mix, uid } from '../kit';
import type { PartView } from '../types';
import { lightOf, num, tint } from './geometry';

/** Centre height of the LED on its board, the radius of its dome and of its halo. */
const DOME_Y = 27;
const DOME_R = 11;
const HALO_R = 21;
/** The frosted dome while no colour is lit. */
const DOME_OFF = '#8C939E';

/**
 * A four-legged RGB LED seen from above: one frosted dome that takes the
 * mix of its three colours. `state` is the light each colour gives off, so a
 * common-anode LED is drawn exactly like a common-cathode one.
 */
export const RgbLedView: PartView<RgbLedState> = ({ part, def, state }) => {
  const { w, h } = def.size;
  const light = lightOf(state.r, state.g, state.b);
  const lit = light.level > 0;
  const glow = uid(part, 'rgb-glow');
  const cx = w / 2;
  return (
    <g>
      <Pcb w={w} h={h} />
      {lit && (
        <>
          <defs>
            <GlowGradient id={glow} color={light.hue} />
          </defs>
          <circle cx={cx} cy={DOME_Y} r={HALO_R} fill={`url(#${glow})`} opacity={num(light.level)} />
        </>
      )}
      <circle cx={cx} cy={DOME_Y} r={DOME_R + 1.6} fill={mix(DOME_OFF, '#000000', 0.45)} />
      <circle cx={cx} cy={DOME_Y} r={DOME_R} fill={lit ? mix(DOME_OFF, light.hue, tint(light.level)) : DOME_OFF} />
      <circle cx={cx - 3.8} cy={DOME_Y - 4} r={2.8} fill="#FFFFFF" opacity={num(0.22 + 0.5 * light.level)} />
      <Silk x={cx} y={50}>
        RGB
      </Silk>
    </g>
  );
};
