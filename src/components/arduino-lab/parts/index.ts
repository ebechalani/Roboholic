import type { PartView } from './types';
import { LIGHT_VIEWS } from './lights';
import { INPUT_VIEWS } from './inputs';
import { MODULE_VIEWS } from './modules';

export type { PartView, PartViewProps } from './types';

/** The drawing of every part type. A type without one is drawn as a plain labelled box by the canvas. */
export const PART_VIEWS: Record<string, PartView> = { ...LIGHT_VIEWS, ...INPUT_VIEWS, ...MODULE_VIEWS };
