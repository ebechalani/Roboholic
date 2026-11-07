/**
 * Light Blockly theme in the platform's colours (white cards, page
 * background #F8FAFF, accent #2563EB), ported from the ZERO1 simulator's
 * theme. Built on Zelos so it suits the 'zelos' renderer.
 */
import * as Blockly from 'blockly';
import { BLOCK_COLOURS } from './blocks';

/** Hue (as used by classic Blockly categories) → hex colour. */
function hue(value: string): string {
  return Blockly.utils.colour.hueToHex(Number(value));
}

let theme: Blockly.Theme | null = null;

/** The theme handed to `Blockly.inject({ theme })`, made once. */
export function labTheme(): Blockly.Theme {
  if (theme) return theme;
  const colours = {
    logic: hue(BLOCK_COLOURS.logic),
    loops: hue(BLOCK_COLOURS.loops),
    math: hue(BLOCK_COLOURS.math),
    text: hue(BLOCK_COLOURS.text),
    variables: hue(BLOCK_COLOURS.variables),
    functions: hue(BLOCK_COLOURS.functions),
  };
  theme = Blockly.Theme.defineTheme('roboholic-lab', {
    name: 'roboholic-lab',
    base: Blockly.Themes.Zelos,
    blockStyles: {
      logic_blocks: { colourPrimary: colours.logic },
      loop_blocks: { colourPrimary: colours.loops },
      math_blocks: { colourPrimary: colours.math },
      text_blocks: { colourPrimary: colours.text },
      variable_blocks: { colourPrimary: colours.variables },
      variable_dynamic_blocks: { colourPrimary: colours.variables },
      procedure_blocks: { colourPrimary: colours.functions },
      hat_blocks: { colourPrimary: BLOCK_COLOURS.arduino, hat: 'cap' },
    },
    categoryStyles: {
      logic_category: { colour: colours.logic },
      loop_category: { colour: colours.loops },
      math_category: { colour: colours.math },
      text_category: { colour: colours.text },
      variable_category: { colour: colours.variables },
      procedure_category: { colour: colours.functions },
    },
    componentStyles: {
      workspaceBackgroundColour: '#F8FAFF',
      toolboxBackgroundColour: '#FFFFFF',
      toolboxForegroundColour: '#0F172A',
      flyoutBackgroundColour: '#EEF2F8',
      flyoutForegroundColour: '#0F172A',
      flyoutOpacity: 1,
      scrollbarColour: '#94A3B8',
      scrollbarOpacity: 0.6,
      insertionMarkerColour: '#0F172A',
      insertionMarkerOpacity: 0.25,
      markerColour: '#2563EB',
      cursorColour: '#2563EB',
      selectedGlowColour: '#2563EB',
      selectedGlowOpacity: 0.45,
      replacementGlowColour: '#2563EB',
      replacementGlowOpacity: 0.3,
    },
    fontStyle: {
      family: 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
      weight: '600',
      size: 12,
    },
    startHats: false,
  });
  return theme;
}

/** Colour of the faint grid dots on the workspace. */
export const GRID_COLOUR = '#DCE3EE';
