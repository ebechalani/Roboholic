import type { PartView } from './types';
import { BuzzerView } from './lights/buzzer';
import { LedView } from './lights/led';
import { NeoPixelView } from './lights/neopixel';
import { RelayView } from './lights/relay';
import { RgbLedView } from './lights/rgb-led';
import { SevenSegView } from './lights/seven-seg';

/** Drawings of the "lights" part family, keyed by part type. */
export const LIGHT_VIEWS: Record<string, PartView> = {
  led: LedView,
  'rgb-led': RgbLedView,
  neopixel: NeoPixelView,
  buzzer: BuzzerView,
  relay: RelayView,
  'seven-seg': SevenSegView,
};
