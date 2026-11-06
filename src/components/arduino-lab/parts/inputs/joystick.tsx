import type { JoystickState } from '@/lib/arduino-lab/circuit/parts/inputs';
import { Pcb, Silk, uid } from '../kit';
import type { PartView } from '../types';
import { holdable, num } from './controls';

/** ADC value of an axis while the stick rests in the middle. */
const CENTRE = 512;
/** Height of the stick's centre on the board, and how far the cap travels from it in each direction. */
const STICK_Y = 40;
const TRAVEL = 9;
/** Size of the cap standing up, and pushed down. */
const CAP_UP = 13;
const CAP_DOWN = 11.5;

/** How far the cap sits from the centre for an axis value of 0..1023: -TRAVEL..+TRAVEL. */
function offset(value: number): number {
  return Math.min(1, Math.max(-1, (value - CENTRE) / CENTRE)) * TRAVEL;
}

/**
 * A thumb joystick seen from above: the black housing, the round well and
 * the cap, which moves with the two axes. A higher X moves it to the right
 * and a higher Y moves it up. While the simulation runs the cap is pushed
 * down with the pointer (the click on SW); pushed, it sinks (smaller and
 * darker). Both readings are printed underneath.
 */
export const JoystickView: PartView<JoystickState> = ({ part, def, state, running, onControl }) => {
  const { w, h } = def.size;
  const cx = w / 2;
  const cap = uid(part, 'cap');
  const pressed = state.pressed;
  return (
    <g>
      <Pcb w={w} h={h} />
      <defs>
        <radialGradient id={cap} cx="50%" cy="40%" r="60%">
          <stop offset="0%" stopColor="#6B7280" />
          <stop offset="100%" stopColor="#1F2937" />
        </radialGradient>
      </defs>
      <rect x={cx - 28} y={STICK_Y - 28} width={56} height={56} rx={6} fill="#111827" stroke="#0B0F16" strokeWidth={1} />
      <circle cx={cx} cy={STICK_Y} r={24} fill="#0B0F16" stroke="#374151" strokeWidth={1} />
      <g transform={`translate(${num(offset(state.x))} ${num(-offset(state.y))})`}>
        <g {...holdable(running, pressed, 'Joystick button', (held) => onControl('pressed', held))}>
          <circle
            cx={cx}
            cy={STICK_Y}
            r={pressed ? CAP_DOWN : CAP_UP}
            fill={pressed ? '#1F2937' : `url(#${cap})`}
            stroke={pressed ? '#9CA3AF' : '#4B5563'}
            strokeWidth={pressed ? 1.6 : 1}
          />
          <circle cx={cx} cy={STICK_Y} r={4.5} fill="#0B0F16" opacity={0.5} />
        </g>
      </g>
      <Silk x={cx - 20} y={82} size={8} bold>
        {`X ${state.x}`}
      </Silk>
      <Silk x={cx + 20} y={82} size={8} bold>
        {`Y ${state.y}`}
      </Silk>
    </g>
  );
};
