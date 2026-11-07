/**
 * The upload dialog of the Arduino Lab: the pure model behind it (steps,
 * cancel and close rules, which port to offer, size texts, console
 * messages, the board monitor's speed) and what the dialog renders in each
 * state (static markup — there is no DOM here, so clicks, focus, the
 * browser's port list and the real upload are not exercised; those need a
 * browser and a board).
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CompileError, CompileSizes, FlashResult, SerialPortLike } from '@/lib/arduino-lab/upload';
import { NANO_BOARD, UNO_BOARD } from '@/lib/arduino-lab/upload';
import { detectBaud } from '@/lib/arduino-lab/sim/session';
import UploadDialog, { UploadDialogView, type UploadDialogViewProps } from '@/components/arduino-lab/UploadDialog';
import {
  DEFAULT_MONITOR_BAUD,
  IDLE_PHASE,
  UPLOAD_STEPS,
  boardMonitorBaud,
  boardMonitorNote,
  canChooseBoard,
  canClose,
  cancelChoice,
  compileErrorMessages,
  failedStep,
  groupDigits,
  isWriting,
  offerLabel,
  portToOffer,
  sizePercent,
  sizeText,
  stepViews,
  successMessages,
  uploadAvailability,
  type UploadPhase,
} from '@/components/arduino-lab/upload/model';

const noop = (): void => {};

/** A stand-in port that says it is a genuine Arduino. */
function fakePort(usbVendorId = 0x2341): SerialPortLike {
  return {
    readable: null,
    writable: null,
    open: async () => undefined,
    close: async () => undefined,
    setSignals: async () => undefined,
    getInfo: () => ({ usbVendorId }),
  };
}

const SIZES: CompileSizes = { program: 2156, programMax: 32256, data: 188, dataMax: 2048 };
const FLASH: FlashResult = { signature: [0x1e, 0x95, 0x0f], bytes: 2156, baud: 115200, ms: 1800 };

const working = (stage: 'compile' | 'connect' | 'write' | 'verify' | 'done', done: number, total: number): UploadPhase => ({
  kind: 'working',
  status: { stage, done, total },
});

/** The state of each step, in order: "board:done port:active …". */
function states(phase: UploadPhase): string {
  return stepViews(phase)
    .map((step) => `${step.id}:${step.state}`)
    .join(' ');
}

function render(overrides: Partial<UploadDialogViewProps> = {}): string {
  const props: UploadDialogViewProps = {
    availability: 'ok',
    board: UNO_BOARD,
    phase: IDLE_PHASE,
    offer: null,
    portName: null,
    onBoard: noop,
    onStart: noop,
    onCancel: noop,
    onRetry: noop,
    onErrorClick: noop,
    onOpenMonitor: noop,
    onClose: noop,
    ...overrides,
  };
  return renderToStaticMarkup(<UploadDialogView {...props} />);
}

/** The markup of each list row (<li>) in `html`, in order. */
function rowsOf(html: string): string[] {
  return html.split(/<li(?=[ >])/).slice(1);
}

/** The `data-state` of each step row in the rendered list. */
function renderedStates(html: string): string[] {
  return [...html.matchAll(/data-step="(\w+)" data-state="(\w+)"/g)].map((match) => `${match[1]}:${match[2]}`);
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

describe('stepViews', () => {
  it('lists the six steps in order with the words a student reads', () => {
    expect(UPLOAD_STEPS.map((step) => step.label)).toEqual([
      'Choose the board',
      'Pick the USB port',
      'Compile',
      'Write',
      'Verify',
      'Done',
    ]);
  });

  const cases: [string, UploadPhase, string][] = [
    ['idle', IDLE_PHASE, 'board:active port:todo compile:todo write:todo verify:todo done:todo'],
    ['port list open', { kind: 'port' }, 'board:done port:active compile:todo write:todo verify:todo done:todo'],
    ['compiling', working('compile', 0, 1), 'board:done port:done compile:active write:todo verify:todo done:todo'],
    ['compiled, opening the port', working('compile', 1, 1), 'board:done port:done compile:done write:active verify:todo done:todo'],
    ['looking for the bootloader', working('connect', 0, 1), 'board:done port:done compile:done write:active verify:todo done:todo'],
    ['writing', working('write', 512, 2156), 'board:done port:done compile:done write:active verify:todo done:todo'],
    ['verifying', working('verify', 1024, 2156), 'board:done port:done compile:done write:done verify:active done:todo'],
    ['starting the sketch', working('done', 1, 1), 'board:done port:done compile:done write:done verify:done done:active'],
    [
      'compile errors',
      { kind: 'errors', errors: [{ line: 3, column: 1, message: 'x' }] },
      'board:done port:done compile:failed write:todo verify:todo done:todo',
    ],
    [
      'failed while writing',
      { kind: 'failed', step: 'write', message: 'm', hint: 'h' },
      'board:done port:done compile:done write:failed verify:todo done:todo',
    ],
    [
      'port list closed',
      { kind: 'failed', step: 'port', message: 'm', hint: 'h' },
      'board:done port:failed compile:todo write:todo verify:todo done:todo',
    ],
    ['done', { kind: 'done', sizes: SIZES, warnings: [], flash: FLASH }, 'board:done port:done compile:done write:done verify:done done:done'],
  ];
  for (const [name, phase, expected] of cases) {
    it(`marks the steps for: ${name}`, () => {
      expect(states(phase)).toBe(expected);
    });
  }

  it('gives the active step its progress: a ratio while writing, a pulse while compiling', () => {
    const writing = stepViews(working('write', 500, 2000)).find((step) => step.id === 'write');
    expect(writing?.progress).toBe(0.25);
    expect(writing?.detail).toBe('500 of 2 000 bytes');
    const compiling = stepViews(working('compile', 0, 1)).find((step) => step.id === 'compile');
    expect(compiling?.progress).toBeNull();
    expect(compiling?.detail).not.toBe('');
    // Only the current step carries a progress value or a detail line.
    const others = stepViews(working('write', 500, 2000)).filter((step) => step.id !== 'write');
    expect(others.every((step) => step.progress === null && step.detail === '')).toBe(true);
  });

  it('says how many problems the compiler found', () => {
    const one = stepViews({ kind: 'errors', errors: [{ line: 1, column: null, message: 'a' }] }).find((s) => s.id === 'compile');
    expect(one?.detail).toMatch(/^1 problem in the sketch/);
    const two = stepViews({
      kind: 'errors',
      errors: [
        { line: 1, column: null, message: 'a' },
        { line: 2, column: null, message: 'b' },
      ],
    }).find((s) => s.id === 'compile');
    expect(two?.detail).toMatch(/^2 problems in the sketch/);
  });

  it('renders each step row with its state', () => {
    const phases: UploadPhase[] = [IDLE_PHASE, { kind: 'port' }, working('write', 10, 100), working('verify', 10, 100)];
    for (const phase of phases) {
      const expected = stepViews(phase).map((step) => `${step.id}:${step.state}`);
      expect(renderedStates(render({ phase }))).toEqual(expected);
    }
  });

  it('draws a progress bar with a value while writing', () => {
    const html = render({ phase: working('write', 1078, 2156) });
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain('width:50%');
  });
});

// ---------------------------------------------------------------------------
// Rules: cancel, close, board menu, which step to blame
// ---------------------------------------------------------------------------

describe('cancel and close rules', () => {
  it('lets Cancel stop a compile, but not a write', () => {
    expect(cancelChoice(working('compile', 0, 1))).toBe('abort');
    expect(cancelChoice(working('connect', 0, 1))).toBe('must-finish');
    expect(cancelChoice(working('write', 1, 2))).toBe('must-finish');
    expect(cancelChoice(working('verify', 1, 2))).toBe('must-finish');
    expect(cancelChoice(IDLE_PHASE)).toBe('none');
  });

  it('cannot be closed while the board is being written', () => {
    expect(isWriting(working('write', 1, 2))).toBe(true);
    expect(canClose(working('write', 1, 2))).toBe(false);
    expect(canClose(working('compile', 0, 1))).toBe(true);
    expect(canClose(IDLE_PHASE)).toBe(true);
    expect(canClose({ kind: 'done', sizes: SIZES, warnings: [], flash: FLASH })).toBe(true);
  });

  it('lets the board be chosen only when nothing is running', () => {
    expect(canChooseBoard(IDLE_PHASE)).toBe(true);
    expect(canChooseBoard({ kind: 'failed', step: 'write', message: '', hint: '' })).toBe(true);
    expect(canChooseBoard(working('compile', 0, 1))).toBe(false);
    expect(canChooseBoard({ kind: 'port' })).toBe(false);
  });

  it('blames the step the upload had reached', () => {
    expect(failedStep(null, false)).toBe('port');
    expect(failedStep(null, true)).toBe('compile');
    expect(failedStep({ stage: 'compile', done: 0, total: 1 }, true)).toBe('compile');
    expect(failedStep({ stage: 'compile', done: 1, total: 1 }, true)).toBe('write');
    expect(failedStep({ stage: 'connect', done: 0, total: 1 }, true)).toBe('write');
    expect(failedStep({ stage: 'verify', done: 3, total: 9 }, true)).toBe('verify');
  });

  it('shows Cancel while compiling and explains that a write has to finish', () => {
    const compiling = render({ phase: working('compile', 0, 1) });
    expect(compiling).toContain('>Cancel</button>');
    const writing = render({ phase: working('write', 100, 2000) });
    expect(writing).not.toContain('>Cancel</button>');
    expect(writing).toContain('has to finish');
  });
});

// ---------------------------------------------------------------------------
// Which port to offer
// ---------------------------------------------------------------------------

describe('portToOffer', () => {
  const a = fakePort();
  const b = fakePort(0x1a86);

  it('offers nothing when the browser remembers no board', () => {
    expect(portToOffer([], null)).toBeNull();
  });

  it('offers the one board the browser remembers', () => {
    expect(portToOffer([a], null)).toEqual({ port: a, why: 'remembered' });
  });

  it('lets the student pick when several boards are remembered', () => {
    expect(portToOffer([a, b], null)).toBeNull();
  });

  it('offers the port used a moment ago first', () => {
    expect(portToOffer([a, b], b)).toEqual({ port: b, why: 'same' });
    expect(portToOffer([], a)).toEqual({ port: a, why: 'same' });
  });

  it('words the button for each offer', () => {
    expect(offerLabel('remembered')).toBe('Use the Arduino you used last time');
    expect(offerLabel('same')).toMatch(/same board/);
  });

  it('shows the offered port with a way to choose another', () => {
    const html = render({ offer: { port: b, why: 'remembered' } });
    expect(html).toContain('Use the Arduino you used last time');
    expect(html).toContain('USB serial (CH340)');
    expect(html).toContain('Choose another port');
  });

  it('shows one plain button when there is nothing to offer', () => {
    const html = render();
    expect(html).toContain('Upload to the board');
    expect(html).not.toContain('Choose another port');
  });
});

// ---------------------------------------------------------------------------
// Can this browser and this site upload at all
// ---------------------------------------------------------------------------

describe('before anything', () => {
  it('checks the browser first, then the site', () => {
    expect(uploadAvailability(false, false)).toBe('no-serial');
    expect(uploadAvailability(false, true)).toBe('no-serial');
    expect(uploadAvailability(true, false)).toBe('no-compiler');
    expect(uploadAvailability(true, true)).toBe('ok');
  });

  it('explains that uploading needs Chrome or Edge, and offers nothing else', () => {
    const html = render({ availability: 'no-serial' });
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-labelledby=');
    expect(html).toContain('Google Chrome or Microsoft Edge on a computer');
    expect(html).toContain('simulator works in every');
    expect(html).not.toContain('data-step=');
    expect(html).not.toContain('<select');
    expect(rowsOf(html)).toHaveLength(0);
    expect(html.match(/<button/g)).toHaveLength(1);
  });

  it('says when uploading is not set up on this site yet', () => {
    const html = render({ availability: 'no-compiler' });
    expect(html).toContain('not set up on this site yet');
    expect(html).not.toContain('data-step=');
    expect(html.match(/<button/g)).toHaveLength(1);
  });

  it('draws nothing while closed, and the browser message in node (no Web Serial here)', () => {
    const props = { code: '', projectName: 'p', onClose: noop, onConsole: noop, onJump: noop };
    expect(renderToStaticMarkup(<UploadDialog open={false} {...props} />)).toBe('');
    expect(renderToStaticMarkup(<UploadDialog open {...props} />)).toContain('Google Chrome or Microsoft Edge');
  });
});

// ---------------------------------------------------------------------------
// Outcomes
// ---------------------------------------------------------------------------

describe('compile errors', () => {
  const errors: CompileError[] = [
    { line: 4, column: 3, message: "'ledPin' was not declared in this scope" },
    { line: null, column: null, message: 'collect2: error: ld returned 1 exit status' },
    { line: 9, column: 1, message: "expected ';' before '}' token" },
  ];

  it('lists every error, with a button for each one that has a line', () => {
    const html = render({ phase: { kind: 'errors', errors } });
    const items = rowsOf(html.slice(html.indexOf('mistakes')));
    expect(items).toHaveLength(3);
    expect(items[0]).toContain('<button');
    expect(items[0]).toContain('line 4');
    expect(items[0]).toContain('was not declared in this scope');
    expect(items[1]).not.toContain('<button');
    expect(items[1]).toContain('ld returned 1 exit status');
    expect(items[2]).toContain('line 9');
    expect(html).toContain('Go to line 9 in your code');
  });

  it('sends each error to the console with its line, then says what to do', () => {
    const messages = compileErrorMessages(errors, 'full output');
    expect(messages.slice(0, 3)).toEqual([
      { level: 'error', text: errors[0].message, line: 4 },
      { level: 'error', text: errors[1].message },
      { level: 'error', text: errors[2].message, line: 9 },
    ]);
    expect(messages[3].level).toBe('info');
    expect(messages[3].text).toMatch(/3 problems in the code\. Fix them and press Upload again\./);
  });

  it('falls back to the compiler output when there is no error to list', () => {
    const messages = compileErrorMessages([], '  something broke  ');
    expect(messages[0]).toEqual({ level: 'error', text: 'something broke' });
    expect(messages[1].text).toMatch(/1 problem in the code\. Fix it/);
  });
});

describe('a failed upload', () => {
  it('shows the message, the hint and Try again', () => {
    const html = render({
      phase: { kind: 'failed', step: 'write', message: 'The board did not answer.', hint: 'Check the USB cable and press Upload again.' },
      portName: 'Arduino',
    });
    expect(html).toContain('role="alert"');
    expect(html).toContain('The board did not answer.');
    expect(html).toContain('Check the USB cable and press Upload again.');
    expect(html).toContain('Try again');
    expect(html).not.toContain('Choose another port');
  });

  it('offers another port when the last one may have been the wrong one', () => {
    const html = render({
      phase: { kind: 'failed', step: 'write', message: 'm', hint: 'h' },
      offer: { port: fakePort(), why: 'same' },
    });
    expect(html).toContain('Choose another port');
  });
});

describe('a successful upload', () => {
  it('shows the program and memory sizes, and offers the Serial Monitor', () => {
    const html = render({
      phase: { kind: 'done', sizes: SIZES, warnings: [], flash: FLASH },
      portName: 'Arduino',
    });
    expect(html).toContain('Your sketch is on the Arduino UNO and running.');
    expect(html).toContain('uses 2 156 of 32 256 bytes');
    expect(html).toContain('uses 188 of 2 048 bytes');
    expect(html).toContain('Open the Serial Monitor');
    expect(html).not.toContain('note');
  });

  it('lists the compiler warnings', () => {
    const html = render({
      phase: { kind: 'done', sizes: SIZES, warnings: ['unused variable x'], flash: FLASH },
      board: NANO_BOARD,
    });
    expect(html).toContain('Arduino Nano');
    expect(html).toContain('a note');
    expect(html).toContain('unused variable x');
  });

  it('tells the console what was uploaded', () => {
    const messages = successMessages(UNO_BOARD, SIZES, ['w1']);
    expect(messages[0].text).toContain('Arduino UNO');
    expect(messages[0].text).toContain('uses 2 156 of 32 256 bytes');
    expect(messages[1]).toEqual({ level: 'warn', text: 'w1' });
  });
});

// ---------------------------------------------------------------------------
// Sizes
// ---------------------------------------------------------------------------

describe('size text', () => {
  it('groups digits by three with a space', () => {
    expect(groupDigits(0)).toBe('0');
    expect(groupDigits(999)).toBe('999');
    expect(groupDigits(2156)).toBe('2 156');
    expect(groupDigits(32256)).toBe('32 256');
    expect(groupDigits(1234567)).toBe('1 234 567');
    expect(groupDigits(-5)).toBe('0');
    expect(groupDigits(Number.NaN)).toBe('0');
  });

  it('says how much is used of how much', () => {
    expect(sizeText(2156, 32256)).toBe('uses 2 156 of 32 256 bytes');
    expect(sizeText(9, 2048)).toBe('uses 9 of 2 048 bytes');
  });

  it('gives a whole percentage, clamped', () => {
    expect(sizePercent(2156, 32256)).toBe(7);
    expect(sizePercent(0, 32256)).toBe(0);
    expect(sizePercent(5000, 2048)).toBe(100);
    expect(sizePercent(10, 0)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// The real board's Serial Monitor
// ---------------------------------------------------------------------------

describe('board monitor', () => {
  it('listens at the speed the sketch chose, or 9600', () => {
    expect(DEFAULT_MONITOR_BAUD).toBe(9600);
    expect(boardMonitorBaud(detectBaud('void setup() { Serial.begin(115200); }\nvoid loop() {}'))).toBe(115200);
    expect(boardMonitorBaud(detectBaud('void setup() { pinMode(13, OUTPUT); }\nvoid loop() {}'))).toBe(9600);
    expect(boardMonitorBaud(null)).toBe(9600);
    expect(boardMonitorBaud(0)).toBe(9600);
  });

  it('words each state of the connection', () => {
    const states: Record<'opening' | 'open' | 'lost', string> = {
      opening: boardMonitorNote('opening', 'Arduino'),
      open: boardMonitorNote('open', 'Arduino'),
      lost: boardMonitorNote('lost', 'Arduino'),
    };
    expect(states.opening).toContain('Arduino');
    expect(states.open).toContain('Arduino');
    expect(states.lost).toMatch(/USB cable/);
    expect(new Set(Object.values(states)).size).toBe(3);
  });
});
