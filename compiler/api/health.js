/**
 * GET /api/health - whether this deployment can compile, and with which core
 * and libraries. Reads the bundle's manifest; never unpacks or compiles.
 */
import { createHealthHandler } from '../lib/service.js';

export default createHealthHandler();
