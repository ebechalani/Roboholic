/**
 * The code-side panels of the Arduino Lab: the pure helpers behind the editor,
 * the Serial Monitor, the Console and the Wiring list, and what each panel
 * renders (static markup — there is no DOM here, so effects, scrolling and
 * clicks are not exercised; those need a browser).
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { EditorState, Text } from '@codemirror/state';
import { indentMore, toggleComment } from '@codemirror/commands';
import { diagnosticCount, forEachDiagnostic, setDiagnostics } from '@codemirror/lint';
import type { ConsoleMessage, Diagnostic } from '@/lib/arduino-lab/engine/types';
import type { CircuitIssue } from '@/lib/arduino-lab/circuit/types';
import CodeEditor, {
  diagnosticRange,
  planDocumentUpdate,
  positionAt,
  sketchExtensions,
  toCmDiagnostics,
} from '@/components/arduino-lab/CodeEditor';
import SerialMonitor, {
  LINE_ENDINGS,
  applyLineEnding,
  baudLabel,
  displayText,
  isAtBottom,
  staysAtBottom,
} from '@/components/arduino-lab/SerialMonitor';
import ConsolePanel, { consoleSummary } from '@/components/arduino-lab/ConsolePanel';
import IssuesPanel, { groupIssues } from '@/components/arduino-lab/IssuesPanel';

const noop = (): void => {};

/** The markup of each list row (<li>) in `html`, in order. */
function rowsOf(html: string): string[] {
  return html.split(/<li(?=[ >])/).slice(1);
}

/** How many times `needle` occurs in `haystack`. */
function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

const SKETCH = ['void setup() {', '  pinMode(13, OUTPUT);', '}', '', 'void loop() {', '  digitalWrite(13, HIGH)', '}'].join(
  '\n',
);
const DOC = Text.of(SKETCH.split('\n'));
/** Offset of the start of a 1-based line of SKETCH. */
const lineStart = (line: number): number => DOC.line(line).from;

// ---------------------------------------------------------------------------
// Code editor
// ---------------------------------------------------------------------------

describe('CodeEditor: line and column to document position', () => {
  it('finds the position of a line and column', () => {
    expect(positionAt(DOC, 1, 1)).toBe(0);
    expect(positionAt(DOC, 2, 3)).toBe(lineStart(2) + 2);
    expect(SKETCH.slice(positionAt(DOC, 2, 3))).toMatch(/^pinMode/);
    expect(positionAt(DOC, 5)).toBe(lineStart(5));
  });

  it('clamps a line outside the document to the first or the last line', () => {
    expect(positionAt(DOC, 0, 1)).toBe(0);
    expect(positionAt(DOC, -7, 4)).toBe(3);
    expect(positionAt(DOC, 99, 1)).toBe(lineStart(7));
    expect(positionAt(DOC, 99, 99)).toBe(SKETCH.length);
  });

  it('clamps a column outside its line to the ends of that line', () => {
    expect(positionAt(DOC, 3, 50)).toBe(DOC.line(3).to);
    expect(positionAt(DOC, 2, 0)).toBe(lineStart(2));
    expect(positionAt(DOC, 2, -3)).toBe(lineStart(2));
    expect(positionAt(DOC, 4, 9)).toBe(lineStart(4)); // an empty line
  });

  it('survives numbers that are not usable', () => {
    expect(positionAt(DOC, Number.NaN, Number.NaN)).toBe(0);
    expect(positionAt(DOC, Number.POSITIVE_INFINITY, 1)).toBe(0);
    expect(positionAt(DOC, 2.9, 3.7)).toBe(lineStart(2) + 2);
  });

  it('works on an empty document', () => {
    const empty = Text.of(['']);
    expect(positionAt(empty, 1, 1)).toBe(0);
    expect(positionAt(empty, 12, 40)).toBe(0);
    expect(diagnosticRange(empty, 3, 3)).toEqual({ from: 0, to: 0 });
    expect(toCmDiagnostics(empty, [{ line: 5, column: 2, message: 'm', severity: 'error' }])).toEqual([
      { from: 0, to: 0, severity: 'error', message: 'm' },
    ]);
  });
});

describe('CodeEditor: what a diagnostic underlines', () => {
  const underlined = (line: number, column?: number): string => {
    const { from, to } = diagnosticRange(DOC, line, column);
    return SKETCH.slice(from, to);
  };

  it('underlines the word at the position', () => {
    expect(underlined(2, 3)).toBe('pinMode');
    expect(underlined(6, 16)).toBe('13');
  });

  it('skips the indentation in front of the code', () => {
    expect(underlined(2, 1)).toBe('pinMode');
  });

  it('underlines the rest of the line when the position is not on a word', () => {
    expect(underlined(2, 10)).toBe('(13, OUTPUT);');
  });

  it('marks the last character when the column is at or past the end of the line', () => {
    expect(underlined(6, 25)).toBe(')');
    expect(underlined(6, 400)).toBe(')');
  });

  it('gives an empty range on an empty line', () => {
    expect(diagnosticRange(DOC, 4, 1)).toEqual({ from: lineStart(4), to: lineStart(4) });
  });

  it('keeps every range inside the document, whatever line and column say', () => {
    const wild: Diagnostic[] = [
      { line: 400, column: 1, message: 'past the end', severity: 'error' },
      { line: 0, column: 0, message: 'before the start', severity: 'warning' },
      { line: -3, column: 9999, message: 'nowhere', severity: 'error' },
      { line: Number.NaN, column: Number.NaN, message: 'not a number', severity: 'warning' },
    ];
    for (const d of toCmDiagnostics(DOC, wild)) {
      expect(d.from).toBeGreaterThanOrEqual(0);
      expect(d.to).toBeGreaterThanOrEqual(d.from);
      expect(d.to).toBeLessThanOrEqual(DOC.length);
    }
  });

  it('converts to CodeMirror diagnostics in document order, keeping severity and message', () => {
    const converted = toCmDiagnostics(DOC, [
      { line: 6, column: 3, message: 'second', severity: 'warning' },
      { line: 2, column: 3, message: 'first', severity: 'error' },
    ]);
    expect(converted).toEqual([
      { from: lineStart(2) + 2, to: lineStart(2) + 9, severity: 'error', message: 'first' },
      { from: lineStart(6) + 2, to: lineStart(6) + 14, severity: 'warning', message: 'second' },
    ]);
  });

  it('is accepted by the lint extension, even when computed for an older, longer sketch', () => {
    const state = EditorState.create({ doc: 'int x;\n', extensions: sketchExtensions() });
    const stale: Diagnostic[] = [
      { line: 1, column: 5, message: 'here', severity: 'error' },
      { line: 40, column: 12, message: 'gone', severity: 'warning' },
    ];
    const next = state.update(setDiagnostics(state, toCmDiagnostics(state.doc, stale))).state;
    expect(diagnosticCount(next)).toBe(2);
    const seen: string[] = [];
    forEachDiagnostic(next, (d, from, to) => {
      seen.push(`${d.severity}:${d.message}:${from}-${to}`);
    });
    expect(seen).toEqual(['error:here:4-5', 'warning:gone:7-7']);
  });
});

describe('CodeEditor: should the document be replaced', () => {
  it('leaves the editor alone when it already shows the value', () => {
    expect(planDocumentUpdate(SKETCH, SKETCH)).toEqual({ kind: 'keep', inSync: true });
    expect(planDocumentUpdate('', '')).toEqual({ kind: 'keep', inSync: true });
  });

  it('does not see Windows line endings as a difference', () => {
    expect(planDocumentUpdate('a\r\nb\rc\n', 'a\nb\nc\n')).toEqual({ kind: 'keep', inSync: true });
  });

  it('leaves the editor alone when the value is an older echo of the typing', () => {
    const typed = ['int', 'int ', 'int x'];
    expect(planDocumentUpdate('int', 'int x', typed)).toEqual({ kind: 'keep', inSync: false });
    expect(planDocumentUpdate('int x', 'int x', typed)).toEqual({ kind: 'keep', inSync: true });
  });

  it('replaces only the part that differs when the parent edits the sketch', () => {
    const next = SKETCH.replace('13, OUTPUT', '12, OUTPUT');
    const plan = planDocumentUpdate(next, SKETCH);
    expect(plan).toEqual({ kind: 'patch', from: lineStart(2) + 11, to: lineStart(2) + 12, insert: '2' });
  });

  it('handles text added or removed where the two sides overlap', () => {
    for (const [from, to] of [
      ['aaaa', 'aaaaa'],
      ['aaaaa', 'aaaa'],
      ['abcabc', 'abcabcabc'],
      ['x = 1;\nx = 1;\n', 'x = 1;\n'],
    ]) {
      const plan = planDocumentUpdate(to, from);
      expect(plan.kind).toBe('patch');
      if (plan.kind !== 'patch') continue;
      expect(plan.to).toBeGreaterThanOrEqual(plan.from);
      expect(from.slice(0, plan.from) + plan.insert + from.slice(plan.to)).toBe(to);
    }
  });

  it('a patch gives exactly the new text and keeps the cursor where the student left it', () => {
    const cursor = lineStart(6) + 4; // inside loop(), after the edit
    const state = EditorState.create({ doc: SKETCH, selection: { anchor: cursor } });
    const next = SKETCH.replace('pinMode(13, OUTPUT);', 'pinMode(13, OUTPUT);\n  Serial.begin(9600);');
    const plan = planDocumentUpdate(next, SKETCH);
    expect(plan.kind).toBe('patch');
    if (plan.kind !== 'patch') return;
    const after = state.update({ changes: { from: plan.from, to: plan.to, insert: plan.insert } }).state;
    expect(after.doc.toString()).toBe(next);
    const moved = after.selection.main.head;
    expect(moved).toBe(cursor + '\n  Serial.begin(9600);'.length);
    expect(next.slice(moved - 4, moved + 8)).toBe(SKETCH.slice(cursor - 4, cursor + 8));
  });

  it('starts afresh when the value is a different sketch', () => {
    const other = '#include <Servo.h>\nServo arm;\nvoid setup() { arm.attach(9); }\nvoid loop() { arm.write(90); }\n';
    expect(planDocumentUpdate(other, SKETCH)).toEqual({ kind: 'reset', doc: other });
    expect(planDocumentUpdate(SKETCH, '')).toEqual({ kind: 'reset', doc: SKETCH });
    expect(planDocumentUpdate('a\r\nb', 'zzzzzzzz')).toEqual({ kind: 'reset', doc: 'a\nb' });
  });

  it('a value that is neither the text nor an echo is applied, not ignored', () => {
    expect(planDocumentUpdate('int y', 'int x', ['int', 'int x']).kind).toBe('patch');
  });
});

describe('CodeEditor: editor set-up', () => {
  const stateOf = (doc: string, anchor = 0): EditorState =>
    EditorState.create({ doc, selection: { anchor }, extensions: sketchExtensions() });

  /** Run a CodeMirror command against a state and return the resulting text. */
  const run = (
    command: (target: { state: EditorState; dispatch: (tr: { state: EditorState }) => void }) => boolean,
    state: EditorState,
  ): string => {
    let result = state;
    command({ state, dispatch: (tr) => (result = tr.state) });
    return result.doc.toString();
  };

  it('indents by two spaces', () => {
    expect(run(indentMore, stateOf('x = 1;'))).toBe('  x = 1;');
    expect(stateOf('').tabSize).toBe(2);
  });

  it('comments a line out the C++ way', () => {
    expect(run(toggleComment, stateOf('x = 1;'))).toBe('// x = 1;');
    expect(run(toggleComment, stateOf('// x = 1;'))).toBe('x = 1;');
  });

  it('is editable unless told otherwise', () => {
    expect(stateOf('').readOnly).toBe(false);
  });
});

describe('CodeEditor: rendering', () => {
  it('renders a box that takes the className it is given', () => {
    const html = renderToStaticMarkup(
      <CodeEditor value={SKETCH} onChange={noop} diagnostics={[]} className="h-full flex-1" />,
    );
    expect(html).toContain('h-full flex-1');
    expect(html).toContain('data-code-editor');
    expect(html).not.toContain('Read only');
  });

  it('says so when it is read-only', () => {
    const html = renderToStaticMarkup(<CodeEditor value={SKETCH} onChange={noop} diagnostics={[]} readOnly />);
    expect(html).toContain('Read only');
  });
});

// ---------------------------------------------------------------------------
// Serial monitor
// ---------------------------------------------------------------------------

describe('SerialMonitor: helpers', () => {
  it('appends the chosen line ending to what is sent', () => {
    expect(applyLineEnding('hello', 'newline')).toBe('hello\n');
    expect(applyLineEnding('hello', 'none')).toBe('hello');
    expect(applyLineEnding('', 'newline')).toBe('\n');
    expect(applyLineEnding('', 'none')).toBe('');
    for (const option of LINE_ENDINGS) expect(applyLineEnding('x', option.value)).toBe(`x${option.suffix}`);
  });

  it('offers New line (the default, listed first) and No line ending', () => {
    expect(LINE_ENDINGS.map((o) => o.label)).toEqual(['New line', 'No line ending']);
    expect(LINE_ENDINGS[0].value).toBe('newline');
  });

  it('labels the baud rate', () => {
    expect(baudLabel(9600)).toBe('9600 baud');
    expect(baudLabel(115200)).toBe('115200 baud');
    expect(baudLabel(null)).toBe('no Serial.begin');
  });

  it('hides carriage returns', () => {
    expect(displayText('a\r\nb\r\n')).toBe('a\nb\n');
    expect(displayText('plain\n')).toBe('plain\n');
    expect(displayText('')).toBe('');
  });

  it('knows when the output is scrolled to the bottom', () => {
    expect(isAtBottom(800, 1000, 200)).toBe(true); // exactly at the end
    expect(isAtBottom(795, 1000, 200)).toBe(true); // a few pixels short still counts
    expect(isAtBottom(700, 1000, 200)).toBe(false); // scrolled up
    expect(isAtBottom(0, 150, 200)).toBe(true); // everything fits
    expect(isAtBottom(799.5, 1000, 200, 0)).toBe(false);
    expect(isAtBottom(780, 1000, 200, 20)).toBe(true);
  });

  it('keeps following at the bottom and stops as soon as the student scrolls up', () => {
    // (previousTop, scrollTop, scrollHeight, clientHeight)
    expect(staysAtBottom(800, 800, 1000, 200)).toBe(true); // our own scroll to the end
    expect(staysAtBottom(300, 800, 1000, 200)).toBe(true); // scrolled back down to the end
    expect(staysAtBottom(300, 795, 1000, 200)).toBe(true); // ... or nearly
    expect(staysAtBottom(800, 500, 1000, 200)).toBe(false); // scrolled up
    expect(staysAtBottom(800, 797, 1000, 200)).toBe(false); // a slow drag upwards: 3 px is enough
    expect(staysAtBottom(300, 500, 1000, 200)).toBe(false); // moving down, but not there yet
    // The output got shorter and the browser pulled the position in: still at the end.
    expect(staysAtBottom(800, 400, 600, 200)).toBe(true);
    expect(staysAtBottom(800, 0, 150, 200)).toBe(true);
  });

  it('applies the same rule on screens with fractional scroll positions', () => {
    expect(staysAtBottom(799.6, 799.6, 1000, 200)).toBe(true);
    expect(staysAtBottom(799.6, 799.4, 1000, 200)).toBe(true); // jitter, not a scroll
    expect(staysAtBottom(799.6, 797.2, 1000, 200)).toBe(false);
  });
});

describe('SerialMonitor: rendering', () => {
  const render = (props: Partial<Parameters<typeof SerialMonitor>[0]> = {}): string =>
    renderToStaticMarkup(
      <SerialMonitor
        text=""
        baud={9600}
        canSend
        onSend={noop}
        onClear={noop}
        source="simulator"
        {...props}
      />,
    );

  it('shows the baud rate, or that the sketch has no Serial.begin', () => {
    expect(render({ baud: 9600 })).toContain('9600 baud');
    expect(render({ baud: 115200 })).toContain('115200 baud');
    const none = render({ baud: null });
    expect(none).toContain('no Serial.begin');
    expect(none).not.toContain(' baud<');
  });

  it('shows where the text comes from', () => {
    expect(render({ source: 'simulator' })).toContain('Simulator');
    expect(render({ source: 'simulator' })).not.toContain('Your board');
    expect(render({ source: 'board' })).toContain('Your board');
  });

  it('explains what to do while nothing has been printed', () => {
    const html = render({ text: '' });
    expect(html).toContain('Nothing printed yet.');
    expect(html).toContain('Serial.println(&quot;Hello&quot;);');
    expect(html).not.toContain('<pre');
    expect(render({ text: '', source: 'board' })).toContain('Nothing received yet.');
  });

  it('puts all the output in one <pre>, with no element per line', () => {
    const lines = Array.from({ length: 3000 }, (_, i) => `reading ${i}`);
    const html = render({ text: lines.join('\r\n') + '\r\n' });
    expect(count(html, '<pre')).toBe(1);
    const pre = /<pre[^>]*>([\s\S]*)<\/pre>/.exec(html);
    expect(pre).not.toBeNull();
    expect(pre![1]).toBe(lines.join('\n') + '\n');
    expect(pre![1]).not.toContain('<');
    expect(html).not.toContain('Nothing printed yet.');
  });

  it('shows printed text as text, never as markup', () => {
    const html = render({ text: '<b>bold</b> & more' });
    expect(html).toContain('&lt;b&gt;bold&lt;/b&gt; &amp; more');
    expect(html).not.toContain('<b>');
  });

  it('has a labelled input, a labelled line-ending choice, Send, Autoscroll and Clear', () => {
    const html = render();
    const input = /<input[^>]*type="text"[^>]*>/.exec(html)?.[0] ?? '';
    const inputId = /\sid="([^"]+)"/.exec(input)?.[1];
    expect(inputId).toBeTruthy();
    expect(html).toContain(`<label for="${inputId}" class="sr-only">Text to send</label>`);

    const select = /<select[^>]*>/.exec(html)?.[0] ?? '';
    const selectId = /\sid="([^"]+)"/.exec(select)?.[1];
    expect(selectId).toBeTruthy();
    expect(selectId).not.toBe(inputId);
    expect(html).toContain(`<label for="${selectId}" class="sr-only">Line ending</label>`);
    expect(html).toMatch(/<option value="newline" selected="">New line<\/option>/);
    expect(html).toMatch(/<option value="none">No line ending<\/option>/);

    expect(html).toMatch(/<button type="submit"[^>]*>.*Send<\/button>/);
    expect(html).toMatch(/<input type="checkbox"[^>]*checked=""[^>]*\/>Autoscroll<\/label>/);
    expect(html).toMatch(/<button type="button"[^>]*aria-label="Clear the serial output"[^>]*>.*Clear<\/button>/);
    expect(html).toContain('role="log"');
    expect(html).toContain('aria-label="Serial output"');
  });

  it('lets the student type and send while a sketch is running', () => {
    const html = render({ canSend: true });
    const input = /<input[^>]*type="text"[^>]*>/.exec(html)?.[0] ?? '';
    const send = /<button type="submit"[^>]*>/.exec(html)?.[0] ?? '';
    expect(input).not.toContain('disabled=""');
    expect(input).toContain('placeholder="Type a message and press Enter"');
    expect(send).not.toContain('disabled=""');
    expect(html).not.toContain('Start the simulation');
  });

  it('disables the input and says why when nothing can be sent', () => {
    const html = render({ canSend: false });
    const input = /<input[^>]*type="text"[^>]*>/.exec(html)?.[0] ?? '';
    const send = /<button type="submit"[^>]*>/.exec(html)?.[0] ?? '';
    expect(input).toContain('disabled=""');
    expect(send).toContain('disabled=""');
    expect(html).toContain('Start the simulation to send text to your sketch.');
    // The hint is tied to the input for screen readers.
    const hintId = /aria-describedby="([^"]+)"/.exec(input)?.[1];
    expect(hintId).toBeTruthy();
    expect(html).toContain(`<p id="${hintId}"`);

    expect(render({ canSend: false, source: 'board' })).toContain('Connect your board to send text to it.');
  });

  it('takes the className it is given', () => {
    expect(render({ className: 'h-full my-panel' })).toContain('h-full my-panel');
  });
});

// ---------------------------------------------------------------------------
// Console
// ---------------------------------------------------------------------------

describe('ConsolePanel', () => {
  const MESSAGES: ConsoleMessage[] = [
    { level: 'info', text: 'Sketch started.' },
    { level: 'warn', text: 'Pin 3 was never set as an output.', line: 12 },
    { level: 'error', text: "'ledPin' is not defined.", line: 4 },
    { level: 'error', text: 'The sketch stopped.' },
  ];
  const render = (messages: readonly ConsoleMessage[], className?: string): string =>
    renderToStaticMarkup(<ConsolePanel messages={messages} onJump={noop} onClear={noop} className={className} />);

  it('sums the list up', () => {
    expect(consoleSummary([])).toBe('No messages');
    expect(consoleSummary([MESSAGES[0]])).toBe('1 message');
    expect(consoleSummary(MESSAGES)).toBe('4 messages · 2 errors · 1 warning');
    expect(consoleSummary([MESSAGES[1], MESSAGES[1]])).toBe('2 messages · 2 warnings');
  });

  it('shows a friendly empty state and a Clear that has nothing to do', () => {
    const html = render([]);
    expect(html).toContain('No messages yet.');
    expect(rowsOf(html)).toEqual([]);
    expect(/<button[^>]*aria-label="Clear the console"[^>]*>/.exec(html)?.[0]).toContain('disabled=""');
  });

  it('shows one row per message, in order, with its level', () => {
    const html = render(MESSAGES);
    expect(rowsOf(html)).toHaveLength(4);
    expect([...html.matchAll(/data-level="(\w+)"/g)].map((m) => m[1])).toEqual(['info', 'warn', 'error', 'error']);
    // The level is said in words too, not only shown by colour.
    expect(count(html, '<span class="sr-only">Info: </span>')).toBe(1);
    expect(count(html, '<span class="sr-only">Warning: </span>')).toBe(1);
    expect(count(html, '<span class="sr-only">Error: </span>')).toBe(2);
    expect(count(html, '<svg')).toBeGreaterThanOrEqual(4);
    expect(html.indexOf('Sketch started.')).toBeLessThan(html.indexOf('Pin 3 was never'));
    expect(html.indexOf('Pin 3 was never')).toBeLessThan(html.indexOf('is not defined.'));
    expect(html).toContain('&#x27;ledPin&#x27; is not defined.');
    expect(/<button[^>]*aria-label="Clear the console"[^>]*>/.exec(html)?.[0]).not.toContain('disabled=""');
  });

  it('colours the levels grey, amber and red', () => {
    const rows = rowsOf(render(MESSAGES));
    expect(rows[0]).toContain('text-gray-700');
    expect(rows[1]).toContain('text-amber-900');
    expect(rows[2]).toContain('text-red-800');
  });

  it('makes a message with a line a button that says which line', () => {
    const rows = rowsOf(render(MESSAGES));
    expect(rows[0]).not.toContain('<button');
    expect(rows[1]).toContain('<button type="button"');
    expect(rows[1]).toContain('title="Go to line 12 in your code"');
    expect(rows[1]).toContain('>line 12</span>');
    expect(rows[2]).toContain('<button type="button"');
    expect(rows[2]).toContain('>line 4</span>');
    expect(rows[3]).not.toContain('<button');
    expect(rows[3]).not.toContain('>line ');
  });

  it('does not offer a jump to a line that cannot exist', () => {
    const html = render([
      { level: 'error', text: 'zero', line: 0 },
      { level: 'error', text: 'nan', line: Number.NaN },
    ]);
    expect(html).not.toContain('<button type="button" title');
    expect(html).not.toContain('>line ');
  });

  it('takes the className it is given', () => {
    expect(render(MESSAGES, 'h-full my-console')).toContain('h-full my-console');
  });
});

// ---------------------------------------------------------------------------
// Wiring issues
// ---------------------------------------------------------------------------

describe('IssuesPanel', () => {
  const ISSUES: CircuitIssue[] = [
    { severity: 'warning', message: 'D0 and D1 are also used by Serial.', partId: 'p2', pin: 'D0' },
    { severity: 'error', message: 'The S pin is not connected.', partId: 'p1', terminal: 'sig' },
    { severity: 'warning', message: 'Nothing is connected to the board yet.' },
    { severity: 'error', message: 'Two parts drive pin D7.', partId: 'p3', pin: 'D7' },
  ];
  const LABELS = { p1: 'LED 1', p2: 'Button 1', p3: 'Sensor 1' };
  const render = (issues: readonly CircuitIssue[], className?: string): string =>
    renderToStaticMarkup(
      <IssuesPanel issues={issues} partLabels={LABELS} onSelectPart={noop} className={className} />,
    );

  it('groups errors first, then warnings, each in the order found', () => {
    const groups = groupIssues(ISSUES);
    expect(groups.map((g) => g.severity)).toEqual(['error', 'warning']);
    expect(groups[0].items.map((i) => i.message)).toEqual(['The S pin is not connected.', 'Two parts drive pin D7.']);
    expect(groups[1].items.map((i) => i.message)).toEqual([
      'D0 and D1 are also used by Serial.',
      'Nothing is connected to the board yet.',
    ]);
    expect(groupIssues([ISSUES[0]]).map((g) => g.severity)).toEqual(['warning']);
    expect(groupIssues([])).toEqual([]);
    expect(ISSUES[0].severity).toBe('warning'); // the input is left as it was
  });

  it('encourages when there is nothing wrong', () => {
    const html = render([]);
    expect(html).toContain('The wiring looks good.');
    expect(html).not.toContain('<button');
    expect(rowsOf(html)).toEqual([]);
  });

  it('lists errors before warnings, under headings that say which is which', () => {
    const html = render(ISSUES);
    expect(html).not.toContain('The wiring looks good.');
    expect(rowsOf(html)).toHaveLength(4);
    const order = [
      'Fix these first (2)',
      'The S pin is not connected.',
      'Two parts drive pin D7.',
      'Good to check (2)',
      'D0 and D1 are also used by Serial.',
      'Nothing is connected to the board yet.',
    ].map((text) => html.indexOf(text));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(count(html, '<span class="sr-only">Problem: </span>')).toBe(2);
    expect(count(html, '<span class="sr-only">Warning: </span>')).toBe(2);
  });

  it('makes an issue with a part a button, labelled with the part', () => {
    const rows = rowsOf(render(ISSUES));
    expect(rows[0]).toContain('<button type="button"');
    expect(rows[0]).toContain('>LED 1</span>');
    expect(rows[1]).toContain('<button type="button"');
    expect(rows[1]).toContain('>Sensor 1</span>');
    expect(rows[2]).toContain('<button type="button"');
    expect(rows[2]).toContain('>Button 1</span>');
    expect(rows[3]).not.toContain('<button');
  });

  it('still lists an issue whose part has no label', () => {
    const html = render([{ severity: 'error', message: 'Something is loose.', partId: 'ghost' }]);
    expect(html).toContain('Something is loose.');
    expect(html).toContain('<button type="button"');
    expect(html).not.toContain('Good to check');
  });

  it('takes the className it is given', () => {
    expect(render(ISSUES, 'h-full my-issues')).toContain('h-full my-issues');
  });
});
