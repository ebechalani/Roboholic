'use client';

import { useEffect, useMemo, useRef } from 'react';
import { BUILTIN_LED_ID } from '@/lib/arduino-lab/circuit/build';
import { UNO_LANDMARKS } from '@/lib/arduino-lab/circuit/uno';
import type { BuiltCircuit } from '@/lib/arduino-lab/circuit/types';
import type { LedPeripheral } from '@/lib/arduino-lab/engine/types';
import type { FrameClock } from './interaction';
import { useFrame } from './useFrame';

/** How long the TX / RX LEDs stay lit after serial text went by. */
const SERIAL_PULSE_MS = 80;

const FONT = 'ui-sans-serif, system-ui, sans-serif';
const SILK = '#E6F7F8';

/** The clock the pulses are timed with (not the simulation's: the LEDs blink in real time). */
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** One surface-mount LED with its silkscreen name to the left. */
function StatusLed({
  x,
  y,
  name,
  color,
  level,
}: {
  x: number;
  y: number;
  name: string;
  color: string;
  /** 0 = off … 1 = fully lit. */
  level: number;
}) {
  const lit = level > 0.02;
  return (
    <g>
      <title>{`${name} light`}</title>
      {lit && <circle cx={x} cy={y} r={11} fill={color} opacity={0.15 + 0.3 * level} />}
      <rect
        x={x - 5}
        y={y - 3}
        width={10}
        height={6}
        rx={1.5}
        fill={lit ? color : '#D7DEE6'}
        fillOpacity={lit ? 0.55 + 0.45 * level : 0.55}
        stroke={lit ? '#FFFFFF' : '#5D7F82'}
        strokeWidth={lit ? 1.2 : 0.8}
      />
      <text
        x={x - 9}
        y={y + 2.5}
        fontSize={6.5}
        fontFamily={FONT}
        fontWeight={600}
        textAnchor="end"
        fill={SILK}
        style={{ userSelect: 'none', pointerEvents: 'none' }}
      >
        {name}
      </text>
    </g>
  );
}

export interface UnoLedsProps {
  running: boolean;
  built: BuiltCircuit | null;
  clock: FrameClock;
}

/**
 * The UNO's four status LEDs. ON is lit while a sketch runs; L follows the
 * built-in LED on pin 13; TX blinks when the sketch prints and RX when the
 * Serial Monitor sends. This is the only part of the board that redraws
 * every frame.
 */
export default function UnoLeds({ running, built, clock }: UnoLedsProps) {
  useFrame(clock);
  const txAt = useRef(-Infinity);
  const rxAt = useRef(-Infinity);

  const builtin = useMemo(
    () => (built ? built.board.getPeripheral<LedPeripheral>(BUILTIN_LED_ID) : undefined),
    [built],
  );

  useEffect(() => {
    if (!built) return;
    txAt.current = -Infinity;
    rxAt.current = -Infinity;
    const board = built.board;
    const off = board.on((e) => {
      if (e.type === 'serialTx') txAt.current = now();
    });

    // The board announces what the sketch prints, but not what the Serial
    // Monitor sends to it. To blink RX, listen in on `serial.inject` of THIS
    // run's board and put the original back when the run ends.
    const serial = board.serial;
    const inject = serial.inject;
    const listening = function (this: typeof serial, text: string): void {
      rxAt.current = now();
      inject.call(this, text);
    };
    let patched = false;
    try {
      serial.inject = listening;
      patched = true;
    } catch {
      // A frozen serial port: RX simply stays dark.
    }
    return () => {
      off();
      if (patched && serial.inject === listening) serial.inject = inject;
    };
  }, [built]);

  const t = now();
  const { on, l, tx, rx } = UNO_LANDMARKS.leds;
  const live = running && built !== null;
  const lLevel = live && builtin ? Math.max(0, Math.min(1, builtin.state.brightness)) : 0;
  const txLevel = live && t - txAt.current < SERIAL_PULSE_MS ? 1 : 0;
  const rxLevel = live && t - rxAt.current < SERIAL_PULSE_MS ? 1 : 0;

  return (
    <g>
      <StatusLed x={on.x} y={on.y} name="ON" color="#22C55E" level={running ? 1 : 0} />
      <StatusLed x={l.x} y={l.y} name="L" color="#FB923C" level={lLevel} />
      <StatusLed x={tx.x} y={tx.y} name="TX" color="#FACC15" level={txLevel} />
      <StatusLed x={rx.x} y={rx.y} name="RX" color="#FACC15" level={rxLevel} />
    </g>
  );
}
