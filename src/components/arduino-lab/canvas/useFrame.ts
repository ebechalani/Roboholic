'use client';

import { useSyncExternalStore } from 'react';
import type { FrameClock } from './interaction';

/**
 * Re-render the calling component every time the frame clock ticks, and
 * return the frame number. Only components that draw live simulation state
 * use this; everything else on the canvas stays out of the 60 fps path.
 */
export function useFrame(clock: FrameClock): number {
  return useSyncExternalStore(clock.subscribe, clock.frame, clock.frame);
}
