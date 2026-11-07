import type { ServoPartState } from '@/lib/arduino-lab/circuit/parts/modules';
import { Pcb, Silk } from '../kit';
import type { PartView } from '../types';
import { num } from './svg';

/** The blue case of an SG90, its mounting ears and its white horn. */
const CASE = '#2563EB';
const CASE_EDGE = '#1E3A8A';
const EARS = '#1D4ED8';
const HORN = '#F8FAFC';
const HORN_EDGE = '#9CA3AF';

/** Height of the output shaft on the body, and how far the horn reaches from it. */
const SHAFT_Y = 36;
const HORN_LENGTH = 24;

/**
 * An SG90 servo seen from above. The horn points straight up at 90°, to the
 * left at 0° and to the right at 180°; it follows `state.angle`, which the
 * engine slews towards the angle the sketch wrote.
 */
export const ServoView: PartView<ServoPartState> = ({ def, state }) => {
  const { w, h } = def.size;
  const cx = w / 2;
  return (
    <g>
      <Pcb w={w} h={h} />
      {/* Mounting ears with their screw holes, then the case on top of them. */}
      <rect x={cx - 34} y={SHAFT_Y + 1} width={68} height={10} rx={2} fill={EARS} />
      <circle cx={cx - 29} cy={SHAFT_Y + 6} r={1.8} fill="#0B1626" />
      <circle cx={cx + 29} cy={SHAFT_Y + 6} r={1.8} fill="#0B1626" />
      <rect x={cx - 25} y={20} width={50} height={42} rx={4} fill={CASE} stroke={CASE_EDGE} strokeWidth={1} />
      <circle cx={cx} cy={SHAFT_Y} r={9} fill="#E5E7EB" stroke={HORN_EDGE} strokeWidth={1} />
      <g transform={`rotate(${num(state.angle - 90)} ${cx} ${SHAFT_Y})`}>
        <rect
          x={cx - 3}
          y={SHAFT_Y - HORN_LENGTH}
          width={6}
          height={HORN_LENGTH + 3}
          rx={3}
          fill={HORN}
          stroke={HORN_EDGE}
          strokeWidth={0.8}
        />
        {[19, 14, 9].map((fromShaft) => (
          <circle key={fromShaft} cx={cx} cy={SHAFT_Y - fromShaft} r={0.9} fill={HORN_EDGE} />
        ))}
        <circle cx={cx} cy={SHAFT_Y} r={3.2} fill="#CBD5E1" stroke="#94A3B8" strokeWidth={0.8} />
      </g>
      <Silk x={cx} y={57} size={9} bold>
        {`${Math.round(state.angle)}°`}
      </Silk>
      <Silk x={cx} y={74}>
        SG90
      </Silk>
    </g>
  );
};
