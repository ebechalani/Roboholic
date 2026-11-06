import { neoPixelCount, neoPixelShapeOf, type NeoPixelState } from '@/lib/arduino-lab/circuit/parts/lights';
import { GlowGradient, PLASTIC, Pcb, Silk, mix, uid } from '../kit';
import type { PartView } from '../types';
import { lightOfPacked, neoPixelLayout, num, tint } from './geometry';

/** The lens of a pixel that is dark, and the white package around it. */
const LENS_OFF = '#4B5563';
const PACKAGE = '#E5E7EB';
const PACKAGE_EDGE = '#9CA3AF';

/**
 * WS2812 pixels as a single pixel, a ring or a strip. Every pixel takes the
 * colour the sketch last showed for it (`state.pixels`, first pixel first:
 * the top of the ring, the left end of the strip) and glows when it is lit.
 */
export const NeoPixelView: PartView<NeoPixelState> = ({ part, def, props, state }) => {
  const { w, h } = def.size;
  const layout = neoPixelLayout(neoPixelShapeOf(props), neoPixelCount(props), def.size);
  const lights = layout.spots.map((_, i) => lightOfPacked(state.pixels[i] ?? 0));
  const { r, ring } = layout;
  return (
    <g>
      <Pcb w={w} h={h} />
      <defs>
        {lights.map((light, i) =>
          light.level > 0 ? <GlowGradient key={i} id={uid(part, `px${i}-glow`)} color={light.hue} /> : null,
        )}
      </defs>
      {ring && (
        <circle cx={ring.cx} cy={ring.cy} r={ring.radius} fill="none" stroke={PLASTIC} strokeWidth={ring.width} />
      )}
      {layout.rows.map((row) => (
        <rect key={row.y} x={row.x} y={row.y} width={row.w} height={row.h} rx={2} fill={PLASTIC} />
      ))}
      {layout.shape === 'single' && (
        <rect
          x={num(layout.spots[0].x - 13)}
          y={num(layout.spots[0].y - 13)}
          width={26}
          height={26}
          rx={3}
          fill={PACKAGE}
          stroke={PACKAGE_EDGE}
          strokeWidth={1}
        />
      )}
      {/* Halos first, so that no pixel is hidden under its neighbour's glow. */}
      {layout.spots.map((spot, i) =>
        lights[i].level > 0 ? (
          <circle
            key={i}
            cx={spot.x}
            cy={spot.y}
            r={layout.halo}
            fill={`url(#${uid(part, `px${i}-glow`)})`}
            opacity={num(lights[i].level)}
          />
        ) : null,
      )}
      {layout.spots.map((spot, i) => {
        const light = lights[i];
        const fill = light.level > 0 ? mix(LENS_OFF, light.hue, tint(light.level)) : LENS_OFF;
        return layout.shape === 'strip' ? (
          <rect
            key={i}
            x={num(spot.x - r)}
            y={num(spot.y - r)}
            width={num(2 * r)}
            height={num(2 * r)}
            rx={1}
            fill={fill}
            stroke={PACKAGE}
            strokeWidth={0.6}
          />
        ) : (
          <circle key={i} cx={spot.x} cy={spot.y} r={r} fill={fill} stroke={PACKAGE} strokeWidth={0.6} />
        );
      })}
      {ring ? (
        <Silk x={ring.cx} y={ring.cy + 2.5}>
          WS2812
        </Silk>
      ) : (
        <Silk x={w / 2} y={h - 24}>
          WS2812
        </Silk>
      )}
    </g>
  );
};
