import { wiringOf } from '@/lib/arduino-lab/circuit/parts/inputs';
import type { ButtonState, SlideSwitchState } from '@/lib/arduino-lab/circuit/parts/inputs';
import { METAL, PLASTIC, Pcb, Silk } from '../kit';
import type { PartView } from '../types';
import { flippable, holdable } from './controls';

/** The black housing of a tactile switch, and the line around dark plastic. */
const HOUSING = '#1F2937';
const EDGE = '#0B0F16';

/** Cap colours a push button comes in: standing up, and held down. */
const CAPS: Record<string, { up: string; down: string }> = {
  red: { up: '#EF4444', down: '#B91C1C' },
  blue: { up: '#3B82F6', down: '#1D4ED8' },
  green: { up: '#22C55E', down: '#15803D' },
  yellow: { up: '#FACC15', down: '#CA8A04' },
  black: { up: '#4B5563', down: '#1F2937' },
};

/** What is printed on the board about the resistor the module carries. */
const WIRING_SILK = { pulldown: 'PULL-DOWN', pullup: 'PULL-UP', none: 'NO RESISTOR' } as const;

/** Centre of the push button's cap, and the size of its cap standing up and held down. */
const CAP_Y = 29;
const CAP_UP = 12;
const CAP_DOWN = 10.5;

/**
 * A tactile push button on its breakout board: the square black housing with
 * its four legs and a round cap in the chosen colour. While the simulation
 * runs the cap is held down with the pointer; held, it sinks (smaller and
 * darker). The resistor the module carries is printed under it.
 */
export const ButtonView: PartView<ButtonState> = ({ def, props, state, running, onControl }) => {
  const { w, h } = def.size;
  const cx = w / 2;
  const cap = CAPS[String(props.color)] ?? CAPS.red;
  const pressed = state.pressed;
  return (
    <g>
      <Pcb w={w} h={h} />
      <rect x={cx - 17} y={CAP_Y - 17} width={34} height={34} rx={3} fill={HOUSING} stroke={EDGE} strokeWidth={1} />
      {[-13, 13].flatMap((dx) =>
        [-13, 13].map((dy) => <circle key={`${dx},${dy}`} cx={cx + dx} cy={CAP_Y + dy} r={2.2} fill={METAL} />),
      )}
      <g {...holdable(running, pressed, 'Push button', (held) => onControl('pressed', held))}>
        <circle cx={cx} cy={CAP_Y} r={13.5} fill={EDGE} />
        <circle
          cx={cx}
          cy={CAP_Y}
          r={pressed ? CAP_DOWN : CAP_UP}
          fill={pressed ? cap.down : cap.up}
          stroke={EDGE}
          strokeWidth={1}
        />
        {!pressed && <ellipse cx={cx - 3.5} cy={CAP_Y - 4} rx={4.5} ry={3} fill="#FFFFFF" opacity={0.35} />}
      </g>
      <Silk x={cx} y={56}>
        {WIRING_SILK[wiringOf(props)]}
      </Silk>
    </g>
  );
};

/** Top edge of the slide switch's body, and how far its lever travels from OFF to ON. */
const SWITCH_Y = 14;
const LEVER_TRAVEL = 20;

/**
 * A slide switch: a black body with a metal lever that sits on the left when
 * the switch is off and on the right when it is on, with the side it is on
 * printed brightly underneath. While the simulation runs a press flips it.
 */
export const SlideSwitchView: PartView<SlideSwitchState> = ({ def, props, state, running, onControl }) => {
  const { w, h } = def.size;
  const cx = w / 2;
  const on = state.on;
  return (
    <g>
      <Pcb w={w} h={h} />
      <g {...flippable(running, on, 'Slide switch', () => onControl('on', !on))}>
        <rect x={cx - 20} y={SWITCH_Y} width={40} height={14} rx={3} fill={PLASTIC} stroke="#374151" strokeWidth={1} />
        <rect x={cx - 17} y={SWITCH_Y + 4} width={34} height={6} rx={3} fill={EDGE} />
        <g transform={`translate(${on ? LEVER_TRAVEL : 0} 0)`}>
          <rect x={cx - 18} y={SWITCH_Y + 2} width={16} height={10} rx={2} fill="#D1D5DB" stroke="#6B7280" strokeWidth={1} />
          {[-12, -10, -8].map((dx) => (
            <line key={dx} x1={cx + dx} y1={SWITCH_Y + 4} x2={cx + dx} y2={SWITCH_Y + 10} stroke="#9CA3AF" strokeWidth={0.8} />
          ))}
        </g>
      </g>
      <g opacity={on ? 0.45 : 1}>
        <Silk x={cx - 11} y={38} bold={!on}>
          OFF
        </Silk>
      </g>
      <g opacity={on ? 1 : 0.45}>
        <Silk x={cx + 11} y={38} bold={on}>
          ON
        </Silk>
      </g>
      <Silk x={cx} y={48}>
        {WIRING_SILK[wiringOf(props)]}
      </Silk>
    </g>
  );
};
