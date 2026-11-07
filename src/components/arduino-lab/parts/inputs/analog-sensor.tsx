import type { ReactElement } from 'react';
import { analogSensorKind, lm35Celsius } from '@/lib/arduino-lab/circuit/parts/inputs';
import type { AnalogSensorKind, AnalogSensorState } from '@/lib/arduino-lab/circuit/parts/inputs';
import { METAL, PLASTIC, Pcb, SILK, Silk } from '../kit';
import type { PartView } from '../types';
import { num } from './controls';

const ADC_MAX = 1023;

/**
 * Pictures of the seven kinds of analog sensor. Each is drawn around
 * (CX, CY) in the left part of the body (x 10..46, y 12..46); the level
 * gauge stands to the right of it.
 */
const CX = 28;
const CY = 29;

const STEEL_EDGE = '#6B7280';
const DARK = '#111827';
const DARK_EDGE = '#4B5563';

/** Plain module: a chip with the wavy line that stands for "analog". */
function Generic() {
  return (
    <g>
      {[-8, 0, 8].map((dx) => (
        <path
          key={dx}
          d={`M${CX + dx} ${CY - 14} v4 M${CX + dx} ${CY + 10} v4`}
          fill="none"
          stroke={METAL}
          strokeWidth={2}
        />
      ))}
      <rect x={CX - 12} y={CY - 10} width={24} height={20} rx={2} fill={PLASTIC} stroke={DARK_EDGE} strokeWidth={1} />
      <path d={`M${CX - 8} ${CY} q4 -9 8 0 t8 0`} fill="none" stroke={SILK} strokeWidth={1.4} strokeLinecap="round" />
    </g>
  );
}

/** LM35: the small black three-legged package with its rounded top. */
function Temperature() {
  return (
    <g>
      {[-6, 0, 6].map((dx) => (
        <line key={dx} x1={CX + dx} y1={CY + 4} x2={CX + dx} y2={CY + 16} stroke={METAL} strokeWidth={1.8} />
      ))}
      <path
        d={`M${CX - 10} ${CY - 4} a10 10 0 0 1 20 0 V${CY + 6} H${CX - 10} Z`}
        fill={PLASTIC}
        stroke={DARK_EDGE}
        strokeWidth={1}
      />
    </g>
  );
}

/** Sound: a microphone capsule. */
function Sound() {
  return (
    <g>
      <circle cx={CX} cy={CY} r={13} fill={METAL} stroke={STEEL_EDGE} strokeWidth={1} />
      <circle cx={CX} cy={CY} r={9} fill={DARK} />
      <circle cx={CX} cy={CY} r={3} fill={DARK_EDGE} />
    </g>
  );
}

/** Gas: the round sensor with its steel mesh cap. */
function Gas() {
  return (
    <g>
      <circle cx={CX} cy={CY} r={15} fill="#B45309" stroke="#78350F" strokeWidth={1} />
      <circle cx={CX} cy={CY} r={11.5} fill={METAL} stroke={STEEL_EDGE} strokeWidth={1} />
      <path
        d={
          `M${CX - 11} ${CY} h22 M${CX - 9.5} ${CY - 5.5} h19 M${CX - 9.5} ${CY + 5.5} h19 ` +
          `M${CX} ${CY - 11} v22 M${CX - 5.5} ${CY - 9.5} v19 M${CX + 5.5} ${CY - 9.5} v19`
        }
        fill="none"
        stroke={STEEL_EDGE}
        strokeWidth={0.8}
      />
    </g>
  );
}

/** Soil moisture: the fork whose two prongs go into the earth. */
function Soil() {
  return (
    <g>
      <rect x={CX - 10} y={CY - 5} width={6} height={21} rx={1.5} fill="#D4AF37" stroke="#A16207" strokeWidth={0.8} />
      <rect x={CX + 4} y={CY - 5} width={6} height={21} rx={1.5} fill="#D4AF37" stroke="#A16207" strokeWidth={0.8} />
      <rect x={CX - 12} y={CY - 16} width={24} height={12} rx={2} fill={DARK} stroke={DARK_EDGE} strokeWidth={1} />
    </g>
  );
}

/** Water level: the red board with its comb of bare tracks. */
function Water() {
  return (
    <g>
      <rect x={CX - 12} y={CY - 16} width={24} height={32} rx={2} fill="#B91C1C" stroke="#7F1D1D" strokeWidth={1} />
      <path
        d={[-8, -4, 0, 4, 8].map((dx) => `M${CX + dx} ${CY - 9} v22`).join(' ')}
        fill="none"
        stroke={METAL}
        strokeWidth={1.6}
      />
    </g>
  );
}

/** Flame: a black infrared receiver. */
function Flame() {
  return (
    <g>
      <line x1={CX - 3} y1={CY + 10} x2={CX - 3} y2={CY + 16} stroke={METAL} strokeWidth={1.6} />
      <line x1={CX + 3} y1={CY + 10} x2={CX + 3} y2={CY + 16} stroke={METAL} strokeWidth={1.6} />
      <rect x={CX - 8} y={CY + 7} width={16} height={4} rx={1} fill={DARK} stroke={DARK_EDGE} strokeWidth={0.8} />
      <path
        d={`M${CX - 6.5} ${CY + 7} V${CY - 6} a6.5 6.5 0 0 1 13 0 V${CY + 7} Z`}
        fill={DARK}
        stroke={DARK_EDGE}
        strokeWidth={0.8}
      />
    </g>
  );
}

/** How each kind is drawn: its picture, the colour of its gauge and the name printed on the board. */
const KINDS: Record<AnalogSensorKind, { Picture: () => ReactElement; gauge: string; silk: string }> = {
  generic: { Picture: Generic, gauge: '#38BDF8', silk: 'ANALOG' },
  temperature: { Picture: Temperature, gauge: '#EF4444', silk: 'LM35' },
  sound: { Picture: Sound, gauge: '#A78BFA', silk: 'SOUND' },
  gas: { Picture: Gas, gauge: '#A3E635', silk: 'GAS' },
  soil: { Picture: Soil, gauge: '#D97706', silk: 'SOIL' },
  water: { Picture: Water, gauge: '#3B82F6', silk: 'WATER' },
  flame: { Picture: Flame, gauge: '#F97316', silk: 'FLAME' },
};

/** The level gauge: a tube to the right of the picture that fills from the bottom. */
const GAUGE = { x: 58, y: 12, w: 10, h: 34 };

/**
 * An analog sensor module. The picture follows the 'kind' setting; the tube
 * next to it fills with the level, and the number the sketch reads is
 * printed underneath. A temperature sensor (LM35) also shows that number as
 * degrees C, worked out the way an LM35 sketch does it.
 */
export const AnalogSensorView: PartView<AnalogSensorState> = ({ def, props, state }) => {
  const { w, h } = def.size;
  const { kind } = analogSensorKind(props);
  const { Picture, gauge, silk } = KINDS[kind];
  const filled = (GAUGE.h - 2) * Math.min(1, Math.max(0, state.value / ADC_MAX));
  return (
    <g>
      <Pcb w={w} h={h} />
      <Picture />
      <rect x={GAUGE.x} y={GAUGE.y} width={GAUGE.w} height={GAUGE.h} rx={3} fill="#0B1626" stroke={SILK} strokeWidth={0.8} />
      <rect
        x={GAUGE.x + 1}
        y={num(GAUGE.y + GAUGE.h - 1 - filled)}
        width={GAUGE.w - 2}
        height={num(filled)}
        rx={2}
        fill={gauge}
      />
      <Silk x={w / 2} y={55} size={kind === 'temperature' ? 8 : 7} bold={kind === 'temperature'}>
        {kind === 'temperature' ? `${lm35Celsius(state.value).toFixed(1)} °C` : silk}
      </Silk>
      <Silk x={w / 2} y={64} size={8} bold>
        {state.value}
      </Silk>
    </g>
  );
};
