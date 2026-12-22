'use client';

/** Draws a puzzle of the Locked Workshop: on the screen, and on the printed cards. */
import type { Puzzle } from '@/lib/christmas/escape';

const WORTH = [8, 4, 2, 1];
const TILE = 'inline-flex h-12 min-w-[2.75rem] items-center justify-center rounded-lg bg-xmas-ink px-2 font-mono text-2xl font-bold text-white print:border-2 print:border-xmas-ink print:bg-white print:text-xmas-ink';

function LightBulb({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 48 58" className="mx-auto h-14 w-12" role="img" aria-label={on ? 'lit' : 'dark'}>
      {on && (
        <g stroke="#E39A0B" strokeWidth={3} strokeLinecap="round">
          <path d="M24 1 V6 M4 9 L8 13 M44 9 L40 13 M1 27 H5 M47 27 H43" />
        </g>
      )}
      <path d="M24 9 C13 9 8 17 8 25 C8 33 16 36 17 43 H31 C32 36 40 33 40 25 C40 17 35 9 24 9 Z" fill={on ? '#FFD24D' : '#FFFFFF'} stroke="#14213D" strokeWidth={2.5} />
      <path d="M18 47 H30 M19 52 H29" stroke="#14213D" strokeWidth={3} strokeLinecap="round" />
    </svg>
  );
}

const TURN_WORDS = { left: 'Turn left. ', right: 'Turn right. ' } as const;

export default function PuzzleView({ puzzle }: { puzzle: Puzzle }) {
  switch (puzzle.kind) {
    case 'sums':
      return (
        <div className="flex flex-col items-center gap-2 text-3xl sm:text-4xl">
          {puzzle.lines.map((l, i) => (
            <p key={i} className="whitespace-nowrap font-festive font-semibold">
              {l.terms.join(' + ')} = {l.total}
            </p>
          ))}
          <p className="mt-3 rounded-2xl bg-[#F6E7C6] px-6 py-2 print:border-2 print:border-xmas-ink print:bg-white">
            {puzzle.ask.join(' ')} <span className="font-festive font-semibold">= ? ? ?</span>
          </p>
        </div>
      );
    case 'cipher':
      return (
        <div className="flex flex-col items-center gap-5">
          <div className="flex flex-wrap justify-center gap-x-5 gap-y-2" aria-label={`Secret message: ${puzzle.secret}`}>
            {puzzle.secret.split(' ').map((word, i) => (
              <span key={i} className="flex gap-1" aria-hidden="true">
                {[...word].map((c, j) => (
                  <span key={j} className={TILE}>
                    {c}
                  </span>
                ))}
              </span>
            ))}
          </div>
          <p className="whitespace-nowrap text-center font-mono text-[0.8rem] tracking-[0.12em] sm:text-xl sm:tracking-[0.25em]">ABCDEFGHIJKLMNOPQRSTUVWXYZ</p>
        </div>
      );
    case 'bulbs':
      return (
        <table className="mx-auto border-separate border-spacing-x-3 border-spacing-y-1 text-center font-festive text-xl font-semibold">
          <thead>
            <tr>
              {WORTH.map((w) => (
                <th key={w} scope="col" className="w-14">
                  {w}
                </th>
              ))}
              <th className="w-16" />
            </tr>
          </thead>
          <tbody>
            {puzzle.rows.map((row, i) => (
              <tr key={i}>
                {row.map((on, j) => (
                  <td key={j}>
                    <LightBulb on={on === 1} />
                  </td>
                ))}
                <td>= ?</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'floor':
      return (
        <div className="flex flex-col items-center justify-center gap-6 sm:flex-row sm:items-start">
          <table className="border-collapse font-festive text-2xl font-bold" aria-label="The floor of letters">
            <tbody>
              {puzzle.letters.map((row, y) => (
                <tr key={y}>
                  {[...row].map((c, x) => {
                    const start = x === puzzle.start.x && y === puzzle.start.y;
                    return (
                      <td key={x} className={`h-12 w-12 border-2 border-xmas-ink text-center sm:h-14 sm:w-14 ${start ? 'bg-xmas-gold' : 'bg-white'}`}>
                        {start ? (
                          <svg viewBox="0 0 40 40" className="mx-auto h-9 w-9" role="img" aria-label="Start, looking up" style={{ transform: `rotate(${puzzle.facing * 90}deg)` }}>
                            <path d="M20 5 L33 22 H25 V35 H15 V22 H7 Z" fill="#14213D" />
                          </svg>
                        ) : (
                          c
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <ol className="max-w-xs list-decimal space-y-2 pl-6 text-lg">
            {puzzle.orders.map((o, i) => (
              <li key={i}>
                {o.turn ? TURN_WORDS[o.turn] : ''}Go forward {o.steps} {o.steps === 1 ? 'square' : 'squares'}. Write down the letter.
              </li>
            ))}
          </ol>
        </div>
      );
    case 'shelf':
      return (
        <div className="flex flex-col items-center gap-5">
          <ul className="flex flex-wrap justify-center gap-3" aria-label="The presents, not in the right order">
            {puzzle.presents.map((p) => (
              <li key={p.name} className="flex flex-col items-center gap-1 font-festive font-semibold">
                <span className="flex h-16 w-16 items-center justify-center rounded-xl text-3xl font-bold print:border-2 print:border-xmas-ink" style={{ background: p.colour, color: p.name === 'gold' ? '#14213D' : '#FFFFFF' }}>
                  {p.number}
                </span>
                {p.name}
              </li>
            ))}
          </ul>
          <ul className="max-w-xl list-disc space-y-1.5 pl-6 text-lg">
            {puzzle.clues.map((c) => (
              <li key={c.text}>{c.text}</li>
            ))}
          </ul>
        </div>
      );
    case 'code':
      return (
        <div className="flex flex-col items-center gap-3">
          <pre className="max-w-full overflow-x-auto rounded-2xl bg-xmas-ink px-6 py-4 text-base leading-relaxed text-[#E7F0FF] sm:text-xl print:border-2 print:border-xmas-ink print:bg-white print:text-xmas-ink">
            <code>{puzzle.code}</code>
          </pre>
          <p className="text-center font-festive text-lg font-semibold">
            {puzzle.language}: {puzzle.question}
          </p>
        </div>
      );
    case 'hex':
      return (
        <div className="flex justify-center gap-3">
          {puzzle.bytes.map((b, i) => (
            <span key={i} className={`${TILE} h-16 min-w-[4rem] text-3xl`}>
              {b}
            </span>
          ))}
        </div>
      );
    case 'gates':
      return (
        <div className="flex flex-col items-center gap-6 lg:flex-row lg:justify-center lg:gap-12">
          <table className="border-collapse text-lg">
            <caption className="mb-2 font-festive font-semibold">The bulbs</caption>
            <tbody>
              {puzzle.bulbs.map((b, i) => (
                <tr key={b.text} className="border-t border-[#D9CDB4]">
                  <td className="py-1.5 pr-4">
                    is worth <strong className="font-festive text-xl">{WORTH[i]}</strong>
                  </td>
                  <td className="py-1.5">
                    lit when <code className="rounded bg-xmas-ink px-2 py-0.5 font-bold text-white print:border print:border-xmas-ink print:bg-white print:text-xmas-ink">{b.text}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="border-collapse text-center text-lg">
            <caption className="mb-2 font-festive font-semibold">The switches</caption>
            <thead>
              <tr>
                {['A', 'B', 'C'].map((s) => (
                  <th key={s} scope="col" className="w-16 font-festive text-xl">
                    {s}
                  </th>
                ))}
                <th className="w-16" />
              </tr>
            </thead>
            <tbody>
              {puzzle.rows.map((row, i) => (
                <tr key={i} className="border-t border-[#D9CDB4]">
                  {row.map((on, j) => (
                    <td key={j} className="p-1.5">
                      <span className={`inline-block w-14 rounded-lg px-2 py-1 font-festive font-semibold ${on ? 'bg-[#1E7A4B] text-white print:border-2 print:border-xmas-ink print:bg-white print:text-xmas-ink' : 'bg-white ring-1 ring-inset ring-[#CBBE9F]'}`}>
                        {on ? 'ON' : 'off'}
                      </span>
                    </td>
                  ))}
                  <td className="font-festive text-xl font-semibold">= ?</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}
