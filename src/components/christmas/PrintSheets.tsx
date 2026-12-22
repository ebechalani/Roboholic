'use client';

/** What comes out of the printer: the plan of a group, and the cards for bingo, quiz, hunt and workshop. */
import { ROOMS, type EscapeSet } from '@/lib/christmas/escape';
import { HUNT_CARDS, HUNT_SHIFT } from '@/lib/christmas/hunt';
import type { BingoCard, BingoSize } from '@/lib/christmas/pictures';
import { KINDS, planClock, type AgePlan } from '@/lib/christmas/plan';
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
      {/* Two cards on a sheet. */}
      {HUNT_CARDS.map((c, i) => (
        <section key={c.place} style={newPage(i % 2 === 0 ? i : 0)} className="flex h-[128mm] flex-col justify-between border-b border-dashed border-gray-400 pb-[6mm] pt-[4mm] text-black last:border-0">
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
