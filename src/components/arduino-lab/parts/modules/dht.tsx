import type { DhtPartState } from '@/lib/arduino-lab/circuit/parts/modules';
import { Pcb, Silk } from '../kit';
import type { PartView } from '../types';

/** The plastic housing with its air slots: a DHT11 is blue, a DHT22 white. */
const HOUSING = {
  DHT11: { fill: '#3B9BFF', edge: '#1F4C82' },
  DHT22: { fill: '#F3F4F6', edge: '#9CA3AF' },
} as const;

/** Heights of the five air slots in the housing. */
const SLOTS = [20, 27, 34, 41, 48];

/** A humidity without a pointless ".0": `55`, `42.5`. */
function percent(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/**
 * A DHT11 or DHT22 module: the slotted sensor housing on the left, and next
 * to it the temperature and humidity the sensor is measuring (set with the
 * two controls) and the model a sketch has to name in `DHT dht(pin, ...)`.
 */
export const DhtView: PartView<DhtPartState> = ({ def, props, state }) => {
  const { w, h } = def.size;
  const model = props.model === 'DHT22' ? 'DHT22' : 'DHT11';
  const look = HOUSING[model];
  return (
    <g>
      <Pcb w={w} h={h} />
      <rect x={10} y={12} width={28} height={44} rx={3} fill={look.fill} stroke={look.edge} strokeWidth={1} />
      {SLOTS.map((y) => (
        <line key={y} x1={15} y1={y} x2={33} y2={y} stroke={look.edge} strokeWidth={1.8} strokeLinecap="round" />
      ))}
      <Silk x={44} y={27} size={9} bold anchor="start">
        {`${state.temperature.toFixed(1)} °C`}
      </Silk>
      <Silk x={44} y={42} size={9} bold anchor="start">
        {`${percent(state.humidity)} %`}
      </Silk>
      <Silk x={44} y={56} anchor="start">
        {model}
      </Silk>
    </g>
  );
};
