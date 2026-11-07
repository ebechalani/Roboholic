/**
 * A number on its way into SVG markup: two decimals are plenty for a drawing
 * in pixels, and keep the attributes short and steady from frame to frame.
 */
export const num = (value: number): number => Math.round(value * 100) / 100;
