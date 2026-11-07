import type { ReactElement } from 'react';
import { digitalSensorKind } from '@/lib/arduino-lab/circuit/parts/inputs';
import type { DigitalSensorKind, DigitalSensorState } from '@/lib/arduino-lab/circuit/parts/inputs';
import { GlowGradient, LED_COLORS, METAL, PLASTIC, Pcb, SILK, Silk, uid } from '../kit';
import type { PartView } from '../types';
import { flippable } from './controls';

/**
 * Pictures of the nine kinds of digital sensor. Each is drawn around
 * (CX, CY) inside the picture area of the body (x 8..72, y 12..58) and shows
 * the thing being sensed when `active` is true: the can tips over, a magnet
 * arrives, a flame burns.
 */
const CX = 40;
const CY = 36;

const STEEL_EDGE = '#6B7280';
const DARK = '#111827';
const DARK_EDGE = '#4B5563';
/** Infrared light, drawn as a dashed red line although nobody can see it. */
const BEAM = '#F87171';
const WAVES = '#FDE047';

/** An LED-shaped component standing on the board, pointing up, with its dome centred on (x, y). */
function StandingLed({ x, y, fill, stroke }: { x: number; y: number; fill: string; stroke: string }) {
  return (
    <g>
      <rect x={x - 6} y={y + 9} width={12} height={3} rx={1} fill={fill} stroke={stroke} strokeWidth={0.8} />
      <path d={`M${x - 5} ${y + 9} V${y} a5 5 0 0 1 10 0 V${y + 9} Z`} fill={fill} stroke={stroke} strokeWidth={0.8} />
    </g>
  );
}

/** PIR: the white dome lens, which turns warm while something moves in front of it. */
function Pir({ active }: { active: boolean }) {
  return (
    <g>
      <rect x={CX - 20} y={CY - 20} width={40} height={40} rx={3} fill="#E2E8F0" stroke="#94A3B8" strokeWidth={1} />
      <circle cx={CX} cy={CY} r={17} fill={active ? '#FCA5A5' : '#FFFFFF'} stroke="#94A3B8" strokeWidth={1} />
      <g fill="none" stroke={active ? '#EF4444' : '#CBD5E1'} strokeWidth={0.8}>
        <circle cx={CX} cy={CY} r={11} />
        <circle cx={CX} cy={CY} r={5} />
        <path d={`M${CX - 17} ${CY} H${CX + 17} M${CX} ${CY - 17} V${CY + 17}`} />
      </g>
    </g>
  );
}

/** Tilt switch: a metal can with a ball inside; tipped over, the ball rolls off its contacts. */
function Tilt({ active }: { active: boolean }) {
  return (
    <g>
      <line x1={CX - 20} y1={CY + 20} x2={CX + 20} y2={CY + 20} stroke={SILK} strokeWidth={1} />
      <g transform={`rotate(${active ? 45 : 0} ${CX} ${CY + 16})`}>
        <line x1={CX - 3} y1={CY + 10} x2={CX - 3} y2={CY + 19} stroke={METAL} strokeWidth={1.6} />
        <line x1={CX + 3} y1={CY + 10} x2={CX + 3} y2={CY + 19} stroke={METAL} strokeWidth={1.6} />
        <rect x={CX - 6} y={CY - 16} width={12} height={28} rx={5} fill={METAL} stroke={STEEL_EDGE} strokeWidth={1} />
        <circle cx={CX} cy={active ? CY - 10 : CY + 6} r={3.2} fill={DARK_EDGE} />
      </g>
    </g>
  );
}

/** Obstacle sensor: an infrared LED and a receiver side by side; an obstacle bounces the light back. */
function Obstacle({ active }: { active: boolean }) {
  return (
    <g>
      <StandingLed x={CX - 10} y={CY + 6} fill="#E0F2FE" stroke="#7DD3FC" />
      <StandingLed x={CX + 10} y={CY + 6} fill={DARK} stroke={DARK_EDGE} />
      {active ? (
        <g>
          <rect x={CX - 20} y={CY - 22} width={40} height={7} rx={2} fill="#94A3B8" stroke="#64748B" strokeWidth={1} />
          <path
            d={`M${CX - 10} ${CY - 1} L${CX} ${CY - 14} L${CX + 10} ${CY - 1}`}
            fill="none"
            stroke={BEAM}
            strokeWidth={1.4}
            strokeDasharray="3 2"
          />
        </g>
      ) : (
        <line
          x1={CX - 10}
          y1={CY - 1}
          x2={CX - 10}
          y2={CY - 22}
          stroke={BEAM}
          strokeWidth={1.4}
          strokeDasharray="3 2"
          opacity={0.6}
        />
      )}
    </g>
  );
}

/** Touch sensor: a pad with rings that light up blue under a finger. */
function Touch({ active }: { active: boolean }) {
  return (
    <g>
      <rect
        x={CX - 20}
        y={CY - 20}
        width={40}
        height={40}
        rx={6}
        fill={active ? '#1E3A8A' : '#0F172A'}
        stroke={DARK_EDGE}
        strokeWidth={1}
      />
      <g fill="none" stroke={active ? '#93C5FD' : '#64748B'} strokeWidth={1.6}>
        <circle cx={CX} cy={CY} r={14} />
        <circle cx={CX} cy={CY} r={9} />
        <circle cx={CX} cy={CY} r={4} />
      </g>
    </g>
  );
}

/** Hall sensor: a small three-legged chip; a magnet (N red, S blue) comes close above it. */
function Hall({ active }: { active: boolean }) {
  return (
    <g>
      {[-4, 0, 4].map((dx) => (
        <line key={dx} x1={CX + dx} y1={CY + 12} x2={CX + dx} y2={CY + 22} stroke={METAL} strokeWidth={1.6} />
      ))}
      <rect x={CX - 8} y={CY - 2} width={16} height={15} rx={2} fill={PLASTIC} stroke={DARK_EDGE} strokeWidth={1} />
      {active && (
        <g>
          <rect x={CX - 18} y={CY - 22} width={18} height={12} fill="#EF4444" />
          <rect x={CX} y={CY - 22} width={18} height={12} fill="#3B82F6" />
          <Silk x={CX - 9} y={CY - 13.5} bold>
            N
          </Silk>
          <Silk x={CX + 9} y={CY - 13.5} bold>
            S
          </Silk>
        </g>
      )}
    </g>
  );
}

/** Flame sensor: a black infrared receiver, with a flame burning in front of it. */
function Flame({ active }: { active: boolean }) {
  return (
    <g>
      <StandingLed x={CX} y={CY + 7} fill={DARK} stroke={DARK_EDGE} />
      {active && (
        <g>
          <path
            d={`M${CX} ${CY - 22} c5 6 7 9 7 12 a7 7 0 0 1 -14 0 c0 -3 2 -6 7 -12 Z`}
            fill="#F97316"
            stroke="#C2410C"
            strokeWidth={0.8}
          />
          <path d={`M${CX} ${CY - 15} c3 3 4 5 4 7 a4 4 0 0 1 -8 0 c0 -2 1 -4 4 -7 Z`} fill="#FDE047" />
        </g>
      )}
    </g>
  );
}

/** Sound sensor: a microphone capsule, with sound waves on both sides while it hears something. */
function Sound({ active }: { active: boolean }) {
  return (
    <g>
      <circle cx={CX} cy={CY} r={13} fill={METAL} stroke={STEEL_EDGE} strokeWidth={1} />
      <circle cx={CX} cy={CY} r={9} fill={DARK} />
      <circle cx={CX} cy={CY} r={3} fill={DARK_EDGE} />
      {active && (
        <g fill="none" stroke={WAVES} strokeWidth={1.6} strokeLinecap="round">
          <path d={`M${CX - 18} ${CY - 8} a11 11 0 0 0 0 16`} />
          <path d={`M${CX - 24} ${CY - 12} a16 16 0 0 0 0 24`} />
          <path d={`M${CX + 18} ${CY - 8} a11 11 0 0 1 0 16`} />
          <path d={`M${CX + 24} ${CY - 12} a16 16 0 0 1 0 24`} />
        </g>
      )}
    </g>
  );
}

/** Vibration sensor: a small black can lying on the board, with shake marks around it while it is knocked. */
function Vibration({ active }: { active: boolean }) {
  return (
    <g>
      <g transform={`rotate(${active ? -8 : 0} ${CX} ${CY})`}>
        <line x1={CX - 24} y1={CY} x2={CX + 24} y2={CY} stroke={METAL} strokeWidth={1.6} />
        <rect x={CX - 16} y={CY - 8} width={32} height={16} rx={4} fill={DARK} stroke={DARK_EDGE} strokeWidth={1} />
        <rect x={CX + 8} y={CY - 8} width={4} height={16} fill={DARK_EDGE} />
      </g>
      {active && (
        <path
          d={
            `M${CX - 20} ${CY - 13} l-5 -5 M${CX + 20} ${CY - 13} l5 -5 ` +
            `M${CX - 20} ${CY + 13} l-5 5 M${CX + 20} ${CY + 13} l5 5 ` +
            `M${CX} ${CY - 15} v-4 M${CX} ${CY + 15} v4`
          }
          fill="none"
          stroke={WAVES}
          strokeWidth={1.6}
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

/**
 * Line tracker: the sensor looks down at the floor. Over a light surface its
 * infrared light comes back up; over the dark line it is swallowed.
 */
function Line({ active }: { active: boolean }) {
  const beam = { stroke: BEAM, strokeWidth: 1.4, strokeDasharray: '3 2' };
  return (
    <g>
      <rect x={CX - 14} y={CY - 20} width={28} height={14} rx={2} fill="#1D4ED8" stroke="#1E3A8A" strokeWidth={1} />
      <circle cx={CX - 6} cy={CY - 13} r={4} fill="#BAE6FD" stroke="#7DD3FC" strokeWidth={0.8} />
      <circle cx={CX + 6} cy={CY - 13} r={4} fill={DARK} stroke={DARK_EDGE} strokeWidth={0.8} />
      <line x1={CX - 6} y1={CY - 4} x2={CX - 6} y2={CY + 9} {...beam} />
      {!active && <line x1={CX + 6} y1={CY - 4} x2={CX + 6} y2={CY + 9} {...beam} opacity={0.6} />}
      <rect x={CX - 28} y={CY + 10} width={56} height={10} rx={2} fill="#F1F5F9" stroke="#94A3B8" strokeWidth={0.8} />
      <rect x={active ? CX - 8 : CX + 10} y={CY + 10} width={16} height={10} fill={DARK} />
    </g>
  );
}

/** The picture of each kind. */
const PICTURES: Record<DigitalSensorKind, (props: { active: boolean }) => ReactElement> = {
  pir: Pir,
  tilt: Tilt,
  obstacle: Obstacle,
  touch: Touch,
  hall: Hall,
  flame: Flame,
  sound: Sound,
  vibration: Vibration,
  line: Line,
};

/** The module's own red indicator LED, between the two mounting holes. */
const INDICATOR = LED_COLORS.red;

/**
 * A digital sensor module. The picture and the words under it follow the
 * 'kind' setting; both show whether the sensor is sensing its thing right
 * now. While the simulation runs a press anywhere on the body switches that
 * on and off, and the module's little indicator LED lights while it senses.
 */
export const DigitalSensorView: PartView<DigitalSensorState> = ({
  part,
  def,
  props,
  state,
  running,
  working,
  onControl,
}) => {
  const { w, h } = def.size;
  const kind = digitalSensorKind(props);
  const Picture = PICTURES[kind.kind];
  const active = state.active;
  // The LED needs power: it stays dark while nothing runs or the module is mis-wired.
  const lit = active && running && working;
  const glow = uid(part, 'glow');
  return (
    <g>
      <Pcb w={w} h={h} />
      <defs>
        <GlowGradient id={glow} color={INDICATOR.on} />
      </defs>
      <circle cx={w / 2} cy={7.5} r={7} fill={`url(#${glow})`} opacity={lit ? 1 : 0} />
      <rect
        x={w / 2 - 4}
        y={5}
        width={8}
        height={5}
        rx={1}
        fill={lit ? INDICATOR.on : INDICATOR.off}
        stroke="#0B0F16"
        strokeWidth={0.6}
      />
      <g {...flippable(running, active, kind.name, () => onControl('active', !active))}>
        {/* Invisible, but it makes the whole body easy to hit. */}
        <rect x={4} y={12} width={w - 8} height={62} fill="transparent" />
        <Picture active={active} />
        <Silk x={w / 2} y={70} bold={active}>
          {active ? kind.active : kind.idle}
        </Silk>
      </g>
    </g>
  );
};
