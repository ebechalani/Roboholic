'use client';

/**
 * The sketch editor: CodeMirror 6 set up for Arduino C++, as a controlled
 * React component. Ported from the ZERO1 simulator's `ui/editor.ts`.
 *
 * The parent owns the sketch (`value`); the editor owns the cursor, the scroll
 * position and the undo history. The document is only touched from outside
 * when `value` really differs from what the editor holds, so typing is never
 * interrupted by the parent echoing a keystroke back.
 *
 * Layout: the editor fills the box its parent gives it and scrolls inside it.
 * Give it a height through `className` (`flex-1 min-h-0`, `h-full`, …).
 */
import { useEffect, useRef } from 'react';
import { Lock } from 'lucide-react';
import { basicSetup } from 'codemirror';
import { EditorView, keymap } from '@codemirror/view';
import { Compartment, EditorState } from '@codemirror/state';
import type { Extension, Text } from '@codemirror/state';
import { cpp } from '@codemirror/lang-cpp';
import { indentUnit } from '@codemirror/language';
import { indentWithTab } from '@codemirror/commands';
import { diagnosticCount, lintGutter, setDiagnostics } from '@codemirror/lint';
import type { Diagnostic as CmDiagnostic } from '@codemirror/lint';
import type { Diagnostic } from '@/lib/arduino-lab/engine/types';
import type { CodeEditorProps } from './types';

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested in tests/arduino-lab/ui-panels.test.tsx)
// ---------------------------------------------------------------------------

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

/** A whole number, or `fallback` when the input is missing or not a finite number. */
function whole(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
}

/**
 * Document position of a 1-based line and column. Anything out of range is
 * clamped: a line past the end lands on the last line, a column past the end
 * of its line lands on the end of that line. (The sketch may have changed
 * since the line and column were worked out.)
 */
export function positionAt(doc: Text, line: number, column?: number): number {
  const target = doc.line(clamp(whole(line, 1), 1, doc.lines));
  return clamp(target.from + whole(column, 1) - 1, target.from, target.to);
}

/**
 * The stretch of text to underline for a problem reported at a 1-based line
 * and column: the word at that place, otherwise the rest of the line. When
 * there is nothing at or after the column, the last character of the line is
 * marked instead; only an empty line gives an empty range.
 */
export function diagnosticRange(doc: Text, line: number, column?: number): { from: number; to: number } {
  const target = doc.line(clamp(whole(line, 1), 1, doc.lines));
  const text = doc.sliceString(target.from, target.to);
  const end = text.trimEnd().length;
  if (end === 0) return { from: target.from, to: target.to };

  let start = positionAt(doc, line, column) - target.from;
  while (start < end && /\s/.test(text.charAt(start))) start++;
  if (start >= end) return { from: target.from + end - 1, to: target.from + end };

  const word = /^[A-Za-z0-9_]+/.exec(text.slice(start, end));
  return { from: target.from + start, to: target.from + (word ? start + word[0].length : end) };
}

/** Convert the simulator's diagnostics into CodeMirror's, in document order, every range inside `doc`. */
export function toCmDiagnostics(doc: Text, diagnostics: readonly Diagnostic[]): CmDiagnostic[] {
  return diagnostics
    .map((d) => ({ ...diagnosticRange(doc, d.line, d.column), severity: d.severity, message: d.message }))
    .sort((a, b) => a.from - b.from || a.to - b.to);
}

/** What to do to the editor's document when the `value` prop changes. */
export type DocumentUpdate =
  /** Leave the document alone. `inSync` is false when `value` is only an older echo of the student's typing. */
  | { kind: 'keep'; inSync: boolean }
  /** Replace just the part that differs, so the cursor, the scroll position and undo survive. */
  | { kind: 'patch'; from: number; to: number; insert: string }
  /** A different sketch altogether: start again at the top with a clean undo history. */
  | { kind: 'reset'; doc: string };

/** CodeMirror keeps every line break as "\n"; compare like with like. */
function normalizeNewlines(text: string): string {
  return text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text;
}

/**
 * Decide whether (and how) the editor's document must change to show `value`.
 *
 * - `value` is what the editor already holds: nothing to do.
 * - `value` is one of `pendingEchoes` (text the editor reported through
 *   `onChange` that the parent is only now handing back, while the student
 *   has typed on): nothing to do — replacing would eat their newest keystrokes.
 * - otherwise the parent changed the sketch. If the two texts share most of
 *   their start and end it is an edit, and only the middle is replaced;
 *   if they share little, it is another sketch and the document is reset.
 */
export function planDocumentUpdate(
  value: string,
  editorText: string,
  pendingEchoes: readonly string[] = [],
): DocumentUpdate {
  const next = normalizeNewlines(value);
  if (next === editorText) return { kind: 'keep', inSync: true };
  if (pendingEchoes.includes(next)) return { kind: 'keep', inSync: false };

  const shorter = Math.min(next.length, editorText.length);
  let prefix = 0;
  while (prefix < shorter && next.charCodeAt(prefix) === editorText.charCodeAt(prefix)) prefix++;
  let suffix = 0;
  while (
    suffix < shorter - prefix &&
    next.charCodeAt(next.length - 1 - suffix) === editorText.charCodeAt(editorText.length - 1 - suffix)
  ) {
    suffix++;
  }

  if ((prefix + suffix) * 2 < Math.max(next.length, editorText.length)) return { kind: 'reset', doc: next };
  return {
    kind: 'patch',
    from: prefix,
    to: editorText.length - suffix,
    insert: next.slice(prefix, next.length - suffix),
  };
}

// ---------------------------------------------------------------------------
// Editor configuration
// ---------------------------------------------------------------------------

const BLUE = '#2563EB';
const MONO = 'ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, "Liberation Mono", "Courier New", monospace';

/** Light theme in the platform's colours: white paper, the app's blue for the active line number and the selection. */
const labTheme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', color: '#0F172A', backgroundColor: '#FFFFFF' },
  '&.cm-focused': { outline: '2px solid rgba(37, 99, 235, 0.35)', outlineOffset: '-2px' },
  // scrollBehavior: the app's stylesheet makes every scroll smooth (`* { scroll-behavior: smooth }`);
  // CodeMirror positions its scroller itself and must not be animated.
  '.cm-scroller': { overflow: 'auto', scrollBehavior: 'auto', fontFamily: MONO, lineHeight: '1.6' },
  '.cm-content': { caretColor: BLUE, padding: '8px 0' },
  '.cm-gutters': { backgroundColor: '#F8FAFF', color: '#94A3B8', borderRight: '1px solid #E2E8F0' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 10px', minWidth: '30px' },
  '.cm-activeLine': { backgroundColor: 'rgba(37, 99, 235, 0.06)' },
  '.cm-activeLineGutter': { backgroundColor: '#DBEAFE', color: BLUE, fontWeight: '700' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: BLUE, borderLeftWidth: '2px' },
  '.cm-selectionBackground': { backgroundColor: 'rgba(37, 99, 235, 0.16)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: 'rgba(37, 99, 235, 0.26)',
  },
  '.cm-selectionMatch': { backgroundColor: 'rgba(37, 99, 235, 0.12)' },
  '&.cm-focused .cm-matchingBracket': {
    backgroundColor: 'rgba(37, 99, 235, 0.16)',
    outline: '1px solid rgba(37, 99, 235, 0.45)',
  },
  '.cm-tooltip': {
    border: '1px solid #E2E8F0',
    borderRadius: '8px',
    backgroundColor: '#FFFFFF',
    boxShadow: '0 6px 20px rgba(15, 32, 68, 0.12)',
    overflow: 'hidden',
  },
  '.cm-diagnostic': { padding: '6px 10px', fontSize: '12.5px' },
});

/**
 * Everything the editor is made of except what belongs to one mounted editor
 * (the change listener and the read-only switch): C++ highlighting, line
 * numbers, bracket matching and closing, undo history, Ctrl/Cmd+/ to comment
 * (all from `basicSetup`), Tab to indent by two spaces, the lint gutter and
 * the theme.
 */
export function sketchExtensions(): Extension[] {
  return [
    // Before basicSetup so Tab indents instead of leaving the editor.
    // (Escape then Tab still moves the focus on, for keyboard users.)
    keymap.of([indentWithTab]),
    basicSetup,
    cpp(),
    indentUnit.of('  '),
    EditorState.tabSize.of(2),
    lintGutter(),
    labTheme,
    EditorView.contentAttributes.of({ 'aria-label': 'Arduino code', spellcheck: 'false' }),
  ];
}

/** Lets `readOnly` change without recreating the editor. Shared: a compartment is only a key. */
const readOnlyCompartment = new Compartment();

/** Read-only: no typing, but the code can still be focused, selected and copied. */
function readOnlyExtension(readOnly: boolean): Extension {
  return readOnly
    ? [
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.contentAttributes.of({ tabindex: '0', 'aria-readonly': 'true' }),
      ]
    : [];
}

function createEditorState(doc: string, readOnly: boolean, onDocChange: (text: string) => void): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      sketchExtensions(),
      readOnlyCompartment.of(readOnlyExtension(readOnly)),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) onDocChange(update.state.doc.toString());
      }),
    ],
  });
}

function showDiagnostics(view: EditorView, diagnostics: readonly Diagnostic[]): void {
  // Nothing shown and nothing to show: skip the transaction (a parent that
  // passes a fresh empty array on every render would otherwise cause one per keystroke).
  if (diagnostics.length === 0 && diagnosticCount(view.state) === 0) return;
  view.dispatch(setDiagnostics(view.state, toCmDiagnostics(view.state.doc, diagnostics)));
}

/** How many reported-but-not-yet-echoed texts are remembered. In practice there is one at most. */
const MAX_PENDING_ECHOES = 16;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * The C++ editor of the Arduino Lab. Controlled through `value` / `onChange`;
 * underlines `diagnostics`; jumps to `reveal` once each time its `nonce`
 * changes (and once when the editor appears with a `reveal` already set).
 */
export default function CodeEditor({
  value,
  onChange,
  readOnly = false,
  diagnostics,
  reveal,
  className,
}: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);

  // The latest props, for code that runs outside React's render (CodeMirror callbacks, effects that must not re-run).
  const latest = useRef({ value, onChange, readOnly, diagnostics });
  latest.current = { value, onChange, readOnly, diagnostics };

  /** True while the document is being changed from the `value` prop: such changes are not reported back. */
  const applyingValue = useRef(false);
  /** Texts reported through onChange that the parent has not handed back yet. */
  const pendingEchoes = useRef<string[]>([]);

  /** A change made in the editor (typing, paste, undo): tell the parent. Stable; reads only refs. */
  const reportChange = useRef((text: string): void => {
    if (applyingValue.current) return;
    const echoes = pendingEchoes.current;
    echoes.push(text);
    if (echoes.length > MAX_PENDING_ECHOES) echoes.shift();
    latest.current.onChange(text);
  }).current;

  // Create the editor once; destroy it when the component goes away.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    pendingEchoes.current = [];
    const view = new EditorView({
      parent: host,
      state: createEditorState(latest.current.value, latest.current.readOnly, reportChange),
    });
    viewRef.current = view;
    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, [reportChange]);

  // Controlled value: touch the document only when the parent holds a different sketch.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const plan = planDocumentUpdate(value, view.state.doc.toString(), pendingEchoes.current);
    if (plan.kind === 'keep') {
      if (plan.inSync) pendingEchoes.current = [];
      return;
    }
    pendingEchoes.current = [];
    applyingValue.current = true;
    try {
      if (plan.kind === 'patch') {
        // The selection is carried across the change by CodeMirror itself.
        view.dispatch({ changes: { from: plan.from, to: plan.to, insert: plan.insert } });
      } else {
        view.setState(createEditorState(plan.doc, latest.current.readOnly, reportChange));
        view.scrollDOM.scrollTop = 0;
        view.scrollDOM.scrollLeft = 0;
        showDiagnostics(view, latest.current.diagnostics);
      }
    } finally {
      applyingValue.current = false;
    }
  }, [value, reportChange]);

  // Read-only on and off, without recreating the editor.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || view.state.readOnly === readOnly) return;
    view.dispatch({ effects: readOnlyCompartment.reconfigure(readOnlyExtension(readOnly)) });
  }, [readOnly]);

  // Underlines and gutter marks.
  useEffect(() => {
    const view = viewRef.current;
    if (view) showDiagnostics(view, diagnostics);
  }, [diagnostics]);

  // Jump to a line: once per nonce. Declared after the value effect, so a jump
  // that arrives together with a new sketch lands in the new sketch.
  const revealNonce = reveal ? reveal.nonce : null;
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !reveal) return;
    const position = positionAt(view.state.doc, reveal.line, reveal.column);
    view.dispatch({
      selection: { anchor: position },
      effects: EditorView.scrollIntoView(position, { y: 'center' }),
    });
    view.focus();
    // Only the nonce decides when to jump again; `reveal` itself may be a new object on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealNonce]);

  return (
    <div className={`flex min-h-0 min-w-0 flex-col bg-white ${className ?? ''}`}>
      <div className="relative min-h-0 flex-1">
        <div ref={hostRef} className="absolute inset-0" data-code-editor="" />
        {readOnly && (
          <span className="pointer-events-none absolute right-4 top-2 z-10 inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white/90 px-2 py-0.5 text-[11px] font-bold text-gray-500 shadow-sm">
            <Lock size={11} aria-hidden="true" />
            Read only
          </span>
        )}
      </div>
    </div>
  );
}
