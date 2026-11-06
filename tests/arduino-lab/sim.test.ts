/**
 * The simulator session: a sketch runs against a circuit on a virtual clock
 * and the session reports what happens through its events.
 *
 * A sketch on a VirtualClock never leaves the microtask queue, so the sketch
 * and the test take turns: `until()` gives the sketch turns until something
 * observable has happened. Every session gets limits that end a run by
 * itself, so that a failing test cannot leave a sketch spinning for ever.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VirtualClock } from '@/lib/arduino-lab/engine/runtime/clock';
import type { ConsoleMessage, LedPeripheral, Peripheral } from '@/lib/arduino-lab/engine/types';
import { BUILTIN_LED_ID } from '@/lib/arduino-lab/circuit/build';
import { partModule } from '@/lib/arduino-lab/circuit/catalog';
import type { Circuit, Part, PartProps, Wire } from '@/lib/arduino-lab/circuit/types';
import { MUTE_STORAGE_KEY, createBuzzerAudio, loadMuted, saveMuted } from '@/lib/arduino-lab/sim/audio';
import { createSimSession, detectBaud, type SimSessionOptions } from '@/lib/arduino-lab/sim/session';
import type { SimSession, SimStartResult, SimStatus } from '@/lib/arduino-lab/sim/types';

// ---------------------------------------------------------------------------
// Sketches and circuits
// ---------------------------------------------------------------------------

/** A sketch from its lines, so that line N of the sketch is argument N. */
const sketch = (...lines: string[]): string => lines.join('\n') + '\n';

const BLINK = sketch(
  'void setup() {',
  '  pinMode(13, OUTPUT);',
  '  Serial.begin(9600);',
  '  Serial.println("ready");',
  '}',
  '',
  'void loop() {',
  '  digitalWrite(13, HIGH);',
  '  Serial.println("on");',
  '  delay(500);',
  '  digitalWrite(13, LOW);',
  '  Serial.println("off");',
  '  delay(500);',
  '}',
);

/** A sketch that keeps printing one word, so the output tells which sketch is running. */
const say = (word: string): string =>
  sketch('void setup() {', '  Serial.begin(9600);', '}', '', 'void loop() {', `  Serial.println("${word}");`, '  delay(100);', '}');

/** Prints "setup" once, then counts its loops. */
const COUNTER = sketch(
  'int count = 0;',
  '',
  'void setup() {',
  '  Serial.begin(9600);',
  '  Serial.println("setup");',
  '}',
  '',
  'void loop() {',
  '  count++;',
  '  Serial.println(count);',
  '  delay(100);',
  '}',
);

/** Answers every character it receives. */
const ECHO = sketch(
  'void setup() {',
  '  Serial.begin(9600);',
  '}',
  '',
  'void loop() {',
  '  if (Serial.available() > 0) {',
  '    char c = Serial.read();',
  '    Serial.print("got ");',
  '    Serial.println(c);',
  '  }',
  '}',
);

/** Divides by zero on line 9. */
const CRASH = sketch(
  'int zero = 0;',
  '',
  'void setup() {',
  '  Serial.begin(9600);',
  '  Serial.println("start");',
  '}',
  '',
  'void loop() {',
  '  int x = 10 / zero;',
  '  Serial.println(x);',
  '}',
);

/** The semicolon of line 2 is missing. */
const BROKEN = sketch('void setup() {', '  pinMode(13, OUTPUT)', '}', '', 'void loop() {', '}');

/** Never comes back from loop(). */
const STUCK = sketch('void setup() {', '}', '', 'void loop() {', '  while (true) {', '  }', '}');

const BARE: Circuit = { board: 'uno', parts: [], wires: [] };

function part(id: string, type: string, label: string, props: PartProps = {}): Part {
  return { id, type, label, x: 0, y: 0, props };
}

function wire(partId: string, terminal: string, pin: string): Wire {
  return { id: `${partId}.${terminal}`, part: partId, terminal, pin };
}

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

/** Ends a forgotten run: no sketch here needs more loops or more time than this. */
const SAFETY: SimSessionOptions = { maxLoops: 20_000, stopAfterMs: 600_000 };

interface Harness {
  session: SimSession;
  clock: VirtualClock;
  statuses: SimStatus[];
  messages: ConsoleMessage[];
  /** Everything the sketches have printed so far. */
  serial(): string;
}

const sessions: SimSession[] = [];

function makeSession(limits: SimSessionOptions = SAFETY): Harness {
  const clock = new VirtualClock();
  const statuses: SimStatus[] = [];
  const messages: ConsoleMessage[] = [];
  let printed = '';
  const session = createSimSession(
    {
      onConsole: (msg) => messages.push(msg),
      onSerial: (text) => {
        printed += text;
      },
      onStatus: (status) => statuses.push(status),
    },
    { clock, ...limits },
  );
  sessions.push(session);
  return { session, clock, statuses, messages, serial: () => printed };
}

afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Give the running sketch turns until `condition` holds. */
async function until(condition: () => boolean, what: string, turns = 20_000): Promise<void> {
  for (let i = 0; i < turns; i++) {
    if (condition()) return;
    await Promise.resolve();
  }
  throw new Error(`gave up waiting for ${what}`);
}

/** Let timers and pending promises run. Only returns once no sketch is spinning any more. */
async function settle(turns = 3): Promise<void> {
  for (let i = 0; i < turns; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** The issues of a start that must have succeeded. */
function issuesOf(result: SimStartResult): { severity: string; message: string; partId?: string }[] {
  if (!result.ok) throw new Error(`the sketch did not start: ${result.errors.map((e) => e.message).join('; ')}`);
  return result.issues;
}

const texts = (messages: ConsoleMessage[]): string[] => messages.map((m) => m.text);

function count(text: string, word: string): number {
  return text.split(word).length - 1;
}

// ---------------------------------------------------------------------------
// The session
// ---------------------------------------------------------------------------

describe('createSimSession', () => {
  it('is idle until a sketch is started', () => {
    const { session, statuses, messages } = makeSession();
    expect(session.status).toBe('idle');
    expect(session.built).toBeNull();
    expect(session.baud).toBeNull();
    expect(session.millis()).toBe(0);
    expect(statuses).toEqual([]);
    expect(messages).toEqual([]);
  });

  it('runs a sketch that blinks pin 13 and prints to Serial until it is stopped', async () => {
    const { session, statuses, messages, serial } = makeSession();

    const result = await session.start({ code: BLINK, circuit: BARE, values: {} });
    expect(result).toEqual({ ok: true, issues: [], warnings: [] });
    expect(session.status).toBe('running');
    expect(statuses).toEqual(['running']);
    expect(session.baud).toBe(9600);
    const built = session.built;
    expect(built).not.toBeNull();
    const led = built!.board.getPeripheral<LedPeripheral>(BUILTIN_LED_ID)!;

    await until(() => serial().includes('off'), 'the sketch to print');
    expect(serial().startsWith('ready\r\non\r\noff\r\n')).toBe(true);
    await until(() => led.state.on, 'pin 13 to go HIGH');
    await until(() => !led.state.on, 'pin 13 to go LOW');
    expect(session.status).toBe('running');

    await session.stop();
    expect(session.status).toBe('stopped');
    expect(statuses).toEqual(['running', 'stopped']);
    expect(session.built).toBeNull();
    // The sketch is stopped in the middle of its second loop(): one loop() has completed.
    expect(texts(messages)).toEqual(['Sketch started.', expect.stringMatching(/^Sketch stopped after \d+ loop\(\) calls?\.$/)]);
    expect(messages.every((m) => m.level === 'info')).toBe(true);

    // Really stopped: nothing is printed or reported any more.
    const printed = serial();
    await settle();
    expect(serial()).toBe(printed);
    expect(statuses).toEqual(['running', 'stopped']);
    expect(session.baud).toBe(9600);
  });

  it('returns translate errors with their line numbers and runs nothing', async () => {
    const { session, statuses, messages, serial } = makeSession();

    const result = await session.start({ code: BROKEN, circuit: BARE, values: {} });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ line: 3, column: 1, severity: 'error' });
    expect(result.errors[0]!.message).toContain("';'");
    expect(result.warnings).toEqual([]);

    await settle();
    expect(session.status).toBe('idle');
    expect(session.built).toBeNull();
    expect(session.baud).toBeNull();
    expect(statuses).toEqual([]);
    expect(messages).toEqual([]);
    expect(serial()).toBe('');
  });

  it('hands back the warnings of a sketch that starts', async () => {
    const { session } = makeSession();
    const code = sketch('void setup() {', '}', '', 'void loop() {', '  delay(10.5);', '}');
    const result = await session.start({ code, circuit: BARE, values: {} });
    expect(result.ok).toBe(true);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({ line: 5, severity: 'warning' });
    await session.stop();
  });

  it('leaves the running sketch alone when a new one does not translate', async () => {
    const { session, statuses, serial } = makeSession();
    await session.start({ code: say('first'), circuit: BARE, values: {} });
    await until(() => serial().includes('first'), 'the first sketch to print');
    const built = session.built;

    const result = await session.start({ code: BROKEN, circuit: BARE, values: {} });
    expect(result.ok).toBe(false);
    expect(session.status).toBe('running');
    expect(session.built).toBe(built);
    expect(statuses).toEqual(['running']);
    const printed = serial().length;
    await until(() => serial().length > printed, 'the first sketch to keep printing');

    // restart() runs the sketch that is running, not the one that failed.
    await session.restart();
    const mark = serial().length;
    await until(() => serial().slice(mark).includes('first'), 'the first sketch to print again');
    await session.stop();
  });

  it('ends in status error with a console message carrying the sketch line when the sketch crashes', async () => {
    const { session, statuses, messages, serial } = makeSession();

    const result = await session.start({ code: CRASH, circuit: BARE, values: {} });
    expect(result.ok).toBe(true);
    await until(() => session.status !== 'running', 'the sketch to crash');

    expect(session.status).toBe('error');
    expect(statuses).toEqual(['running', 'error']);
    expect(session.built).toBeNull();
    expect(messages).toEqual([
      { level: 'info', text: 'Sketch started.' },
      { level: 'error', text: 'division by zero', line: 9 },
    ]);
    expect(serial()).toBe('start\r\n');

    // A crashed sketch is not running: restart() has nothing to restart.
    await session.restart();
    await settle();
    expect(statuses).toEqual(['running', 'error']);

    // Starting again works.
    await session.start({ code: say('fixed'), circuit: BARE, values: {} });
    await until(() => serial().includes('fixed'), 'the next sketch to print');
    expect(statuses).toEqual(['running', 'error', 'running']);
    await session.stop();
  });

  it('start() while running replaces the run', async () => {
    const { session, statuses, messages, serial } = makeSession();
    await session.start({ code: say('first'), circuit: BARE, values: {} });
    await until(() => serial().includes('first'), 'the first sketch to print');
    const firstBuilt = session.built;

    const result = await session.start({ code: say('second'), circuit: BARE, values: {} });
    expect(result.ok).toBe(true);
    expect(session.status).toBe('running');
    expect(statuses).toEqual(['running', 'stopped', 'running']);
    expect(session.built).not.toBeNull();
    expect(session.built).not.toBe(firstBuilt);
    expect(texts(messages)).toEqual(['Sketch started.', expect.stringMatching(/^Sketch stopped after/), 'Sketch started.']);

    // From here on only the second sketch prints.
    const mark = serial().length;
    await until(() => count(serial().slice(mark), 'second') >= 3, 'the second sketch to print');
    expect(serial().slice(mark)).not.toContain('first');
    await session.stop();
    expect(statuses).toEqual(['running', 'stopped', 'running', 'stopped']);
  });

  it('lets the newest of two overlapping starts win', async () => {
    const { session, statuses, serial } = makeSession();
    await session.start({ code: say('first'), circuit: BARE, values: {} });
    await until(() => serial().includes('first'), 'the first sketch to print');

    const second = session.start({ code: say('second'), circuit: BARE, values: {} });
    const third = session.start({ code: say('third'), circuit: BARE, values: {} });
    const results = await Promise.all([second, third]);
    expect(results.map((r) => r.ok)).toEqual([true, true]);
    expect(session.status).toBe('running');
    expect(statuses).toEqual(['running', 'stopped', 'running']);

    await until(() => count(serial(), 'third') >= 3, 'the third sketch to print');
    expect(serial()).not.toContain('second');
    await session.stop();
  });

  it('stop() cancels a start that has not begun yet', async () => {
    const { session, statuses, serial } = makeSession();

    // Nothing was running.
    const fromIdle = session.start({ code: say('never'), circuit: BARE, values: {} });
    await session.stop();
    expect((await fromIdle).ok).toBe(true);
    await settle();
    expect(session.status).toBe('idle');
    expect(statuses).toEqual([]);

    // Something was running: it stops, and the new sketch does not take its place.
    await session.start({ code: say('first'), circuit: BARE, values: {} });
    await until(() => serial().includes('first'), 'the first sketch to print');
    const replacing = session.start({ code: say('second'), circuit: BARE, values: {} });
    await session.stop();
    expect((await replacing).ok).toBe(true);
    await settle();
    expect(session.status).toBe('stopped');
    expect(session.built).toBeNull();
    expect(statuses).toEqual(['running', 'stopped']);
    expect(serial()).not.toContain('never');
    expect(serial()).not.toContain('second');
  });

  it('stop() is safe when nothing runs and interrupts a sketch that never leaves loop()', async () => {
    const { session, statuses } = makeSession({ stopAfterMs: 2_000 });
    await session.stop();
    expect(session.status).toBe('idle');

    await session.start({ code: STUCK, circuit: BARE, values: {} });
    await until(() => session.millis() >= 1, 'the sketch to spin');
    expect(session.status).toBe('running');
    await session.stop();
    expect(session.status).toBe('stopped');
    await session.stop();
    expect(statuses).toEqual(['running', 'stopped']);
  });

  it('restart() runs setup() again', async () => {
    const { session, statuses, serial } = makeSession();
    await session.start({ code: COUNTER, circuit: BARE, values: {} });
    await until(() => serial().includes('\r\n3\r\n'), 'three loops');
    expect(count(serial(), 'setup')).toBe(1);
    const firstBuilt = session.built;

    await session.restart();
    expect(session.status).toBe('running');
    expect(statuses).toEqual(['running', 'stopped', 'running']);
    expect(session.built).not.toBeNull();
    expect(session.built).not.toBe(firstBuilt);

    await until(() => count(serial(), 'setup') === 2, 'setup() to run again');
    const sinceRestart = (): string => serial().slice(serial().lastIndexOf('setup'));
    await until(() => sinceRestart().includes('\r\n2\r\n'), 'two loops after the restart');
    expect(sinceRestart().startsWith('setup\r\n1\r\n2\r\n')).toBe(true);
    await session.stop();
  });

  it('restart() does nothing when no sketch is running', async () => {
    const { session, statuses, serial } = makeSession();
    await session.restart();
    expect(session.status).toBe('idle');

    await session.start({ code: COUNTER, circuit: BARE, values: {} });
    await until(() => serial().includes('setup'), 'the sketch to start');
    await session.stop();
    await session.restart();
    await settle();
    expect(session.status).toBe('stopped');
    expect(statuses).toEqual(['running', 'stopped']);
    expect(count(serial(), 'setup')).toBe(1);
  });

  it('sendSerial() reaches Serial.read()', async () => {
    const { session, serial } = makeSession();
    session.sendSerial('lost'); // nothing runs yet: there is no board to receive it

    await session.start({ code: ECHO, circuit: BARE, values: {} });
    session.sendSerial('hi');
    await until(() => serial().includes('got i'), 'the echo');
    expect(serial()).toBe('got h\r\ngot i\r\n');

    session.sendSerial('!');
    await until(() => serial().includes('got !'), 'the second echo');
    await session.stop();
    session.sendSerial('late');
    await settle();
    expect(serial()).toBe('got h\r\ngot i\r\ngot !\r\n');
  });

  it('millis() advances with the sketch and starts again at every run', async () => {
    const { session, clock } = makeSession();
    await session.start({ code: say('tick'), circuit: BARE, values: {} });
    await until(() => session.millis() >= 1000, 'a second of sketch time');
    expect(session.millis()).toBe(Math.floor(clock.now()));

    await session.restart();
    expect(session.millis()).toBeLessThan(1000);
    await until(() => session.millis() >= 1000, 'another second of sketch time');

    await session.stop();
    expect(session.millis()).toBe(0);
  });

  it('runs on the real clock when it is given none', async () => {
    const statuses: SimStatus[] = [];
    let printed = '';
    const session = createSimSession({
      onConsole: () => undefined,
      onSerial: (text) => {
        printed += text;
      },
      onStatus: (status) => statuses.push(status),
    });
    sessions.push(session);

    const result = await session.start({ code: say('real'), circuit: BARE, values: {} });
    expect(result.ok).toBe(true);
    // The second line comes after a real delay(100).
    await vi.waitFor(() => expect(count(printed, 'real')).toBeGreaterThanOrEqual(2), { timeout: 5_000, interval: 10 });
    expect(session.millis()).toBeGreaterThanOrEqual(90);
    expect(session.status).toBe('running');

    await session.stop();
    expect(session.status).toBe('stopped');
    expect(statuses).toEqual(['running', 'stopped']);
    const afterStop = printed;
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(printed).toBe(afterStop);
  });

  it('ends a run by itself when it is given a limit', async () => {
    const loops = makeSession({ maxLoops: 3 });
    await loops.session.start({ code: COUNTER, circuit: BARE, values: {} });
    await until(() => loops.session.status === 'stopped', 'the run to end');
    expect(loops.statuses).toEqual(['running', 'stopped']);
    expect(loops.serial()).toBe('setup\r\n1\r\n2\r\n3\r\n');
    expect(texts(loops.messages)).toEqual(['Sketch started.', 'Sketch stopped after 3 loop() calls.']);
    expect(loops.session.built).toBeNull();

    const time = makeSession({ stopAfterMs: 250 });
    await time.session.start({ code: COUNTER, circuit: BARE, values: {} });
    await until(() => time.session.status === 'stopped', 'the run to end');
    expect(time.clock.now()).toBeGreaterThanOrEqual(250);
    expect(time.clock.now()).toBeLessThan(400);
  });

  it('returns the wiring issues of the circuit and still runs the sketch', async () => {
    const { session, serial } = makeSession();
    const circuit: Circuit = { board: 'uno', parts: [part('x1', 'flux-capacitor', 'Flux 1')], wires: [] };

    const result = await session.start({ code: say('running'), circuit, values: {} });
    expect(issuesOf(result)).toEqual([{ severity: 'error', message: 'Flux 1: this kind of part is not supported here.', partId: 'x1' }]);
    expect(session.built!.parts.has('x1')).toBe(false);
    await until(() => serial().includes('running'), 'the sketch to print');
    await session.stop();
  });

  it('runs the sketch on the Arduino alone when the circuit cannot be built', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { session, serial } = makeSession();
    const damaged = { board: 'uno' } as unknown as Circuit;

    const result = await session.start({ code: say('running'), circuit: damaged, values: {} });
    const issues = issuesOf(result);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: 'error' });
    expect(issues[0]!.message).toMatch(/only the Arduino itself is running/);
    expect(session.status).toBe('running');
    await until(() => serial().includes('running'), 'the sketch to print');
    await session.stop();
  });

  it('never throws, whatever it is handed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { session, statuses } = makeSession();

    const result = await session.start(undefined as unknown as Parameters<SimSession['start']>[0]);
    expect(result.ok).toBe(false);
    expect(session.status).toBe('idle');

    session.sendSerial(undefined as unknown as string);
    session.setControl('nobody', 'pressed', true);
    session.frame();
    session.setMuted(true);
    await session.restart();
    await session.stop();
    expect(statuses).toEqual([]);
  });

  it('keeps the sketch running when a callback of the UI throws', async () => {
    const complaints = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const clock = new VirtualClock();
    let printed = '';
    const session = createSimSession(
      {
        onConsole: () => {
          throw new Error('console panel bug');
        },
        onSerial: (text) => {
          printed += text;
          throw new Error('serial monitor bug');
        },
        onStatus: () => {
          throw new Error('status bar bug');
        },
      },
      { clock, ...SAFETY },
    );
    sessions.push(session);

    const result = await session.start({ code: BLINK, circuit: BARE, values: {} });
    expect(result.ok).toBe(true);
    await until(() => count(printed, 'off') >= 2, 'the sketch to keep printing');
    expect(session.status).toBe('running');
    await session.stop();
    expect(session.status).toBe('stopped');
    expect(complaints).toHaveBeenCalled();
  });

  it('lets a status handler stop the sketch it was just told about', async () => {
    const clock = new VirtualClock();
    const statuses: SimStatus[] = [];
    let printed = '';
    const session: SimSession = createSimSession(
      {
        onConsole: () => undefined,
        onSerial: (text) => {
          printed += text;
        },
        onStatus: (status) => {
          statuses.push(status);
          if (status === 'running') void session.stop();
        },
      },
      { clock, ...SAFETY },
    );
    sessions.push(session);

    const result = await session.start({ code: say('never'), circuit: BARE, values: {} });
    expect(result.ok).toBe(true);
    await settle();
    expect(session.status).toBe('stopped');
    expect(statuses).toEqual(['running', 'stopped']);
    expect(printed).toBe('');
  });

  it('frame() advances the animations with the time of the run', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { session, clock } = makeSession();
    session.frame(); // nothing runs: nothing to advance

    await session.start({ code: say('tick'), circuit: BARE, values: {} });
    const ticks: number[] = [];
    const broken: Peripheral = {
      id: 'broken',
      attach: () => undefined,
      reset: () => undefined,
      tick: () => {
        throw new Error('part bug');
      },
    };
    const motor: Peripheral = { id: 'motor', attach: () => undefined, reset: () => undefined, tick: (now) => ticks.push(now) };
    const board = session.built!.board;
    board.addPeripheral(motor);

    await until(() => session.millis() >= 300, 'some sketch time');
    session.frame();
    expect(ticks).toEqual([clock.now()]);

    // A part whose animation throws does not freeze the parts after it.
    board.peripherals.unshift(broken);
    const before = ticks.length;
    session.frame();
    session.frame();
    expect(ticks.length).toBeGreaterThanOrEqual(before + 2);
    expect(ticks[ticks.length - 1]).toBe(clock.now());

    await session.stop();
    session.frame();
    expect(ticks[ticks.length - 1]).not.toBe(undefined);
  });

  it('dispose() stops everything', async () => {
    const { session, clock, statuses, messages, serial } = makeSession();
    await session.start({ code: say('alive'), circuit: BARE, values: {} });
    await until(() => serial().includes('alive'), 'the sketch to print');

    session.dispose();
    expect(session.status).toBe('stopped');
    expect(session.built).toBeNull();
    expect(session.millis()).toBe(0);
    expect(statuses).toEqual(['running', 'stopped']);

    // The sketch has really ended: its clock stands still and nothing is reported any more.
    const printed = serial();
    const said = messages.length;
    await settle();
    const stoodStillAt = clock.now();
    await settle();
    expect(clock.now()).toBe(stoodStillAt);
    expect(serial()).toBe(printed);
    expect(messages).toHaveLength(said);
    expect(statuses).toEqual(['running', 'stopped']);

    // The session cannot be used afterwards, and says so instead of throwing.
    const result = await session.start({ code: say('again'), circuit: BARE, values: {} });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]!.message).toMatch(/closed/);
    await session.restart();
    await session.stop();
    session.sendSerial('x');
    session.setControl('button', 'pressed', true);
    session.frame();
    session.setMuted(true);
    session.dispose();
    await settle();
    expect(session.status).toBe('stopped');
    expect(serial()).toBe(printed);
    expect(statuses).toEqual(['running', 'stopped']);
  });

  it('dispose() also cancels a start that has not begun yet', async () => {
    const { session, statuses, serial } = makeSession();
    const starting = session.start({ code: say('never'), circuit: BARE, values: {} });
    session.dispose();
    expect((await starting).ok).toBe(true);
    await settle();
    expect(session.status).toBe('idle');
    expect(statuses).toEqual([]);
    expect(serial()).toBe('');
  });
});

// ---------------------------------------------------------------------------
// The session with real parts
// ---------------------------------------------------------------------------

/** Fails with a plain sentence while a part family has not registered its part types yet. */
function needParts(...types: string[]): void {
  for (const type of types) {
    expect(partModule(type), `the part catalogue has no '${type}' part (yet)`).toBeDefined();
  }
}

describe('createSimSession with parts from the catalogue', () => {
  /** A push button (pull-down wiring) on pin 2 and an LED on pin 8. */
  const BUTTON_AND_LED: Circuit = {
    board: 'uno',
    parts: [part('button', 'button', 'Button 1'), part('led', 'led', 'LED 1')],
    wires: [
      wire('button', 'vcc', '5V'),
      wire('button', 'sig', 'D2'),
      wire('button', 'gnd', 'GND.1'),
      wire('led', 'sig', 'D8'),
      wire('led', 'gnd', 'GND.2'),
    ],
  };

  /** The LED on pin 8 shows what the button on pin 2 reads. */
  const FOLLOW = sketch(
    'void setup() {',
    '  pinMode(2, INPUT);',
    '  pinMode(8, OUTPUT);',
    '}',
    '',
    'void loop() {',
    '  digitalWrite(8, digitalRead(2));',
    '  delay(10);',
    '}',
  );

  it('setControl() reaches the part, and the sketch sees it', async () => {
    needParts('button', 'led');
    const { session } = makeSession();

    const result = await session.start({ code: FOLLOW, circuit: BUTTON_AND_LED, values: {} });
    expect(issuesOf(result).filter((issue) => issue.severity === 'error')).toEqual([]);
    const button = session.built!.parts.get('button')!;
    const led = session.built!.parts.get('led')!;
    expect(button.working).toBe(true);
    expect(led.working).toBe(true);
    const pressed = (): boolean => (button.runtime!.state() as { pressed: boolean }).pressed;
    const lit = (): boolean => (led.runtime!.state() as { on: boolean }).on;

    await until(() => session.millis() >= 50, 'a few loops');
    expect(pressed()).toBe(false);
    expect(lit()).toBe(false);

    session.setControl('button', 'pressed', true);
    expect(pressed()).toBe(true);
    await until(lit, 'the LED to follow the pressed button');

    session.setControl('button', 'pressed', false);
    expect(pressed()).toBe(false);
    await until(() => !lit(), 'the LED to follow the released button');
    await session.stop();

    // Not running any more: the control goes nowhere.
    session.setControl('button', 'pressed', true);
    expect(pressed()).toBe(false);
  });

  it('setControl() is ignored for a part that is not working and for a part that does not exist', async () => {
    needParts('button', 'led');
    const { session } = makeSession();
    const unwired: Circuit = { ...BUTTON_AND_LED, wires: BUTTON_AND_LED.wires.filter((w) => w.id !== 'button.sig') };

    const result = await session.start({ code: FOLLOW, circuit: unwired, values: {} });
    const errors = issuesOf(result).filter((issue) => issue.severity === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ partId: 'button' });
    const button = session.built!.parts.get('button')!;
    expect(button.working).toBe(false);
    expect(button.runtime).toBeNull();
    expect(session.built!.parts.get('led')!.working).toBe(true);

    session.setControl('button', 'pressed', true);
    session.setControl('nobody', 'pressed', true);
    await until(() => session.millis() >= 50, 'a few loops');
    expect(session.status).toBe('running');
    await session.stop();
  });

  it('starts with the controls where they were left, and restart() keeps what was moved meanwhile', async () => {
    needParts('potentiometer');
    const { session, serial } = makeSession();
    const circuit: Circuit = {
      board: 'uno',
      parts: [part('pot', 'potentiometer', 'Pot 1')],
      wires: [wire('pot', 'vcc', '5V'), wire('pot', 'sig', 'A0'), wire('pot', 'gnd', 'GND.1')],
    };
    const code = sketch(
      'void setup() {',
      '  Serial.begin(9600);',
      '  Serial.println("setup");',
      '}',
      '',
      'void loop() {',
      '  Serial.println(analogRead(A0));',
      '  delay(100);',
      '}',
    );
    const values = { pot: { position: 200 } };

    const result = await session.start({ code, circuit, values });
    expect(issuesOf(result).filter((issue) => issue.severity === 'error')).toEqual([]);
    await until(() => serial().includes('\r\n200\r\n'), 'the sketch to read the starting position');
    expect(serial().startsWith('setup\r\n200\r\n')).toBe(true);

    session.setControl('pot', 'position', 900);
    await until(() => serial().includes('\r\n900\r\n'), 'the sketch to read the new position');
    expect(values).toEqual({ pot: { position: 200 } }); // the caller's table is not written to

    await session.restart();
    await until(() => count(serial(), 'setup') === 2, 'setup() to run again');
    const sinceRestart = (): string => serial().slice(serial().lastIndexOf('setup'));
    await until(() => sinceRestart().includes('\r\n900\r\n'), 'a reading after the restart');
    expect(sinceRestart().startsWith('setup\r\n900\r\n')).toBe(true);
    await session.stop();
  });

  it('frame() sounds the first working buzzer that has a frequency', async () => {
    needParts('buzzer');
    const contexts = stubWebAudio();
    const { session } = makeSession();
    const circuit: Circuit = {
      board: 'uno',
      parts: [part('unwired', 'buzzer', 'Buzzer 1', { kind: 'passive' }), part('buzzer', 'buzzer', 'Buzzer 2', { kind: 'passive' })],
      wires: [wire('buzzer', 'sig', 'D8'), wire('buzzer', 'gnd', 'GND.1')],
    };
    // 't' starts a tone, 'q' ends it.
    const code = sketch(
      'void setup() {',
      '  Serial.begin(9600);',
      '  pinMode(8, OUTPUT);',
      '}',
      '',
      'void loop() {',
      '  if (Serial.available() > 0) {',
      '    char c = Serial.read();',
      "    if (c == 't') tone(8, 440);",
      "    if (c == 'q') noTone(8);",
      '  }',
      '}',
    );

    await session.start({ code, circuit, values: {} });
    const buzzer = session.built!.parts.get('buzzer')!;
    expect(buzzer.working).toBe(true);
    const freq = (): number | null => (buzzer.runtime!.state() as { freq: number | null }).freq;

    session.frame();
    expect(contexts).toHaveLength(0); // silent so far: no AudioContext yet

    session.sendSerial('t');
    await until(() => freq() === 440, 'the tone to start');
    session.frame();
    expect(contexts).toHaveLength(1);
    const { oscillator, gainNode } = contexts[0]!;
    expect(oscillator.frequency.value).toBe(440);
    expect(gainNode.gain.value).toBeGreaterThan(0);

    session.setMuted(true);
    expect(gainNode.gain.value).toBe(0);
    session.setMuted(false);
    expect(gainNode.gain.value).toBeGreaterThan(0);

    session.sendSerial('q');
    await until(() => freq() === null, 'the tone to end');
    session.frame();
    expect(gainNode.gain.value).toBe(0);

    // A sketch that is stopped in the middle of a tone falls silent without another frame.
    session.sendSerial('t');
    await until(() => freq() === 440, 'the tone to start again');
    session.frame();
    expect(gainNode.gain.value).toBeGreaterThan(0);
    await session.stop();
    expect(gainNode.gain.value).toBe(0);

    session.dispose();
    expect(contexts[0]!.state).toBe('closed');
  });
});

// ---------------------------------------------------------------------------
// Baud rate
// ---------------------------------------------------------------------------

describe('detectBaud', () => {
  it('finds the number in Serial.begin()', () => {
    expect(detectBaud('void setup() { Serial.begin(9600); }')).toBe(9600);
    expect(detectBaud('void setup() {\n  Serial . begin ( 115200 );\n}')).toBe(115200);
    expect(detectBaud('void setup() { Serial.begin(57600UL); }')).toBe(57600);
    expect(detectBaud(BLINK)).toBe(9600);
  });

  it('gives null for a sketch that never opens Serial', () => {
    expect(detectBaud('')).toBeNull();
    expect(detectBaud('void setup() { pinMode(13, OUTPUT); }\nvoid loop() {}')).toBeNull();
    expect(detectBaud('void setup() { mySerial.begin(4800); }')).toBeNull();
  });

  it('is not fooled by comments and by text in quotes', () => {
    expect(detectBaud('// Serial.begin(300);\nvoid setup() { Serial.begin(57600); }')).toBe(57600);
    expect(detectBaud('void setup() { /* Serial.begin(300); */ }')).toBeNull();
    expect(detectBaud('void setup() { Serial.println("Serial.begin(300)"); Serial.begin(9600); }')).toBe(9600);
  });

  it('follows a name the sketch sets once', () => {
    expect(detectBaud('#define BAUD 115200\nvoid setup() { Serial.begin(BAUD); }')).toBe(115200);
    expect(detectBaud('const long SPEED = 57600;\nvoid setup() { Serial.begin(SPEED); }')).toBe(57600);
    expect(detectBaud('long speed = 9600;\nvoid setup() { speed = 4800; Serial.begin(speed); }')).toBeNull();
    expect(detectBaud('long speed = 2400 * 4;\nvoid setup() { Serial.begin(speed); }')).toBeNull();
    expect(detectBaud('void setup() { Serial.begin(speed); }')).toBeNull();
  });

  it('still answers for a sketch that cannot be read', () => {
    expect(detectBaud('void setup() { Serial.begin(9600); "oops')).toBe(9600);
    expect(detectBaud('void setup() { "oops')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Buzzer audio
// ---------------------------------------------------------------------------

/** An AudioParam that jumps straight to whatever it is asked for. */
class FakeParam {
  constructor(public value: number) {}
  setValueAtTime(value: number): this {
    this.value = value;
    return this;
  }
  setTargetAtTime(target: number): this {
    this.value = target;
    return this;
  }
}

/** The slice of Web Audio the buzzer uses. */
class FakeAudioContext {
  readonly currentTime = 0;
  readonly destination = {};
  readonly oscillator = {
    type: 'sine',
    frequency: new FakeParam(440),
    running: false,
    connect: (): void => undefined,
    start(): void {
      this.running = true;
    },
    stop(): void {
      this.running = false;
    },
  };
  readonly gainNode = { gain: new FakeParam(1), connect: (): void => undefined };
  /** While false the browser refuses to play, as it does before the student has touched the page. */
  mayResume = true;
  resumeCalls = 0;

  constructor(public state: 'running' | 'suspended' | 'closed') {}

  createOscillator(): FakeAudioContext['oscillator'] {
    return this.oscillator;
  }
  createGain(): FakeAudioContext['gainNode'] {
    return this.gainNode;
  }
  resume(): Promise<void> {
    this.resumeCalls++;
    if (!this.mayResume) return Promise.reject(new Error('NotAllowedError'));
    this.state = 'running';
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }
}

/** Give the test a `window` with Web Audio. Returns the contexts the code under test creates. */
function stubWebAudio(startState: 'running' | 'suspended' = 'running', name = 'AudioContext'): FakeAudioContext[] {
  const contexts: FakeAudioContext[] = [];
  class Context extends FakeAudioContext {
    constructor() {
      super(startState);
      contexts.push(this);
    }
  }
  vi.stubGlobal('window', { [name]: Context });
  return contexts;
}

/** Give the test a `document` that only knows listeners: enough to play the student's next tap. */
function stubDocument(): { fire(type: string): void; listenerCount(): number } {
  const listeners = new Map<string, Set<() => void>>();
  const page = {
    addEventListener(type: string, listener: () => void): void {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: () => void): void {
      listeners.get(type)?.delete(listener);
    },
    fire(type: string): void {
      for (const listener of [...(listeners.get(type) ?? [])]) listener();
    },
    listenerCount(): number {
      let total = 0;
      for (const set of listeners.values()) total += set.size;
      return total;
    },
  };
  vi.stubGlobal('document', page);
  return page;
}

describe('createBuzzerAudio', () => {
  it('does nothing where there is no Web Audio', () => {
    const audio = createBuzzerAudio();
    audio.update(440);
    audio.update(null);
    audio.setMuted(true);
    expect(audio.isMuted()).toBe(true);
    audio.dispose();
    audio.update(880);
  });

  it('creates the AudioContext on the first sound, not before', () => {
    const contexts = stubWebAudio();
    const audio = createBuzzerAudio();
    audio.update(null);
    audio.setMuted(false);
    expect(contexts).toHaveLength(0);

    audio.update(440);
    expect(contexts).toHaveLength(1);
    const { oscillator, gainNode } = contexts[0]!;
    expect(oscillator.type).toBe('square');
    expect(oscillator.running).toBe(true);
    expect(oscillator.frequency.value).toBe(440);
    expect(gainNode.gain.value).toBeCloseTo(0.05);

    audio.update(880);
    expect(oscillator.frequency.value).toBe(880);
    audio.update(null);
    expect(gainNode.gain.value).toBe(0);
    audio.update(262);
    expect(oscillator.frequency.value).toBe(262);
    expect(gainNode.gain.value).toBeCloseTo(0.05);
    expect(contexts).toHaveLength(1);
  });

  it('plays as loud as it is told', () => {
    const contexts = stubWebAudio();
    const audio = createBuzzerAudio({ gain: 0.2 });
    audio.update(440);
    expect(contexts[0]!.gainNode.gain.value).toBeCloseTo(0.2);
  });

  it('uses the prefixed constructor of an old Safari', () => {
    const contexts = stubWebAudio('running', 'webkitAudioContext');
    createBuzzerAudio().update(440);
    expect(contexts).toHaveLength(1);
  });

  it('mutes without forgetting the note', () => {
    const contexts = stubWebAudio();
    const audio = createBuzzerAudio({ muted: true });
    expect(audio.isMuted()).toBe(true);
    audio.update(440);
    expect(contexts).toHaveLength(0); // muted from the start: still no context

    audio.setMuted(false);
    expect(audio.isMuted()).toBe(false);
    const { oscillator, gainNode } = contexts[0]!;
    expect(oscillator.frequency.value).toBe(440);
    expect(gainNode.gain.value).toBeGreaterThan(0);

    audio.setMuted(true);
    expect(gainNode.gain.value).toBe(0);
    audio.update(880); // the note changes while muted
    audio.setMuted(false);
    expect(oscillator.frequency.value).toBe(880);
    expect(gainNode.gain.value).toBeGreaterThan(0);
  });

  it('stays silent for frequencies that cannot be sounded and caps very high ones', () => {
    const contexts = stubWebAudio();
    const audio = createBuzzerAudio();
    audio.update(Number.NaN);
    audio.update(0);
    audio.update(-440);
    audio.update(Number.POSITIVE_INFINITY);
    expect(contexts).toHaveLength(0);

    audio.update(50_000);
    expect(contexts[0]!.oscillator.frequency.value).toBe(20_000);
    audio.update(Number.NaN);
    expect(contexts[0]!.gainNode.gain.value).toBe(0);
  });

  it('wakes a context the browser keeps asleep, at once and again when the student touches the page', async () => {
    const contexts = stubWebAudio('suspended');
    const page = stubDocument();
    const audio = createBuzzerAudio();
    audio.update(440);
    const context = contexts[0]!;
    expect(context.resumeCalls).toBe(1);
    expect(context.state).toBe('running');

    // A browser that refuses until the next tap.
    context.state = 'suspended';
    context.mayResume = false;
    audio.update(880);
    expect(context.resumeCalls).toBe(2);
    expect(context.state).toBe('suspended');
    context.mayResume = true;
    page.fire('pointerdown');
    expect(context.resumeCalls).toBe(3);
    expect(context.state).toBe('running');
    page.fire('keydown'); // awake: nothing left to do
    expect(context.resumeCalls).toBe(3);

    await settle(); // the refused resume() must not surface as an unhandled rejection
    audio.dispose();
    expect(page.listenerCount()).toBe(0);
  });

  it('dispose() stops the oscillator, closes the context and stays quiet', () => {
    const contexts = stubWebAudio();
    const audio = createBuzzerAudio();
    audio.update(440);
    const context = contexts[0]!;

    audio.dispose();
    expect(context.oscillator.running).toBe(false);
    expect(context.state).toBe('closed');
    audio.update(880);
    audio.setMuted(false);
    audio.dispose();
    expect(contexts).toHaveLength(1);
    expect(context.oscillator.frequency.value).toBe(440);
  });

  it('survives a browser that refuses to create a context', () => {
    let attempts = 0;
    class Refusing {
      constructor() {
        attempts++;
        throw new Error('too many AudioContexts');
      }
    }
    vi.stubGlobal('window', { AudioContext: Refusing });
    const audio = createBuzzerAudio();
    audio.update(440);
    audio.update(880);
    audio.update(null);
    audio.dispose();
    expect(attempts).toBe(1);
  });

  it('remembers the mute switch', () => {
    expect(loadMuted()).toBe(false); // no storage here: not muted, and nothing to throw
    saveMuted(true);

    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
    });
    expect(loadMuted()).toBe(false);
    saveMuted(true);
    expect(stored.get(MUTE_STORAGE_KEY)).toBe('1');
    expect(loadMuted()).toBe(true);
    saveMuted(false);
    expect(loadMuted()).toBe(false);
  });
});
