import type { MotorPartState } from '@/lib/arduino-lab/circuit/parts/modules';
import { Pcb, Silk, uid } from '../kit';
import type { PartView } from '../types';
import { num } from './svg';

/** The propeller on the motor shaft. */
const BLADE = '#FBBF24';
const BLADE_EDGE = '#B45309';

/** Height of the shaft on the body. A blade reaches 25 px from it. */
const HUB_Y = 34;

/**
 * A small DC motor seen from the front, with a three-blade propeller on its
 * shaft. The propeller is turned to `state.angle`, which the engine advances
 * while the motor runs; the label says how fast (`OFF`, or the PWM duty).
 */
export const DcMotorView: PartView<MotorPartState> = ({ part, def, state }) => {
  const { w, h } = def.size;
  const cx = w / 2;
  const can = uid(part, 'can');
  return (
    <g>
      <Pcb w={w} h={h} />
      <defs>
        <linearGradient id={can} x1={0} y1={0} x2={1} y2={0}>
          <stop offset={0} stopColor="#9CA3AF" />
          <stop offset={0.5} stopColor="#E5E7EB" />
          <stop offset={1} stopColor="#6B7280" />
        </linearGradient>
      </defs>
      {/* The metal can and its dark end plate. */}
      <circle cx={cx} cy={HUB_Y} r={18} fill={`url(#${can})`} stroke="#4B5563" strokeWidth={1} />
      <circle cx={cx} cy={HUB_Y} r={11} fill="#374151" />
      <g transform={`rotate(${num(state.angle)} ${cx} ${HUB_Y})`}>
        {[0, 120, 240].map((turn) => (
          <ellipse
            key={turn}
            cx={cx}
            cy={HUB_Y - 13}
            rx={5}
            ry={12}
            fill={BLADE}
            stroke={BLADE_EDGE}
            strokeWidth={0.6}
            transform={`rotate(${turn} ${cx} ${HUB_Y})`}
          />
        ))}
        <circle cx={cx} cy={HUB_Y} r={4.5} fill="#F3F4F6" stroke="#9CA3AF" strokeWidth={0.8} />
      </g>
      <Silk x={cx} y={70} size={8} bold>
        {state.running ? `${Math.round(state.speed * 100)}%` : 'OFF'}
      </Silk>
    </g>
  );
};
