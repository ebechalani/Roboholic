/**
 * POST /api/compile - a sketch in, Intel HEX out (docs/ARDUINO_LAB.md section 9).
 *
 * One handler per function instance, so the rate limiter, the compile slots
 * and the unpacked toolchain are shared by every request the instance serves.
 */
import { createCompileHandler } from '../lib/service.js';

export default createCompileHandler();
