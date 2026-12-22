'use client';

/**
 * The coach's side of the Christmas camp: the plan for each age group with
 * clock times, what to prepare the evening before, the cards to print and
 * the answers.
 */
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { AlertTriangle, ArrowUpRight, Check, Clock, Copy, Download, Gamepad2, Printer } from 'lucide-react';
import Footer from '@/components/layout/Footer';
import Navbar from '@/components/layout/Navbar';
import SectionHeader from '@/components/layout/SectionHeader';
import { CHRISTMAS_SKETCHES } from '@/lib/arduino-lab/examples/sketches';
import { ROOMS, type EscapeSet } from '@/lib/christmas/escape';
import { GAMES, gameById } from '@/lib/christmas/games';
import { HUNT_WORD } from '@/lib/christmas/hunt';
import { PAPER_GAMES } from '@/lib/christmas/paper';
import { makeBingoCards, type BingoCard, type BingoSize } from '@/lib/christmas/pictures';
import { KINDS, PLANS, TONIGHT, planClock, planMinutes, type PlanActivity, type PlanId } from '@/lib/christmas/plan';
import { WORD_LEVELS, makeCountSheet, makeSudoku, makeWordSearch, type CountLevel, type CountSheet, type Sudoku, type SudokuSize, type WordLevel, type WordSearch } from '@/lib/christmas/puzzles';
import { AnswerSheet, BingoSheet, CountingSheet, HuntSheet, LockSheet, PaperGamesSheet, PlanSheet, SudokuSheet, WordSearchSheet } from './PrintSheets';
import { LiveTv } from './tv/TvHelp';

type Sheet =
  | { kind: 'plan' }
  | { kind: 'bingo'; cards: BingoCard[]; size: BingoSize }
  | { kind: 'quiz'; teams: number }
  | { kind: 'hunt' }
  | { kind: 'locks'; set: EscapeSet }
  | { kind: 'words'; puzzles: WordSearch[] }
  | { kind: 'sudoku'; puzzles: Sudoku[] }
  | { kind: 'count'; sheets: CountSheet[] }
  | { kind: 'paper' };

/** Different puzzles in one print: neighbours at a table then cannot copy from each other. */
const DIFFERENT = 3;
const several = <T,>(make: () => T): T[] => Array.from({ length: DIFFERENT }, make);

const PLAIN = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-bold text-gray-700 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';
const FIELD = 'min-h-[44px] rounded-xl border border-gray-200 bg-white px-3 text-sm font-semibold text-gray-800';

/** A whole number from a text field, kept between 1 and `most`. */
const amount = (text: string, most: number) => Math.max(1, Math.min(most, Math.round(Number(text)) || 1));

const hours = (minutes: number) => `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;

function Extra({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <p className="text-sm leading-relaxed text-gray-600">
      <span className="font-bold text-gray-800">{label}</span> {children}
    </p>
  );
}

function Activity({ a, from, to }: { a: PlanActivity; from: string; to: string }) {
  const kind = KINDS[a.kind];
  const game = a.game ? gameById(a.game) : undefined;
  return (
    <li className="grid gap-x-6 gap-y-3 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:grid-cols-[110px_minmax(0,1fr)]">
      <div className="flex items-baseline gap-3 sm:flex-col sm:gap-0.5">
        <span className="text-lg font-black tabular-nums text-gray-900">{from}</span>
        <span className="text-sm text-gray-500">
          to {to} · {a.minutes} min
        </span>
      </div>
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-lg font-black text-gray-900">
            <span aria-hidden="true">{a.emoji}</span> {a.title}
          </h3>
          <span className="rounded-full px-2.5 py-0.5 text-xs font-bold text-white" style={{ background: kind.colour }}>
            {kind.label}
          </span>
        </div>
        <p className="font-medium text-gray-700">{a.goal}</p>
        {a.safety && (
          <p className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-relaxed text-amber-900">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              <strong>Safety first.</strong> {a.safety}
            </span>
          </p>
        )}
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]">
          <div>
            <h4 className="mb-1 text-sm font-bold text-gray-800">You need</h4>
            <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-gray-600">
              {a.needs.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="mb-1 text-sm font-bold text-gray-800">How it goes</h4>
            <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-gray-600">
              {a.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </div>
        </div>
        {(a.easier || a.harder || a.without) && (
          <div className="space-y-1">
            {a.easier && <Extra label="Easier:">{a.easier}</Extra>}
            {a.harder && <Extra label="Harder:">{a.harder}</Extra>}
            {a.without && <Extra label="No kit?">{a.without}</Extra>}
          </div>
        )}
        {(game || a.lesson) && (
          <div className="flex flex-wrap gap-2">
            {game && (
              <a href={`/christmas#${game.id}`} target="_blank" rel="noreferrer" className={PLAIN}>
                <Gamepad2 size={16} aria-hidden="true" /> Open {game.title}
              </a>
            )}
            {a.lesson && (
              <Link href={`/lessons/${a.lesson.id}`} target="_blank" className={PLAIN}>
                <ArrowUpRight size={16} aria-hidden="true" /> Lesson: {a.lesson.title}
              </Link>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function Sketch() {
  const [copied, setCopied] = useState(false);
  const code = CHRISTMAS_SKETCHES['musical-tree'];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false); // The browser said no: the code can still be selected by hand.
    }
  };
  return (
    <section className="mt-8 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-gray-900">The program of the musical tree</h2>
          <p className="text-sm text-gray-600">
            LEDs on pins 8 to 12, passive buzzer on pin 4. The teens need no login for it: <strong>roboholic.vercel.app/christmas/musical-tree.ino</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/christmas/musical-tree.ino" download="musical-tree.ino" className={PLAIN}>
            <Download size={16} aria-hidden="true" /> Download it
          </a>
          <button type="button" onClick={() => void copy()} className={PLAIN}>
            {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />} {copied ? 'Copied' : 'Copy it'}
          </button>
        </div>
      </div>
      <pre className="max-h-96 overflow-auto rounded-xl bg-gray-900 p-4 text-xs leading-relaxed text-gray-100">
        <code>{code}</code>
      </pre>
    </section>
  );
}

export default function CoachPlan() {
  const [tab, setTab] = useState<PlanId>('4-5');
  const [start, setStart] = useState('09:00');
  const [size, setSize] = useState<BingoSize>(3);
  const [count, setCount] = useState('12');
  const [teams, setTeams] = useState('4');
  const [set, setSet] = useState<EscapeSet>('elves');
  const [sheet, setSheet] = useState<Sheet>({ kind: 'plan' });
  const [answers, setAnswers] = useState(false);
  const [words, setWords] = useState<WordLevel>('easy');
  const [sudoku, setSudoku] = useState<SudokuSize>(4);
  const [most, setMost] = useState<CountLevel>(5);

  const plan = PLANS.find((p) => p.id === tab)!;
  const times = useMemo(() => planClock(plan, start), [plan, start]);

  // After printing cards, Ctrl+P prints the plan again. The cards stay until the page is
  // touched: some tablets say "printed" before they have even looked at the page.
  const plain = sheet.kind === 'plan';
  useEffect(() => {
    if (plain) return;
    const back = () => flushSync(() => setSheet({ kind: 'plan' }));
    window.addEventListener('pointerdown', back, true);
    window.addEventListener('keydown', back, true);
    return () => {
      window.removeEventListener('pointerdown', back, true);
      window.removeEventListener('keydown', back, true);
    };
  }, [plain]);

  const print = (what: Sheet) => {
    // The sheet has to be on the page before the print window opens.
    flushSync(() => setSheet(what));
    window.print();
  };
  const cards = amount(count, 60);
  const pages = amount(teams, 6);
  const spare = GAMES.filter((g) => (plan.id === 'mixed' || g.ages.includes(plan.id)) && !plan.activities.some((a) => a.game === g.id));

  return (
    <>
      <div className="print:hidden">
        <Navbar />
        <main className="min-h-screen" style={{ background: '#F8FAFF' }}>
          <SectionHeader badge="🎄 Christmas camp" title="The coach plan" subtitle="A half day for every age group, what to prepare the evening before, and the cards to print." />
          <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
            <div className="mb-8 rounded-2xl border border-blue-100 bg-blue-50 p-5">
              <p className="font-bold text-gray-900">The games are open to everybody, without a login.</p>
              <p className="mt-1 text-sm text-gray-700">
                Open this address on every tablet and laptop: <strong>roboholic.vercel.app/christmas</strong>. No names are asked. Only a group that goes on the live TV sends its game out of the tablet.
              </p>
              <a href="/christmas" target="_blank" rel="noreferrer" className={`${PLAIN} mt-3`}>
                <Gamepad2 size={16} aria-hidden="true" /> Open the games
              </a>
            </div>

            <LiveTv />

            <section>
              <h2 className="mb-3 text-xl font-black text-gray-900">The evening before</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {TONIGHT.map((t) => (
                  <div key={t.title} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                    <h3 className="mb-2 font-bold text-gray-900">{t.title}</h3>
                    <ul className="space-y-1.5 text-sm leading-relaxed text-gray-600">
                      {t.items.map((i) => (
                        <li key={i}>
                          <label className="flex cursor-pointer items-start gap-2.5">
                            <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-blue-600" />
                            <span>{i}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>

            <section className="mt-10">
              <h2 className="mb-3 text-xl font-black text-gray-900">Cards to print</h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                  <div>
                    <h3 className="font-bold text-gray-900">Bingo cards</h3>
                    <p className="text-sm text-gray-600">Every card is different. Four fit on a sheet.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <label className="text-sm font-semibold text-gray-700">
                      Size
                      <select value={size} onChange={(e) => setSize(Number(e.target.value) as BingoSize)} className={`${FIELD} mt-1 block`}>
                        <option value={3}>3 × 3, ages 4–7</option>
                        <option value={4}>4 × 4, older</option>
                      </select>
                    </label>
                    <label className="text-sm font-semibold text-gray-700">
                      How many
                      <input type="number" min={1} max={60} value={count} onChange={(e) => setCount(e.target.value)} className={`${FIELD} mt-1 block w-24`} />
                    </label>
                  </div>
                  <button type="button" onClick={() => print({ kind: 'bingo', size, cards: makeBingoCards(cards, size, Math.random) })} className={`${PLAIN} mt-auto`}>
                    <Printer size={16} aria-hidden="true" /> Print {cards} {cards === 1 ? 'card' : 'cards'}
                  </button>
                </div>
                <div className="flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                  <div>
                    <h3 className="font-bold text-gray-900">Answer cards for the quiz</h3>
                    <p className="text-sm text-gray-600">A, B, C and D to hold up. One page for each team, cut into four.</p>
                  </div>
                  <label className="text-sm font-semibold text-gray-700">
                    How many teams
                    <input type="number" min={1} max={6} value={teams} onChange={(e) => setTeams(e.target.value)} className={`${FIELD} mt-1 block w-24`} />
                  </label>
                  <button type="button" onClick={() => print({ kind: 'quiz', teams: pages })} className={`${PLAIN} mt-auto`}>
                    <Printer size={16} aria-hidden="true" /> Print {pages} {pages === 1 ? 'page' : 'pages'}
                  </button>
                </div>
                <div className="flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                  <div>
                    <h3 className="font-bold text-gray-900">The great present hunt</h3>
                    <p className="text-sm text-gray-600">
                      Six cards for a group of mixed ages. Stick each one at the place in its corner. The word they find is <strong>{HUNT_WORD}</strong>.
                    </p>
                  </div>
                  <button type="button" onClick={() => print({ kind: 'hunt' })} className={`${PLAIN} mt-auto`}>
                    <Printer size={16} aria-hidden="true" /> Print the hunt cards
                  </button>
                </div>
                <div className="flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                  <div>
                    <h3 className="font-bold text-gray-900">The Locked Workshop</h3>
                    <p className="text-sm text-gray-600">Only if you want to hide the puzzles in the room. Five sheets.</p>
                  </div>
                  <label className="text-sm font-semibold text-gray-700">
                    Level
                    <select value={set} onChange={(e) => setSet(e.target.value as EscapeSet)} className={`${FIELD} mt-1 block`}>
                      {(Object.keys(ROOMS) as EscapeSet[]).map((s) => (
                        <option key={s} value={s}>
                          {ROOMS[s].label}, {ROOMS[s].ages.toLowerCase()}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" onClick={() => print({ kind: 'locks', set })} className={`${PLAIN} mt-auto`}>
                    <Printer size={16} aria-hidden="true" /> Print the five puzzles
                  </button>
                  <button type="button" onClick={() => setAnswers(!answers)} aria-expanded={answers} className="min-h-[44px] text-sm font-bold text-blue-600 hover:underline">
                    {answers ? 'Hide the answers' : 'Show the answers'}
                  </button>
                  {answers && (
                    <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-700">
                      {ROOMS[set].locks.map((l) => (
                        <li key={l.id}>
                          {l.title}: <strong>{l.answer}</strong>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            </section>

            <section className="mt-10">
              <h2 className="text-xl font-black text-gray-900">Puzzles to print</h2>
              <p className="mb-3 text-sm text-gray-600">Each print gives three different puzzles, and their answers on the last pages. Copy as many as you need.</p>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <div className="flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                  <div>
                    <h3 className="font-bold text-gray-900">Word search</h3>
                    <p className="text-sm text-gray-600">Christmas words, and robot words for the oldest.</p>
                  </div>
                  <label className="text-sm font-semibold text-gray-700">
                    Level
                    <select value={words} onChange={(e) => setWords(e.target.value as WordLevel)} className={`${FIELD} mt-1 block`}>
                      {(Object.keys(WORD_LEVELS) as WordLevel[]).map((l) => (
                        <option key={l} value={l}>
                          {WORD_LEVELS[l].label}, {WORD_LEVELS[l].ages.toLowerCase()}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" onClick={() => print({ kind: 'words', puzzles: several(() => makeWordSearch(words, Math.random)) })} className={`${PLAIN} mt-auto`}>
                    <Printer size={16} aria-hidden="true" /> Print 3 different ones
                  </button>
                </div>
                <div className="flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                  <div>
                    <h3 className="font-bold text-gray-900">Picture sudoku</h3>
                    <p className="text-sm text-gray-600">With pictures to draw, not numbers.</p>
                  </div>
                  <label className="text-sm font-semibold text-gray-700">
                    Size
                    <select value={sudoku} onChange={(e) => setSudoku(Number(e.target.value) as SudokuSize)} className={`${FIELD} mt-1 block`}>
                      <option value={4}>4 × 4, ages 6–7</option>
                      <option value={6}>6 × 6, ages 8 and up</option>
                    </select>
                  </label>
                  <button type="button" onClick={() => print({ kind: 'sudoku', puzzles: several(() => makeSudoku(sudoku, Math.random)) })} className={`${PLAIN} mt-auto`}>
                    <Printer size={16} aria-hidden="true" /> Print 3 different ones
                  </button>
                </div>
                <div className="flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                  <div>
                    <h3 className="font-bold text-gray-900">Counting sheets</h3>
                    <p className="text-sm text-gray-600">Count the pictures and write the number.</p>
                  </div>
                  <label className="text-sm font-semibold text-gray-700">
                    Up to
                    <select value={most} onChange={(e) => setMost(Number(e.target.value) as CountLevel)} className={`${FIELD} mt-1 block`}>
                      <option value={5}>5, ages 4–5</option>
                      <option value={10}>10, ages 5–7</option>
                    </select>
                  </label>
                  <button type="button" onClick={() => print({ kind: 'count', sheets: several(() => makeCountSheet(most, Math.random)) })} className={`${PLAIN} mt-auto`}>
                    <Printer size={16} aria-hidden="true" /> Print 3 different ones
                  </button>
                </div>
              </div>
            </section>

            <section className="mt-10">
              <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl font-black text-gray-900">Ten games with paper and pencils</h2>
                  <p className="text-sm text-gray-600">No screen, no internet: for a power cut, a waiting group or tired eyes.</p>
                </div>
                <button type="button" onClick={() => print({ kind: 'paper' })} className={PLAIN}>
                  <Printer size={16} aria-hidden="true" /> Print all ten
                </button>
              </div>
              <div className="grid items-start gap-3 md:grid-cols-2">
                {PAPER_GAMES.map((g) => (
                  <details key={g.title} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                    <summary className="min-h-[44px] cursor-pointer py-2.5 font-bold text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
                      {g.title}{' '}
                      <span className="text-sm font-medium text-gray-500">
                        {g.ages} · {g.minutes} min
                      </span>
                    </summary>
                    <div className="mt-2 space-y-2">
                      <Extra label="You need:">{g.needs}.</Extra>
                      <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-gray-600">
                        {g.steps.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ol>
                    </div>
                  </details>
                ))}
              </div>
            </section>

            <section className="mt-10">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <h2 className="text-xl font-black text-gray-900">The day</h2>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="text-sm font-semibold text-gray-700">
                    We start at
                    <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={`${FIELD} mt-1 block`} />
                  </label>
                  <button type="button" onClick={() => print({ kind: 'plan' })} className={PLAIN}>
                    <Printer size={16} aria-hidden="true" /> Print this plan
                  </button>
                </div>
              </div>
              <div role="tablist" aria-label="Age group" className="mb-5 flex flex-wrap gap-2">
                {PLANS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="tab"
                    aria-selected={p.id === tab}
                    onClick={() => setTab(p.id)}
                    className={`min-h-[44px] rounded-xl px-4 text-sm font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${p.id === tab ? 'bg-gray-900 text-white' : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}
                  >
                    {p.tab}
                  </button>
                ))}
              </div>
              <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1">
                <h3 className="text-lg font-black text-gray-900">{plan.title}</h3>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-600">
                  <Clock size={15} aria-hidden="true" /> {hours(planMinutes(plan))}, until {times[times.length - 1][1]}
                </span>
              </div>
              <p className="mb-5 max-w-3xl text-gray-700">{plan.intro} Shorter camp? Skip any activity; the others do not need it.</p>
              <ol className="space-y-4">
                {plan.activities.map((a, i) => (
                  <Activity key={`${plan.id}-${a.title}`} a={a} from={times[i][0]} to={times[i][1]} />
                ))}
              </ol>
              <div className="mt-4 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                <h3 className="font-bold text-gray-900">Time left, or a group that finished early?</h3>
                <p className="mb-3 text-sm text-gray-600">These games also fit this group and are not in the plan above.</p>
                <div className="flex flex-wrap gap-2">
                  {spare.map((g) => (
                    <a key={g.id} href={`/christmas#${g.id}`} target="_blank" rel="noreferrer" className={PLAIN}>
                      <span aria-hidden="true">{g.emoji}</span> {g.title} <span className="font-medium text-gray-500">{g.players}</span>
                    </a>
                  ))}
                </div>
              </div>
              {plan.id === '13-15' && <Sketch />}
            </section>
          </div>
        </main>
        <Footer />
      </div>

      <div className="hidden print:block">
        {sheet.kind === 'plan' && <PlanSheet plan={plan} start={start} />}
        {sheet.kind === 'bingo' && <BingoSheet cards={sheet.cards} size={sheet.size} />}
        {sheet.kind === 'quiz' && <AnswerSheet teams={sheet.teams} />}
        {sheet.kind === 'hunt' && <HuntSheet />}
        {sheet.kind === 'locks' && <LockSheet set={sheet.set} />}
        {sheet.kind === 'words' && <WordSearchSheet puzzles={sheet.puzzles} />}
        {sheet.kind === 'sudoku' && <SudokuSheet puzzles={sheet.puzzles} />}
        {sheet.kind === 'count' && <CountingSheet sheets={sheet.sheets} />}
        {sheet.kind === 'paper' && <PaperGamesSheet />}
      </div>
    </>
  );
}
