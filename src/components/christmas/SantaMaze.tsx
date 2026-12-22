'use client';

/** Santa's Maze (ages 4–12): collect the presents, then go home. Finger, mouse, buttons or arrow keys. */
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Footprints } from 'lucide-react';
import { MAZE_LEVELS, follow, makeMaze, neighbour, route, type Dir, type Maze, type MazeLevel } from '@/lib/christmas/maze';
import { Button, Choice, Confetti, clock, useRest, useStill } from './kit';
import { sfx } from './sound';
import { useAward, useStatus } from './tv/onair';

const S = 60; // side of a square

interface Walk {
  maze: Maze;
  here: number;
  got: number[];
  steps: number;
  done: boolean;
}

const newWalk = (level: MazeLevel): Walk => {
  const maze = makeMaze(level, Math.random);
  return { maze, here: maze.start, got: [], steps: 0, done: false };
};

/** The hedges, as one path. */
function hedges(m: Maze): string {
  let d = `M0 0 H${m.cols * S} V${m.rows * S} H0 Z`;
  for (let c = 0; c < m.cols * m.rows; c++) {
    const x = (c % m.cols) * S;
    const y = Math.floor(c / m.cols) * S;
    if (!m.right[c] && c % m.cols < m.cols - 1) d += ` M${x + S} ${y} v${S}`;
    if (!m.below[c] && y < (m.rows - 1) * S) d += ` M${x} ${y + S} h${S}`;
  }
  return d;
}

const ARROWS: readonly { dir: Dir; name: string; Icon: typeof ArrowUp }[] = [
  { dir: 'left', name: 'Left', Icon: ArrowLeft },
  { dir: 'up', name: 'Up', Icon: ArrowUp },
  { dir: 'down', name: 'Down', Icon: ArrowDown },
  { dir: 'right', name: 'Right', Icon: ArrowRight },
];

export default function SantaMaze() {
  const [level, setLevel] = useState<MazeLevel>('small');
  const [walk, setWalk] = useState<Walk>(() => newWalk('small'));
  const [seconds, setSeconds] = useState(0);
  const [help, setHelp] = useState<number[]>([]);
  const [parties, setParties] = useState(0);
  const svg = useRef<SVGSVGElement>(null);
  useStill(svg);
  /** The fingers on the maze: where each of them came down, and how far away from there it has been. Santa follows one of them. */
  const fingers = useRef(new Map<number, { x: number; y: number; far: number }>());
  const leader = useRef<number | null>(null);
  // Fingers and keys can be faster than the drawing: the walk itself is always up to date here.
  const latest = useRef(walk);

  const start = useCallback((l: MazeLevel) => {
    latest.current = newWalk(l);
    setWalk(latest.current);
    setLevel(l);
    setSeconds(0);
    setHelp([]);
  }, []);

  const go = useCallback((squares: readonly number[]) => {
    let w = latest.current;
    if (w.done || squares.length === 0) return;
    for (const here of squares) {
      const gift = w.maze.gifts.includes(here) && !w.got.includes(here);
      const got = gift ? [...w.got, here] : w.got;
      const done = here === w.maze.home && got.length === w.maze.gifts.length;
      w = { ...w, here, got, steps: w.steps + 1, done };
      if (done) {
        sfx.win();
        setParties((p) => p + 1);
        break;
      }
      if (gift) sfx.star();
      else if (here === w.maze.home) sfx.oops();
    }
    latest.current = w;
    setWalk(w);
    // The dots stay as long as Santa walks on them.
    const { here } = w;
    setHelp((way) => (way.includes(here) ? way.slice(way.indexOf(here) + 1) : []));
  }, []);

  const step = useCallback(
    (dir: Dir) => {
      const next = neighbour(latest.current.maze, latest.current.here, dir);
      if (next !== null) go([next]);
    },
    [go],
  );

  useEffect(() => {
    const keys: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
    const down = (e: KeyboardEvent) => {
      if (!(e.key in keys)) return;
      e.preventDefault();
      step(keys[e.key]);
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [step]);

  const walking = walk.steps > 0 && !walk.done;
  useEffect(() => {
    if (!walking) return;
    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [walking]);

  const { maze, here, got, done } = walk;
  useStatus(done ? `Home in ${clock(seconds)}` : got.length < maze.gifts.length ? `${got.length} of ${maze.gifts.length} presents` : 'On the way home', got.length + (done ? 1 : 0), maze.gifts.length + 1);
  useAward('maze', done, Object.keys(MAZE_LEVELS).indexOf(level) + 1, `finished the ${MAZE_LEVELS[level].label.toLowerCase()} maze in ${clock(seconds)}`);
  // The arrow that brought Santa home is where "Next maze" appears.
  const { resting } = useRest(done ? 'home' : 'walking', 1500);
  /** Column and row under a finger. */
  const at = (e: ReactPointerEvent): [number, number] => {
    const box = svg.current!.getBoundingClientRect();
    const col = Math.max(0, Math.min(maze.cols - 1, Math.floor(((e.clientX - box.left) / box.width) * maze.cols)));
    const row = Math.max(0, Math.min(maze.rows - 1, Math.floor(((e.clientY - box.top) / box.height) * maze.rows)));
    return [col, row];
  };
  const point = ([col, row]: [number, number]) => go(follow(latest.current.maze, latest.current.here, row * maze.cols + col));
  const letGo = (e: ReactPointerEvent) => {
    fingers.current.delete(e.pointerId);
    if (leader.current === e.pointerId) leader.current = null;
  };
  const middle = (c: number) => ({ x: (c % maze.cols) * S + S / 2, y: Math.floor(c / maze.cols) * S + S / 2 });
  const missing = maze.gifts.length - got.length;

  /** Show the first steps to the nearest present, or home. */
  const showWay = () => {
    const goals = missing > 0 ? maze.gifts.filter((g) => !got.includes(g)) : [maze.home];
    const ways = goals.map((g) => route(maze, here, g)).sort((a, b) => a.length - b.length);
    setHelp(ways[0].slice(1, 6));
    sfx.tap();
  };

  return (
    <div className="flex flex-1 flex-col items-center gap-4">
      <Confetti burst={parties} />
      <p aria-live="polite" className="min-h-[2rem] text-center font-festive text-xl font-semibold">
        {done
          ? `Home! ${walk.steps} steps in ${clock(seconds)}`
          : missing > 0
            ? `${missing} ${missing === 1 ? 'present is' : 'presents are'} still in the maze`
            : 'All presents found. Now go home!'}
      </p>
      <div className="w-full" style={{ maxWidth: `min(100%, calc((var(--screen) - 18.5rem) * ${(maze.cols / maze.rows).toFixed(3)}))`, minWidth: 'min(100%, 20rem)' }}>
        <svg
          data-tv-view=""
          ref={svg}
          viewBox={`-6 -6 ${maze.cols * S + 12} ${maze.rows * S + 12}`}
          role="img"
          aria-label="A maze with Santa, presents and a house"
          className="block w-full touch-none rounded-2xl bg-[#EAF3FF]"
          onPointerDown={(e) => {
            const [col, row] = at(e);
            const { here } = latest.current;
            e.currentTarget.setPointerCapture(e.pointerId);
            fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY, far: 0 });
            // A second touch is the hand that comes to rest on the glass, unless it is on Santa or right next to him.
            if (leader.current !== null && Math.max(Math.abs((here % maze.cols) - col), Math.abs(Math.floor(here / maze.cols) - row)) > 1) return;
            leader.current = e.pointerId;
            point([col, row]);
          }}
          onPointerMove={(e) => {
            const mine = fingers.current.get(e.pointerId);
            if (!mine) return;
            mine.far = Math.max(mine.far, Math.hypot(e.clientX - mine.x, e.clientY - mine.y));
            // Sometimes the hand was there first. It rests, so the finger soon comes farther.
            const first = leader.current === null ? undefined : fingers.current.get(leader.current);
            if (first && mine.far > first.far + 40) leader.current = e.pointerId;
            if (leader.current === e.pointerId) point(at(e));
          }}
          onPointerUp={letGo}
          onPointerCancel={letGo}
        >
          <path d={hedges(maze)} fill="none" stroke="#15603A" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
          {/* The baseline stands on every text: Safari does not hand it down from a group. */}
          <g textAnchor="middle" fontSize={38} aria-hidden="true">
            <text {...middle(maze.home)} dominantBaseline="central" opacity={missing > 0 ? 0.55 : 1}>
              🏠
            </text>
            {maze.gifts
              .filter((g) => !got.includes(g))
              .map((g) => (
                <text key={g} {...middle(g)} dominantBaseline="central">
                  🎁
                </text>
              ))}
            {help.map((c) => (
              <circle key={c} cx={middle(c).x} cy={middle(c).y} r={9} fill="#F4B41A" stroke="#14213D" strokeWidth={2.5} />
            ))}
            <text {...middle(here)} dominantBaseline="central" fontSize={44}>
              🎅
            </text>
          </g>
        </svg>
      </div>
      <div className={`flex flex-wrap items-center justify-center gap-2 ${done ? resting : ''}`}>
        {done ? (
          <Button size="big" onClick={() => start(level)}>
            Next maze
          </Button>
        ) : (
          <>
            {ARROWS.map(({ dir, name, Icon }) => (
              <Button key={dir} look="plain" size="icon" className="min-w-[56px]" aria-label={name} onClick={() => step(dir)}>
                <Icon size={24} aria-hidden="true" />
              </Button>
            ))}
            <Button look="plain" onClick={showWay}>
              <Footprints size={20} aria-hidden="true" /> Help me
            </Button>
            <Button look="plain" onClick={() => start(level)}>
              Another maze
            </Button>
          </>
        )}
      </div>
      <Choice
        label="How big"
        value={level}
        options={(Object.keys(MAZE_LEVELS) as MazeLevel[]).map((l) => ({ value: l, label: MAZE_LEVELS[l].label, note: MAZE_LEVELS[l].ages }))}
        onChange={start}
      />
    </div>
  );
}
