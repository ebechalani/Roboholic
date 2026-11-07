import type { RelayState } from '@/lib/arduino-lab/circuit/parts/lights';
import { GlowGradient, LED_COLORS, Pcb, SILK, Silk, uid } from '../kit';
import type { PartView } from '../types';

/** The blue relay housing. */
const HOUSING = '#2D6CDF';
const HOUSING_EDGE = '#1E3A8A';

/** The switch symbol printed on the housing: its hinge, its length and how far it opens. */
const HINGE = { x: 21, y: 27 };
const BLADE = 22;
const OPEN_ANGLE = -30;
/** The module's indicator LED. */
const LAMP = { x: 18, y: 56 };

/**
 * A one-channel relay module seen from above: the blue relay with a switch
 * symbol on it, and the module's indicator LED. While the relay is on the
 * switch is drawn closed and the LED is lit; while it is off the blade
 * stands open.
 */
export const RelayView: PartView<RelayState> = ({ part, def, state }) => {
  const { w, h } = def.size;
  const on = state.on === true;
  const glow = uid(part, 'relay-glow');
  const lamp = LED_COLORS.red;
  return (
    <g>
      <Pcb w={w} h={h} />
      <defs>
        <GlowGradient id={glow} color={lamp.on} />
      </defs>
      <rect x={11} y={11} width={42} height={33} rx={3} fill={HOUSING} stroke={HOUSING_EDGE} strokeWidth={1} />
      <g stroke={SILK} strokeWidth={1.6} strokeLinecap="round">
        <line x1={HINGE.x - 6} y1={HINGE.y} x2={HINGE.x} y2={HINGE.y} />
        <line x1={HINGE.x + BLADE} y1={HINGE.y} x2={HINGE.x + BLADE + 6} y2={HINGE.y} />
        <g transform={`rotate(${on ? 0 : OPEN_ANGLE} ${HINGE.x} ${HINGE.y})`}>
          <line x1={HINGE.x} y1={HINGE.y} x2={HINGE.x + BLADE} y2={HINGE.y} />
        </g>
      </g>
      <circle cx={HINGE.x} cy={HINGE.y} r={2} fill={SILK} />
      <circle cx={HINGE.x + BLADE} cy={HINGE.y} r={2} fill={SILK} />
      <Silk x={w / 2} y={40}>
        RELAY
      </Silk>
      <circle cx={LAMP.x} cy={LAMP.y} r={8} fill={`url(#${glow})`} opacity={on ? 1 : 0} />
      <circle cx={LAMP.x} cy={LAMP.y} r={3} fill={on ? lamp.on : lamp.off} stroke="#0B1626" strokeWidth={0.8} />
      <Silk x={LAMP.x + 9} y={LAMP.y + 2.5} anchor="start" bold>
        {on ? 'ON' : 'OFF'}
      </Silk>
    </g>
  );
};
