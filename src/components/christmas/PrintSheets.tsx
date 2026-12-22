'use client';

/** What comes out of the printer: the plan of a group, and the cards for bingo, quiz, hunt and workshop, the puzzles and the paper games. */
import { ROOMS, type EscapeSet } from '@/lib/christmas/escape';
import { HUNT_CARDS, HUNT_SHIFT } from '@/lib/christmas/hunt';
import { PAPER_GAMES } from '@/lib/christmas/paper';
import type { BingoCard, BingoSize, Picture } from '@/lib/christmas/pictures';
import { KINDS, planClock, type AgePlan } from '@/lib/christmas/plan';
import { boxWidth, type CountSheet, type Sudoku, type WordSearch } from '@/lib/christmas/puzzles';
import PuzzleView from './PuzzleView';

/** Every page after the first starts on a new sheet. */
const newPage = (i: number) => ({ breakBefore: i === 0 ? ('auto' as const) : ('page' as const) });
const together = { breakInside: 'avoid' as const };

export function PlanSheet({ plan, start }: { plan: AgePlan; start: string }) {
  const clock = planClock(plan, start);
  return (
    <div className="text-[10.5pt] leading-snug text-black">
      <h1 className="font-festive text-[20pt] font-bold">Christmas Camp: {plan.title}</h1>
      <p className="mb-3">{plan.intro}</p>
      {plan.activities.map((a, i) => (
        <section key={a.title} style={together} className="border-t border-gray-400 py-2">
          <h2 className="text-[12.5pt] font-bold">
            {clock[i][0]}–{clock[i][1]} · {a.title} <span className="font-normal text-gray-600">({a.minutes} min, {KINDS[a.kind].label.toLowerCase()})</span>
          </h2>
          <p className="italic">{a.goal}</p>
          <p>
            <strong>You need:</strong> {a.needs.join('. ')}.
          </p>
          <ol className="list-decimal pl-5">
            {a.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          {a.safety && (
            <p className="border-l-4 border-black pl-2">
              <strong>Safety:</strong> {a.safety}
            </p>
          )}
          {a.easier && (
            <p>
              <strong>Easier:</strong> {a.easier}
            </p>
          )}
          {a.harder && (
            <p>
              <strong>Harder:</strong> {a.harder}
            </p>
          )}
          {a.without && (
            <p>
              <strong>No kit?</strong> {a.without}
            </p>
          )}
        </section>
      ))}
    </div>
  );
}

export function BingoSheet({ cards, size }: { cards: readonly BingoCard[]; size: BingoSize }) {
  return (
    <div className="grid grid-cols-2 gap-x-[8mm] gap-y-[10mm]">
      {cards.map((card, i) => (
        <div key={i} style={together}>
          <p className="mb-1 text-center font-festive text-[15pt] font-bold text-black">Christmas Bingo</p>
          <div className="grid border-2 border-black" style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}>
            {card.map((p) => (
              <div key={p.id} className="flex aspect-square flex-col items-center justify-center border border-black">
                <span style={{ fontSize: size === 3 ? '36pt' : '25pt', lineHeight: 1.1 }}>{p.emoji}</span>
                <span className="font-festive font-semibold text-black" style={{ fontSize: size === 3 ? '11pt' : '8.5pt' }}>
                  {p.word}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The cards a team holds up in the quiz: one page for each team, to cut into four. */
export function AnswerSheet({ teams }: { teams: number }) {
  return (
    <div>
      {Array.from({ length: teams }, (_, t) => (
        <div key={t} style={newPage(t)} className="grid h-[250mm] grid-cols-2 grid-rows-2">
          {['A', 'B', 'C', 'D'].map((letter) => (
            <div key={letter} className="flex items-center justify-center border border-dashed border-gray-400 font-festive font-bold leading-none text-black" style={{ fontSize: '260pt' }}>
              {letter}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function HuntSheet() {
  return (
    <div>
      {/* Two cards on a sheet, also on American paper, which is a little shorter. */}
      {HUNT_CARDS.map((c, i) => (
        <section key={c.place} style={newPage(i % 2 === 0 ? i : 0)} className="flex h-[126mm] flex-col justify-between border-b border-dashed border-gray-400 pb-[6mm] pt-[4mm] text-black last:border-0">
          <div className="flex items-start justify-between">
            <h2 className="font-festive text-[20pt] font-bold">The Great Present Hunt</h2>
            <p className="max-w-[60mm] text-right text-[8.5pt] text-gray-600">Coach: stick this card at: {c.place}</p>
          </div>
          <div className="grid grid-cols-2 gap-[6mm]">
            <div className="rounded-xl border-2 border-black p-[4mm] text-center">
              <p className="text-[11pt] font-bold">Little ones: count the bells</p>
              <p className="mt-2 text-[27pt] leading-tight">{'🔔'.repeat(c.bells)}</p>
              <p className="text-[9.5pt]">They say which place the letter goes.</p>
            </div>
            <div className="rounded-xl border-2 border-black p-[4mm] text-center">
              <p className="text-[11pt] font-bold">Oldest ones: decode the letter</p>
              <p className="mt-1 font-mono text-[34pt] font-bold leading-tight">{c.secret}</p>
              <p className="text-[9.5pt]">Go {HUNT_SHIFT} letters back in the alphabet.</p>
            </div>
          </div>
          <div className="rounded-xl border-2 border-black p-[4mm]">
            <p className="text-[11pt] font-bold">Everybody else: where is the next card?</p>
            <p className="mt-1 font-festive text-[16pt] font-medium leading-snug">{c.riddle}</p>
          </div>
        </section>
      ))}
    </div>
  );
}

export function LockSheet({ set }: { set: EscapeSet }) {
  return (
    <div>
      {ROOMS[set].locks.map((l, i) => (
        <section key={l.id} style={newPage(i)} className="flex flex-col gap-[8mm] pt-[6mm] text-black">
          <div className="text-center">
            <p className="font-festive text-[14pt] font-semibold">The Locked Workshop · card {i + 1}</p>
            <h2 className="font-festive text-[26pt] font-bold">{l.title}</h2>
            <p className="mx-auto mt-2 max-w-[150mm] text-[13pt] leading-relaxed">{l.task}</p>
          </div>
          {/* A team reads it together, so it is larger than on the screen. */}
          <div style={{ zoom: 1.35 }}>
            <PuzzleView puzzle={l.puzzle} />
          </div>
        </section>
      ))}
    </div>
  );
}

/** Title and name line on top of a puzzle. The number shows which answer page belongs to it. */
function PuzzleHead({ title, n, task, answer }: { title: string; n: number; task: string; answer: boolean }) {
  return (
    <div className="mb-[6mm]">
      <div className="flex items-end justify-between gap-[8mm]">
        <h2 className="font-festive text-[22pt] font-bold">
          {title} <span className="text-[16pt]">No. {n}</span>
        </h2>
        <p className="whitespace-nowrap text-[11pt]">{answer ? <strong>ANSWERS, for the coach</strong> : 'Name: ______________________'}</p>
      </div>
      {!answer && <p className="text-[13pt]">{task}</p>}
    </div>
  );
}

function WordSearchPage({ puzzle, n, answer }: { puzzle: WordSearch; n: number; answer: boolean }) {
  return (
    <div>
      <PuzzleHead title="Christmas word search" n={n} task="Find the words and circle them." answer={answer} />
      <div className="mx-auto grid max-w-[165mm] border-2 border-black" style={{ gridTemplateColumns: `repeat(${puzzle.size}, minmax(0, 1fr))` }}>
        {puzzle.letters.map((l, i) => (
          <span
            key={i}
            className={`flex aspect-square items-center justify-center font-mono ${answer ? (puzzle.used[i] ? 'border border-black font-bold' : 'text-gray-300') : 'font-semibold'}`}
            style={{ fontSize: `${Math.round(250 / puzzle.size)}pt` }}
          >
            {l}
          </span>
        ))}
      </div>
      <ul className="mx-auto mt-[8mm] flex max-w-[165mm] flex-wrap justify-center gap-x-[8mm] gap-y-[3mm] font-festive text-[14pt] font-semibold">
        {[...puzzle.words].sort().map((w) => (
          <li key={w}>☐ {w}</li>
        ))}
      </ul>
    </div>
  );
}

export function WordSearchSheet({ puzzles }: { puzzles: readonly WordSearch[] }) {
  const pages = [false, true].flatMap((answer) => puzzles.map((puzzle, i) => ({ puzzle, n: i + 1, answer })));
  return (
    <div className="text-black">
      {pages.map((p, i) => (
        <section key={i} style={newPage(i)}>
          <WordSearchPage {...p} />
        </section>
      ))}
    </div>
  );
}

/** One drawing, so that every line is straight: thin between the squares, thick between the boxes. */
function SudokuGrid({ sudoku, answer }: { sudoku: Sudoku; answer: boolean }) {
  const { size, pictures } = sudoku;
  const bw = boxWidth(size);
  const side = size * 100;
  const lines = Array.from({ length: size - 1 }, (_, i) => i + 1);
  const thick = (on: boolean) => (on ? 9 : 2.5);
  return (
    <svg viewBox={`-5 -5 ${side + 10} ${side + 10}`} className="mx-auto block w-[150mm]" aria-hidden="true">
      {(answer ? sudoku.answer : sudoku.given).map(
        (v, i) =>
          v !== null && (
            <text key={i} x={(i % size) * 100 + 50} y={Math.floor(i / size) * 100 + 53} textAnchor="middle" dominantBaseline="central" fontSize={66}>
              {pictures[v].emoji}
            </text>
          ),
      )}
      <g stroke="#000000">
        {lines.map((n) => (
          <path key={`down-${n}`} d={`M${n * 100} 0 V${side}`} strokeWidth={thick(n % bw === 0)} />
        ))}
        {lines.map((n) => (
          <path key={`across-${n}`} d={`M0 ${n * 100} H${side}`} strokeWidth={thick(n % 2 === 0)} />
        ))}
        <rect width={side} height={side} fill="none" strokeWidth={9} />
      </g>
    </svg>
  );
}

export function SudokuSheet({ puzzles }: { puzzles: readonly Sudoku[] }) {
  const pages = [false, true].flatMap((answer) => puzzles.map((sudoku, i) => ({ sudoku, n: i + 1, answer })));
  return (
    <div className="text-black">
      {pages.map(({ sudoku, n, answer }, i) => (
        <section key={i} style={newPage(i)}>
          <PuzzleHead title="Christmas sudoku" n={n} task="Draw the missing pictures. In every row, every column and every thick box, each picture comes once." answer={answer} />
          <p className="mb-[6mm] text-center text-[32pt] leading-none">{sudoku.pictures.map((p) => p.emoji).join(' ')}</p>
          <SudokuGrid sudoku={sudoku} answer={answer} />
        </section>
      ))}
    </div>
  );
}

function CountPage({ sheet, n, answer }: { sheet: CountSheet; n: number; answer: boolean }) {
  return (
    <div>
      <PuzzleHead title="How many can you count?" n={n} task="Count the pictures and write the number." answer={answer} />
      {!answer && (
        <div className="flex min-h-[135mm] flex-wrap content-around justify-around gap-[7mm] rounded-2xl border-2 border-black p-[6mm]">
          {sheet.scene.map((p: Picture, i) => (
            // A little up, down and to the side, so they do not stand in rows.
            <span key={i} className="text-[40pt] leading-none" style={{ transform: `translate(${((i * 7) % 5) - 2}mm, ${((i * 11) % 7) - 3}mm) rotate(${((i * 13) % 31) - 15}deg)` }}>
              {p.emoji}
            </span>
          ))}
        </div>
      )}
      <div className="mt-[8mm] grid grid-cols-4 gap-[5mm]">
        {sheet.counts.map((c) => (
          <div key={c.picture.id} className="flex flex-col items-center gap-[3mm]">
            <span className="text-[40pt] leading-none">{c.picture.emoji}</span>
            <span className="flex h-[24mm] w-[24mm] items-center justify-center rounded-xl border-2 border-black font-festive text-[36pt] font-bold">{answer ? c.n : ''}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CountingSheet({ sheets }: { sheets: readonly CountSheet[] }) {
  return (
    <div className="text-black">
      {sheets.map((s, i) => (
        <section key={i} style={newPage(i)}>
          <CountPage sheet={s} n={i + 1} answer={false} />
        </section>
      ))}
      {/* The answers are short: they share pages. */}
      <section style={newPage(1)}>
        {sheets.map((s, i) => (
          <div key={i} style={together} className="mb-[8mm]">
            <CountPage sheet={s} n={i + 1} answer />
          </div>
        ))}
      </section>
    </div>
  );
}

export function PaperGamesSheet() {
  return (
    <div className="text-[11pt] leading-snug text-black">
      <h1 className="mb-2 font-festive text-[20pt] font-bold">Ten games with paper and pencils</h1>
      {PAPER_GAMES.map((g) => (
        <section key={g.title} style={together} className="border-t border-gray-400 py-2">
          <h2 className="text-[13pt] font-bold">
            {g.title} <span className="font-normal text-gray-600">({g.ages}, {g.minutes} min)</span>
          </h2>
          <p>
            <strong>You need:</strong> {g.needs}.
          </p>
          <ol className="list-decimal pl-5">
            {g.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
