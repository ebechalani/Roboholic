'use client';

import { memo } from 'react';
import type { ControlDef, PartValues } from '@/lib/arduino-lab/circuit/types';
import { LABEL_ROOM, SLIDER_HEIGHT, SLIDER_WIDTH } from './geometry';
import { HIT, formatControlValue, rangePosition } from './interaction';

/** A `range` control: the only kind the canvas draws itself. */
export type RangeControl = Extract<ControlDef, { kind: 'range' }>;

export interface RangeControlsProps {
  partId: string;
  /** The part's name, so a screen reader can tell two sliders apart. */
  partLabel: string;
  /** Width of the part's body: the sliders are centred on it. */
  bodyWidth: number;
  controls: readonly RangeControl[];
  /** Stored control positions of the part (missing ones use the control's default). */
  values: PartValues | undefined;
  /** The part is not working in this run: the sliders are shown but cannot be moved. */
  disabled: boolean;
  onControl(partId: string, key: string, value: number): void;
}

/**
 * The sliders of a part, stacked above its name: one HTML range input per
 * `range` control, each in a <foreignObject> so it zooms with the canvas.
 * They carry `data-hit="ui"`, which tells the canvas to leave their pointer
 * events alone (no pan, no part drag).
 */
function RangeControls({ partId, partLabel, bodyWidth, controls, values, disabled, onControl }: RangeControlsProps) {
  const x = (bodyWidth - SLIDER_WIDTH) / 2;
  return (
    <>
      {controls.map((control, i) => {
        const value = rangePosition(control, values?.[control.key]);
        const text = `${formatControlValue(value, control.step)}${control.unit ? ` ${control.unit}` : ''}`;
        return (
          <foreignObject
            key={control.key}
            data-hit={HIT.ui}
            x={x}
            y={-(LABEL_ROOM + SLIDER_HEIGHT * (i + 1))}
            width={SLIDER_WIDTH}
            height={SLIDER_HEIGHT}
          >
            {/* Kept to plain block layout: positioned or translucent HTML inside a foreignObject misplaces itself in Safari. */}
            <label
              className="block box-border h-full rounded-md border border-slate-300 bg-white px-1.5 pt-px text-slate-700"
              style={{ fontSize: 9, lineHeight: '10px', fontFamily: 'ui-sans-serif, system-ui, sans-serif' }}
            >
              <span className="flex h-2.5 justify-between gap-1 font-semibold">
                <span className="truncate">{control.label}</span>
                <span className="shrink-0 tabular-nums">{text}</span>
              </span>
              {/* 1 px border + 1 px + 10 px of text + 16 px of slider + 1 px border = the 30 px the canvas reserves. */}
              <input
                type="range"
                className="m-0 block h-4 w-full cursor-pointer accent-blue-600 disabled:cursor-not-allowed"
                min={control.min}
                max={control.max}
                step={control.step ?? 1}
                value={value}
                disabled={disabled}
                aria-label={`${partLabel}: ${control.label}`}
                aria-valuetext={text}
                onChange={(e) => onControl(partId, control.key, Number(e.target.value))}
              />
            </label>
          </foreignObject>
        );
      })}
    </>
  );
}

export default memo(RangeControls);
