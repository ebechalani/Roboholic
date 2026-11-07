import type { UltrasonicPartState } from '@/lib/arduino-lab/circuit/parts/modules';
import { METAL, Pcb, Silk } from '../kit';
import type { PartView } from '../types';

/** The ring drawn around both transducers once the sketch has sent a trigger pulse. */
const PING = '#93C5FD';

/** Height of the two transducers on the board, and the distance between their centres. */
const EYE_Y = 28;
const EYE_SPACING = 48;

/**
 * An HC-SR04: the transmitter (T) and receiver (R) "eyes" with the crystal
 * between them. The distance set with the control is printed on the board,
 * and both eyes get a ring as soon as the sketch has pinged — the sign that
 * the TRIG wire and the trigger pulse are right.
 */
export const UltrasonicView: PartView<UltrasonicPartState> = ({ def, state }) => {
  const { w, h } = def.size;
  const cx = w / 2;
  const pinged = state.lastPingAt !== null;
  return (
    <g>
      <Pcb w={w} h={h} />
      <rect x={cx - 6} y={7} width={12} height={6} rx={2} fill={METAL} stroke="#6B7280" strokeWidth={0.6} />
      {[cx - EYE_SPACING / 2, cx + EYE_SPACING / 2].map((x) => (
        <g key={x}>
          <circle cx={x} cy={EYE_Y} r={15} fill={METAL} stroke="#6B7280" strokeWidth={1} />
          <circle cx={x} cy={EYE_Y} r={11} fill="#374151" />
          <circle cx={x} cy={EYE_Y} r={6} fill="#111827" />
          {pinged && <circle cx={x} cy={EYE_Y} r={17.5} fill="none" stroke={PING} strokeWidth={2} />}
        </g>
      ))}
      <Silk x={10} y={58}>
        T
      </Silk>
      <Silk x={cx} y={58} size={9} bold>
        {`${Math.round(state.distanceCm)} cm`}
      </Silk>
      <Silk x={w - 10} y={58}>
        R
      </Silk>
    </g>
  );
};
