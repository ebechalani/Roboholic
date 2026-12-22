'use client';

/**
 * Code the Reindeer (ages 5 and up): put orders in a row, press Go and watch
 * the robot reindeer carry them out. When it bumps, the wrong order turns red.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CornerUpLeft,
  CornerUpRight,
  Eraser,
  Minus,
  Play,
  Plus,
  Repeat,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import {
  COMMANDS,
  MAX_TIMES,
  countBlocks,
  levelsOf,
  readWorld,
  runProgram,
  type Block,
  type BlockRef,
  type Command,
  type Frame,
  type Mode,
  type Outcome,
} from '@/lib/christmas/reindeer';
import { Button, COLOURS, Choice, Confetti } from './kit';
import { sfx } from './sound';
import { useAward, useStatus } from './tv/onair';

const DONE_KEY = 'rh-christmas:reindeer';
const CELL = 100;
const STEP_MS = 430;

const MODES: readonly { value: Mode; label: string; note: string }[] = [
  { value: 'arrows', label: 'Arrows', note: 'Ages 5–7' },
  { value: 'robot', label: 'Robot', note: 'Ages 8–9' },
  { value: 'repeat', label: 'Repeat', note: 'Ages 10 and up' },
];

const ORDER_NAMES: Record<Command, string> = {
  up: 'Up',
  right: 'Right',
  down: 'Down',
  left: 'Left',
  forward: 'Forward',
  turnLeft: 'Turn left',
  turnRight: 'Turn right',
};
const ORDER_ICONS: Record<Command, typeof ArrowUp> = {
  up: ArrowUp,
  right: ArrowRight,
  down: ArrowDown,
  left: ArrowLeft,
  forward: ArrowUp,
  turnLeft: CornerUpLeft,
  turnRight: CornerUpRight,
};
const orderColour = (c: Command) => (c === 'turnLeft' ? '#7C4DDB' : c === 'turnRight' ? '#B4562B' : '#1E6FC9');

const MESSAGES: Record<Exclude<Outcome, 'home'>, string> = {
  bump: 'Bump! Look at the red order. What should it be?',
  'gifts-left': 'You are home, but a present is still out in the snow.',
  'not-home': 'Good driving, but the reindeer is not home yet. Add more orders.',
  empty: 'Put some orders in first.',
};

function readDone(): string[] {
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(DONE_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** The robot from above, looking up (its red nose in front). */
function Robot() {
  return (
    <g>
      <rect x={-34} y={-20} width={10} height={24} rx={4} fill="#1B2436" />
      <rect x={24} y={-20} width={10} height={24} rx={4} fill="#1B2436" />
      <rect x={-34} y={10} width={10} height={24} rx={4} fill="#1B2436" />
      <rect x={24} y={10} width={10} height={24} rx={4} fill="#1B2436" />
      <g stroke="#6B4423" strokeWidth={5} strokeLinecap="round" fill="none">
        <path d="M-12 -22 C-20 -30 -26 -34 -31 -43 M-21 -31 L-33 -31" />
        <path d="M12 -22 C20 -30 26 -34 31 -43 M21 -31 L33 -31" />
      </g>
      <rect x={-25} y={-24} width={50} height={62} rx={16} fill="#A8652C" stroke="#7D461A" strokeWidth={3} />
      <rect x={-14} y={8} width={28} height={20} rx={5} fill="#D9A066" />
      <circle cx={-10} cy={-10} r={5} fill="#FFFFFF" />
      <circle cx={10} cy={-10} r={5} fill="#FFFFFF" />
      <circle cx={-10} cy={-12} r={2.5} fill="#14213D" />
      <circle cx={10} cy={-12} r={2.5} fill="#14213D" />
      <circle cx={0} cy={-27} r={9} fill={COLOURS.red} />
      <circle cx={-3} cy={-30} r={2.6} fill="#FFFFFF" opacity={0.8} />
    </g>
  );
}

function Fir() {
  return (
    <g>
      <rect x={-6} y={26} width={12} height={14} fill="#7A4A1E" />
      <path d="M0 -40 L30 6 H-30 Z" fill="#238C55" />
      <path d="M0 -16 L36 30 H-36 Z" fill="#1B7747" />
      <path d="M0 -40 L10 -25 Q0 -20 -10 -25 Z" fill="#FFFFFF" />
    </g>
  );
}

function House() {
  return (
    <g>
      <rect x={-30} y={-8} width={60} height={46} fill="#C8553D" />
      <path d="M0 -44 L42 -6 H-42 Z" fill="#6B2737" />
      <path d="M0 -44 L42 -6 H30 Q15 -14 0 -30 Q-15 -14 -30 -6 H-42 Z" fill="#FFFFFF" />
      <rect x={-10} y={10} width={20} height={28} rx={3} fill="#5B3A1E" />
      <rect x={-25} y={2} width={11} height={11} fill="#FFD66B" />
      <rect x={14} y={2} width={11} height={11} fill="#FFD66B" />
    </g>
  );
}

function Gift() {
  return (
    <g>
      <rect x={-22} y={-10} width={44} height={34} rx={4} fill={COLOURS.red} />
      <rect x={-26} y={-18} width={52} height={13} rx={4} fill="#E8495D" />
      <rect x={-5} y={-18} width={10} height={42} fill="#F4B41A" />
      <path d="M0 -18 C-20 -36 -26 -18 0 -18 C20 -36 26 -18 0 -18" fill="none" stroke="#F4B41A" strokeWidth={6} />
    </g>
  );
}

const sameRef = (a: BlockRef | null, b: BlockRef) => a !== null && a.block === b.block && a.inner === b.inner;

export default function ReindeerCode() {
  const [mode, setMode] = useState<Mode>('arrows');
  const [index, setIndex] = useState(0);
  const [program, setProgram] = useState<Block[]>([]);
  /** The repeat block that new orders go into, or null for the end of the program. */
  const [inside, setInside] = useState<number | null>(null);
  const [run, setRun] = useState<{ frames: Frame[]; outcome: Outcome; at: number } | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const [parties, setParties] = useState(0);

  useEffect(() => setDone(readDone()), []);

  const levels = levelsOf(mode);
  const level = levels[index];
  const world = useMemo(() => readWorld(level), [level]);
  const blocks = countBlocks(program);
  const room = level.maxBlocks ?? 40;

  const running = run !== null && run.at < run.frames.length - 1;
  const frame: Frame = run ? run.frames[run.at] : { ...world.start, facing: level.facing, angle: level.facing * 90, gifts: 0, at: null, event: 'start' };
  const result = run && !running ? run.outcome : null;
  useStatus(`Level ${index + 1}: ${level.title}`, world.gifts.filter((_, i) => frame.gifts & (1 << i)).length, world.gifts.length);
  useAward('reindeer', result === 'home', level.id, `solved “${level.title}”`);

  // Show the next picture of the run.
  useEffect(() => {
    if (!run || run.at >= run.frames.length - 1) return;
    const timer = window.setTimeout(() => {
      const next = run.frames[run.at + 1];
      if (next.event === 'gift') sfx.good();
      else if (next.event === 'bump') sfx.oops();
      else if (next.event === 'home') sfx.win();
      else sfx.tick();
      setRun({ ...run, at: run.at + 1 });
    }, run.at === 0 ? 250 : STEP_MS);
    return () => window.clearTimeout(timer);
  }, [run]);

  // Home: remember the level and celebrate.
  useEffect(() => {
    if (result !== 'home') return;
    setParties((p) => p + 1);
    setDone((list) => {
      if (list.includes(level.id)) return list;
      const next = [...list, level.id];
      try {
        window.localStorage.setItem(DONE_KEY, JSON.stringify(next));
      } catch {
        // The ticks are then forgotten when the page closes.
      }
      return next;
    });
  }, [result, level.id]);

  const open = useCallback((nextMode: Mode, nextIndex: number) => {
    setMode(nextMode);
    setIndex(nextIndex);
    setProgram([]);
    setInside(null);
    setRun(null);
  }, []);

  /** Change the program: the robot goes back to the start. */
  const edit = useCallback((next: Block[]) => {
    setRun(null);
    setProgram(next);
  }, []);

  const add = useCallback(
    (command: Command) => {
      if (running || blocks >= room) return;
      sfx.tap();
      if (inside !== null) edit(program.map((b, i) => (i === inside && b.kind === 'repeat' ? { ...b, body: [...b.body, command] } : b)));
      else edit([...program, { kind: 'order', command }]);
    },
    [running, blocks, room, inside, program, edit],
  );

  const removeLast = useCallback(() => {
    if (running || program.length === 0) return;
    const last = program.length - 1;
    const target = inside ?? last;
    const block = program[target];
    if (block.kind === 'repeat' && block.body.length > 0 && inside !== null) {
      edit(program.map((b, i) => (i === target && b.kind === 'repeat' ? { ...b, body: b.body.slice(0, -1) } : b)));
      return;
    }
    setInside(null);
    edit(program.filter((_, i) => i !== target));
  }, [running, program, inside, edit]);

  const go = useCallback(() => {
    if (running) return;
    setInside(null);
    const { frames, outcome } = runProgram(level, program);
    if (outcome === 'empty') sfx.oops();
    setRun({ frames, outcome, at: 0 });
  }, [running, level, program]);

  // The keyboard works too (and with it a Makey Makey).
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const arrows: Record<string, Command> =
        mode === 'arrows'
          ? { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }
          : { ArrowUp: 'forward', ArrowLeft: 'turnLeft', ArrowRight: 'turnRight' };
      if (e.key in arrows) {
        e.preventDefault();
        if (!e.repeat) add(arrows[e.key]);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        removeLast();
      } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) go();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [mode, add, removeLast, go]);

  const removeAt = (at: BlockRef) => {
    if (running) return;
    sfx.tap();
    if (at.inner === null) {
      setInside(null);
      edit(program.filter((_, i) => i !== at.block));
    } else {
      edit(program.map((b, i) => (i === at.block && b.kind === 'repeat' ? { ...b, body: b.body.filter((_, j) => j !== at.inner) } : b)));
    }
  };

  /** One order in the program; tap it to take it out. */
  const chip = (command: Command, at: BlockRef, key: number) => {
    const Icon = ORDER_ICONS[command];
    const now = running && sameRef(frame.at, at);
    const bad = result === 'bump' && sameRef(frame.at, at);
    return (
      <button
        key={key}
        type="button"
        onClick={() => removeAt(at)}
        disabled={running}
        aria-label={`${ORDER_NAMES[command]}. Tap to take it out.`}
        title="Tap to take it out"
        className={`flex h-12 w-12 items-center justify-center rounded-xl text-white transition-transform focus:outline-none focus-visible:ring-4 focus-visible:ring-white ${now ? 'scale-110 ring-4 ring-xmas-gold' : ''} ${bad ? 'xmas-wobble ring-4 ring-white' : ''}`}
        style={{ background: bad ? '#D7263D' : orderColour(command) }}
      >
        <Icon size={26} strokeWidth={3} aria-hidden="true" />
      </button>
    );
  };

  const allDone = result === 'home' && index === levels.length - 1;
  const nextMode = MODES[MODES.findIndex((m) => m.value === mode) + 1];
  const say = result === null ? level.hint : result === 'home' ? 'Home safe, with every present!' : MESSAGES[result];

  return (
    <div className="flex flex-1 flex-col gap-4">
      <Confetti burst={parties} />
      <Choice label="Kind of level" value={mode} options={MODES} onChange={(m) => open(m, 0)} disabled={running} />
      <div role="group" aria-label="Level" className="flex justify-center gap-2">
        {levels.map((l, i) => (
          <button
            key={l.id}
            type="button"
            disabled={running}
            onClick={() => open(mode, i)}
            aria-label={`Level ${i + 1}: ${l.title}${done.includes(l.id) ? ', solved' : ''}`}
            aria-current={i === index}
            className={`flex h-12 w-12 items-center justify-center rounded-full font-festive text-lg font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-white ${
              i === index ? 'bg-xmas-gold text-xmas-ink' : done.includes(l.id) ? 'bg-[#1E7A4B] text-white' : 'bg-white/10 text-white ring-1 ring-inset ring-white/25'
            }`}
          >
            {done.includes(l.id) && i !== index ? <Check size={22} strokeWidth={3} aria-hidden="true" /> : i + 1}
          </button>
        ))}
      </div>

      <div className="grid flex-1 gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* The live TV shows the map and not the orders: they are the answer for the other groups. */}
        <div data-tv-view="" className="flex flex-col gap-3 self-start">
          <p aria-live="polite" className={`min-h-[3.5rem] rounded-2xl px-4 py-3 text-center font-festive text-lg font-medium leading-snug ${result && result !== 'home' ? 'bg-[#7A1F33]' : result === 'home' ? 'bg-[#1E7A4B]' : 'bg-white/10'}`}>
            {say}
          </p>
          <svg
            viewBox={`-6 -6 ${world.width * CELL + 12} ${world.height * CELL + 12}`}
            className="mx-auto block max-h-[52vh] w-full"
            role="img"
            aria-label={`${level.title}. A map of ${world.width} by ${world.height} squares.`}
          >
            {level.rows.flatMap((row, y) =>
              [...row].map((_, x) => <rect key={`${x}-${y}`} x={x * CELL + 3} y={y * CELL + 3} width={CELL - 6} height={CELL - 6} rx={14} fill={(x + y) % 2 ? '#DCE9FB' : '#EDF4FF'} />),
            )}
            <g transform={`translate(${world.house.x * CELL + 50} ${world.house.y * CELL + 50})`}>
              <House />
            </g>
            {world.trees.map((t) => (
              <g key={`${t.x}-${t.y}`} transform={`translate(${t.x * CELL + 50} ${t.y * CELL + 50})`}>
                <Fir />
              </g>
            ))}
            {world.gifts.map((g, i) => (
              <g
                key={`${g.x}-${g.y}`}
                transform={`translate(${g.x * CELL + 50} ${g.y * CELL + 50})`}
                opacity={frame.gifts & (1 << i) ? 0 : 1}
                style={{ transition: 'opacity 0.3s 0.25s' }}
              >
                <Gift />
              </g>
            ))}
            <g
              style={{
                transform: `translate(${frame.x * CELL + 50}px, ${frame.y * CELL + 50}px)`,
                transition: run && run.at > 0 ? `transform ${STEP_MS - 60}ms ease-in-out` : 'none',
              }}
            >
              <g style={{ transform: `rotate(${frame.angle}deg)`, transition: run && run.at > 0 ? 'transform 260ms ease-in-out' : 'none' }}>
                <g key={frame.event === 'bump' ? 'bump' : 'ok'} className={frame.event === 'bump' ? 'xmas-wobble' : ''}>
                  <Robot />
                </g>
              </g>
            </g>
          </svg>
        </div>

        <div className="flex flex-col gap-4">
          {result === 'home' ? (
            <div className="flex flex-col items-center gap-3 rounded-3xl bg-white/10 p-6 text-center">
              <p className="font-festive text-3xl font-bold">Well done!</p>
              {!allDone && (
                <Button calm onClick={() => open(mode, index + 1)}>
                  Next level
                </Button>
              )}
              {allDone && nextMode && (
                <Button calm onClick={() => open(nextMode.value, 0)}>
                  Try {nextMode.label}
                </Button>
              )}
              {allDone && !nextMode && <p className="text-white/85">You solved the hardest level. Can you explain it to somebody?</p>}
              <Button calm look="plain" onClick={() => setRun(null)}>
                Show my program
              </Button>
            </div>
          ) : (
            <>
              <div role="group" aria-label="Orders" className={mode === 'arrows' ? 'mx-auto grid grid-cols-3 gap-2' : 'flex flex-wrap justify-center gap-2'}>
                {COMMANDS[mode].map((c) => {
                  const Icon = ORDER_ICONS[c];
                  const seat = { up: 'col-start-2', left: 'col-start-1 row-start-2', right: 'col-start-3 row-start-2', down: 'col-start-2 row-start-2' }[c as string] ?? '';
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => add(c)}
                      disabled={running || blocks >= room}
                      aria-label={ORDER_NAMES[c]}
                      className={`flex min-h-[64px] min-w-[72px] flex-col items-center justify-center rounded-2xl px-3 py-2 text-white shadow-lg transition-transform active:scale-95 disabled:opacity-40 focus:outline-none focus-visible:ring-4 focus-visible:ring-white ${seat}`}
                      style={{ background: orderColour(c) }}
                    >
                      <Icon size={30} strokeWidth={3} aria-hidden="true" />
                      {mode !== 'arrows' && <span className="font-festive text-sm font-semibold">{ORDER_NAMES[c]}</span>}
                    </button>
                  );
                })}
                {mode === 'repeat' && (
                  <button
                    type="button"
                    disabled={running || inside !== null || blocks >= room}
                    onClick={() => {
                      sfx.tap();
                      setInside(program.length);
                      edit([...program, { kind: 'repeat', times: 2, body: [] }]);
                    }}
                    className="flex min-h-[64px] min-w-[72px] flex-col items-center justify-center rounded-2xl bg-xmas-gold px-3 py-2 text-xmas-ink shadow-lg transition-transform active:scale-95 disabled:opacity-40 focus:outline-none focus-visible:ring-4 focus-visible:ring-white"
                  >
                    <Repeat size={30} strokeWidth={3} aria-hidden="true" />
                    <span className="font-festive text-sm font-semibold">Repeat</span>
                  </button>
                )}
              </div>

              <div className="rounded-3xl bg-black/25 p-3">
                <div className="mb-2 flex items-center justify-between px-1 text-sm text-white/85">
                  <span className="font-festive font-semibold">My program</span>
                  {level.maxBlocks !== undefined && (
                    <span className={blocks >= room ? 'font-semibold text-xmas-gold' : ''}>
                      {blocks} of {level.maxBlocks} blocks
                    </span>
                  )}
                </div>
                <div className="flex min-h-[56px] flex-wrap items-start gap-2">
                  {program.length === 0 && <p className="px-1 py-3 text-white/70">Tap the orders above. They line up here.</p>}
                  {program.map((b, i) =>
                    b.kind === 'order' ? (
                      chip(b.command, { block: i, inner: null }, i)
                    ) : (
                      <div key={i} className={`rounded-2xl border-4 p-2 ${inside === i ? 'border-xmas-gold bg-white/10' : 'border-[#B98212] bg-black/20'}`}>
                        <div className="mb-2 flex items-center gap-1.5 font-festive font-semibold">
                          <Repeat size={18} aria-hidden="true" />
                          <button
                            type="button"
                            disabled={running || b.times <= 2}
                            aria-label="Repeat fewer times"
                            onClick={() => edit(program.map((x, j) => (j === i ? { ...b, times: b.times - 1 } : x)))}
                            className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/15 disabled:opacity-40"
                          >
                            <Minus size={18} aria-hidden="true" />
                          </button>
                          <span className="min-w-[4.5rem] text-center">{b.times} times</span>
                          <button
                            type="button"
                            disabled={running || b.times >= MAX_TIMES}
                            aria-label="Repeat more times"
                            onClick={() => edit(program.map((x, j) => (j === i ? { ...b, times: b.times + 1 } : x)))}
                            className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/15 disabled:opacity-40"
                          >
                            <Plus size={18} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={running}
                            aria-label="Take the repeat out"
                            onClick={() => removeAt({ block: i, inner: null })}
                            className="ml-1 flex h-10 w-10 items-center justify-center rounded-lg hover:bg-white/15 disabled:opacity-40"
                          >
                            <X size={18} aria-hidden="true" />
                          </button>
                        </div>
                        <div className="flex min-h-[48px] flex-wrap gap-2">
                          {b.body.map((c, j) => chip(c, { block: i, inner: j }, j))}
                          {b.body.length === 0 && <span className="self-center px-1 text-sm text-white/75">{inside === i ? 'Now tap the orders to repeat.' : 'Empty'}</span>}
                        </div>
                        <button
                          type="button"
                          disabled={running}
                          onClick={() => setInside(inside === i ? null : i)}
                          className="mt-2 min-h-[40px] w-full rounded-lg bg-white/15 px-3 font-festive text-sm font-semibold hover:bg-white/25 disabled:opacity-40"
                        >
                          {inside === i ? 'Close this repeat' : 'Add orders inside'}
                        </button>
                      </div>
                    ),
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {running ? (
                  <Button calm look="berry" className="col-span-2 text-lg" onClick={() => setRun(null)}>
                    <Square size={20} aria-hidden="true" /> Stop
                  </Button>
                ) : (
                  <Button calm look="pine" className="col-span-2 text-lg" onClick={go}>
                    <Play size={22} aria-hidden="true" /> Go
                  </Button>
                )}
                <Button look="plain" onClick={removeLast} disabled={running || program.length === 0}>
                  <Undo2 size={20} aria-hidden="true" /> Last one out
                </Button>
                <Button
                  look="plain"
                  disabled={running || program.length === 0}
                  onClick={() => {
                    setInside(null);
                    edit([]);
                  }}
                >
                  <Eraser size={20} aria-hidden="true" /> Clear all
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
