/**
 * Keyboard shortcuts of the lab screen, as a pure decision ("which command
 * does this key press mean?") so that it can be tested without a browser.
 */

/** A command a key press can stand for. */
export type Shortcut = 'undo' | 'redo' | 'toggleRun' | 'save';

/** The fields of a KeyboardEvent the decision needs. */
export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * The command a key press means, or null.
 *
 * - Ctrl/Cmd+Enter starts or stops the simulation, Ctrl/Cmd+S saves — from
 *   anywhere, the editor included.
 * - Ctrl/Cmd+Z undoes and Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y redoes a circuit
 *   edit, but only when the student is not typing: a text field and the code
 *   editor have an undo of their own.
 */
export function shortcutFor(press: KeyPress, typing: boolean): Shortcut | null {
  if (!(press.ctrlKey || press.metaKey) || press.altKey) return null;
  const key = press.key.length === 1 ? press.key.toLowerCase() : press.key;
  if (key === 'Enter') return press.shiftKey ? null : 'toggleRun';
  if (key === 's') return press.shiftKey ? null : 'save';
  if (typing) return null;
  if (key === 'z') return press.shiftKey ? 'redo' : 'undo';
  if (key === 'y') return press.shiftKey ? null : 'redo';
  return null;
}

/**
 * True when the element is somewhere with an undo of its own: a form field,
 * editable text, the code editor or the blocks workspace.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return target.closest('.cm-editor, [contenteditable="true"], [role="textbox"], .injectionDiv, .blocklyWidgetDiv') !== null;
}
