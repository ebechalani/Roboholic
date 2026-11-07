import * as Blockly from 'blockly';
import { describe, expect, it } from 'vitest';

describe('blockly headless smoke', () => {
  it('loads a workspace', () => {
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(
      { blocks: { languageVersion: 0, blocks: [{ type: 'controls_if', x: 0, y: 0 }] } },
      ws,
    );
    expect(ws.getAllBlocks(false).length).toBe(1);
    expect(typeof Blockly.fieldRegistry.register).toBe('function');
    expect(typeof Blockly.Events.disable).toBe('function');
    ws.dispose();
  });
});
