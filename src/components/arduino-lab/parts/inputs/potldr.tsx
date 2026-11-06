import type { LdrState, PotentiometerState } from '@/lib/arduino-lab/circuit/parts/inputs';
import { GlowGradient, METAL, Pcb, SILK, Silk, uid } from '../kit';
import type { PartView } from '../types';
import { num } from './controls';

const ADC_MAX = 1023;

/** The knob turns through 270 degrees, from -135 (value 0) to +135 (value 1023). */
const POT_SWEEP_DEG = 270;
/** Centre of the knob on the board, and how far to the side of and below it the two end marks sit. */
const KNOB_Y = 32;
const END_MARK = 14.5;

/**
 * A potentiometer seen from above: a square base and a round knob whose
 * white pointer turns with the value, from the lower-left mark (0) over the
 * top (512) to the lower-right mark (1023). The number the sketch reads is
 * printed underneath.
 */
export const PotentiometerView: PartView<PotentiometerState> = ({ part, def, state }) => {
  const { w, h } = def.size;
  const cx = w / 2;
  const knob = uid(part, 'knob');
  const angle = (state.value / ADC_MAX - 0.5) * POT_SWEEP_DEG;
  return (
    <g>
      <Pcb w={w} h={h} />
      <defs>
        <radialGradient id={knob} cx="50%" cy="40%" r="60%">
          <stop offset="0%" stopColor="#6B7280" />
          <stop offset="100%" stopColor="#111827" />
        </radialGradient>
      </defs>
      <rect x={cx - 21} y={KNOB_Y - 21} width={42} height={42} rx={4} fill="#1F2937" stroke="#0B0F16" strokeWidth={1} />
      <circle cx={cx - END_MARK} cy={KNOB_Y + END_MARK} r={1.3} fill={SILK} />
      <circle cx={cx + END_MARK} cy={KNOB_Y + END_MARK} r={1.3} fill={SILK} />
      <circle cx={cx} cy={KNOB_Y} r={17} fill={`url(#${knob})`} stroke="#0B0F16" strokeWidth={1} />
      <g transform={`rotate(${num(angle)} ${cx} ${KNOB_Y})`}>
        <line x1={cx} y1={KNOB_Y - 4} x2={cx} y2={KNOB_Y - 14} stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" />
      </g>
      <Silk x={cx} y={62} size={8} bold>
        {state.value}
      </Silk>
    </g>
  );
};

/** Centre of the light sensor's disc on the board. */
const DISC_Y = 28;

/**
 * A light sensor (LDR): the tan disc with its red zigzag track, standing on
 * two legs. The light falling on it is drawn as a yellow halo that grows
 * stronger with the 'light' control, and the number the sketch reads is
 * printed underneath.
 */
export const LdrView: PartView<LdrState> = ({ part, def, state }) => {
  const { w, h } = def.size;
  const cx = w / 2;
  const glow = uid(part, 'glow');
  return (
    <g>
      <Pcb w={w} h={h} />
      <defs>
        <GlowGradient id={glow} color="#FDE047" />
      </defs>
      <circle cx={cx} cy={DISC_Y} r={24} fill={`url(#${glow})`} opacity={num(state.light / 100)} />
      <line x1={cx - 5} y1={DISC_Y + 12} x2={cx - 5} y2={DISC_Y + 20} stroke={METAL} strokeWidth={2} />
      <line x1={cx + 5} y1={DISC_Y + 12} x2={cx + 5} y2={DISC_Y + 20} stroke={METAL} strokeWidth={2} />
      <circle cx={cx} cy={DISC_Y} r={14} fill="#F5D0A9" stroke="#B45309" strokeWidth={1} />
      <path
        d={`M${cx - 9} ${DISC_Y - 8} h18 v4 h-18 v4 h18 v4 h-18 v4 h18`}
        fill="none"
        stroke="#B91C1C"
        strokeWidth={1.8}
      />
      <Silk x={cx} y={57} size={8} bold>
        {state.adc}
      </Silk>
    </g>
  );
};
