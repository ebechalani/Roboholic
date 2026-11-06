import type { PartView } from './types';
import { DcMotorView } from './modules/dc-motor';
import { DhtView } from './modules/dht';
import { LcdView } from './modules/lcd';
import { ServoView } from './modules/servo';
import { UltrasonicView } from './modules/ultrasonic';

/** Drawings of the "modules" part family, keyed by part type. */
export const MODULE_VIEWS: Record<string, PartView> = {
  servo: ServoView,
  'dc-motor': DcMotorView,
  ultrasonic: UltrasonicView,
  dht: DhtView,
  'lcd-i2c': LcdView,
};
