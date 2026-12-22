'use client';

/**
 * The quiz in a challenge: every tablet is one team, and all tablets show the
 * same question at the same moment. There is no host and nothing is sent for
 * it: the questions come from the seed of the challenge, and the clock says
 * which one is on. A tablet that comes late sees the question that is on now.
 */
import { useEffect, useReducer, useState } from 'react';
import { Check } from 'lucide-react';
import { VERSUS_ANSWER, drawVersusQuiz, versusLength, versusNow, versusPoints, versusScore, type VersusPick } from '@/lib/christmas/quiz';
import { seededRng } from '@/lib/christmas/rng';
import { GOALS, steps } from '@/lib/christmas/tv';
import { Paper, anyFinger } from './kit';
import { sfx } from './sound';
import { useAward, useStatus } from './tv/onair';
import { useScore, type Versus } from './tv/versus';

const LETTERS = ['A', 'B', 'C', 'D'];

export default function QuizVersus({ versus }: { versus: Versus }) {
  const { phase } = versus;
  // Drawn once: when a challenge ends early its length changes, and the points must still be counted with the questions that were asked.
  const [quiz] = useState(() => drawVersusQuiz(versus.level, seededRng(versus.seed), versusLength(versus.seconds)));
  /** What this team answered, by the number of the question. */
  const [picks, setPicks] = useState<readonly (VersusPick | undefined)[]>([]);

  // The clock asks the questions: look at it a few times a second.
  const [, look] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (phase !== 'go') return;
    const timer = window.setInterval(look, 200);
    return () => window.clearInterval(timer);
  }, [phase]);

  const start = versus.ends - versus.seconds * 1000;
  // When the time is up every question is over, whatever the clock of this tablet says.
  const now = versusNow(phase === 'over' ? Infinity : Date.now() - start, quiz.length);
  const over = now.k >= quiz.length;
  const { points, right } = versusScore(quiz, picks, now);
  // The clock ends this game for everybody at the same moment: no team is through before.
  useScore(versus, points);
  useStatus(phase === 'soon' ? '' : over ? 'The quiz is over' : `Question ${now.k + 1} of ${quiz.length}`, now.k, quiz.length);
  useAward('quiz', over && right > 0, steps((100 * right) / Math.max(1, quiz.length), GOALS.quiz), `had ${right} of ${quiz.length} quiz questions right`);

  const asked = over ? null : quiz[now.k];
  const pick = over ? undefined : picks[now.k];
  /** What the team hears when the answer comes. */
  const verdict = !asked || !now.shown ? null : !pick ? 'late' : pick.choice === asked.right ? 'right' : 'wrong';
  useEffect(() => {
    if (verdict === 'right') sfx.good();
    else if (verdict === 'wrong') sfx.oops();
  }, [verdict, now.k]);

  if (phase === 'soon') {
    return (
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <p className="font-festive text-3xl font-bold">Get ready for the first question!</p>
      </div>
    );
  }

  if (!asked) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <span className="text-8xl" aria-hidden="true">
          🏆
        </span>
        <p className="mt-4 font-festive text-4xl font-bold tabular-nums sm:text-5xl">
          {points} {points === 1 ? 'point' : 'points'}
        </p>
        <p className="mt-2 text-xl text-white/90">
          {right} of {quiz.length} right
        </p>
        {phase === 'go' && <p className="mt-2 text-lg text-white/90">That was the last question. Wait for the clock.</p>}
      </div>
    );
  }

  const { question, answers, right: correct } = asked;
  const open = phase === 'go' && !now.shown && !pick;

  const answer = (choice: number) => {
    // The clock of this very moment counts, not the one of the last look.
    const at = versusNow(Date.now() - start, quiz.length);
    if (phase !== 'go' || at.shown || at.k !== now.k) return;
    // One answer for every question: the first tap counts, also when two fingers come at once.
    setPicks((before) => {
      if (before[at.k]) return before;
      const after = before.slice();
      after[at.k] = { choice, left: at.left };
      return after;
    });
    sfx.tap();
  };

  return (
    <div className="flex flex-1 flex-col">
      <div className="mb-3 flex flex-wrap items-center justify-between">
        <p className="font-festive text-lg font-semibold">
          Question {now.k + 1} of {quiz.length}
        </p>
        <p className="font-festive text-2xl font-bold tabular-nums text-xmas-gold">
          {points} {points === 1 ? 'point' : 'points'}
        </p>
      </div>
      <div className="mb-4 h-4 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-valuemin={0} aria-valuemax={VERSUS_ANSWER} aria-valuenow={Math.ceil(now.left / 1000)} aria-label="Time left for this question">
        {/* A new bar for every question: it does not run backwards to full. */}
        <div key={now.k} className={`h-full rounded-full transition-[width] duration-200 ease-linear ${now.left <= 4000 ? 'bg-[#FF9AA8]' : 'bg-xmas-gold'}`} style={{ width: `${now.left / (VERSUS_ANSWER * 10)}%` }} />
      </div>

      <Paper>
        <h2 className="text-center font-festive text-2xl font-semibold leading-snug sm:text-4xl">{question.q}</h2>
        {question.show?.kind === 'picture' && (
          <p className="mt-4 text-center text-4xl leading-relaxed sm:text-6xl" aria-hidden="true">
            {question.show.text}
          </p>
        )}
        {question.show?.kind === 'code' && (
          <pre className="mx-auto mt-4 overflow-x-auto rounded-2xl bg-xmas-ink px-6 py-4 text-lg leading-relaxed text-[#E7F0FF] sm:text-2xl">
            <code>{question.show.text}</code>
          </pre>
        )}
        <ol aria-label="Answers" className="mt-4 grid gap-3 sm:grid-cols-2">
          {answers.map((a, i) => {
            const good = now.shown && i === correct;
            const bad = now.shown && pick?.choice === i && i !== correct;
            const look = good ? 'bg-[#1E7A4B] text-white' : bad ? 'bg-xmas-berry text-white' : now.shown ? 'bg-white opacity-50' : open ? 'bg-white hover:bg-[#FFF3DA]' : 'bg-white';
            return (
              <li key={a} className={answers.length === 3 && i === 2 ? 'sm:col-span-2' : ''}>
                <button
                  type="button"
                  disabled={!open}
                  aria-label={`${LETTERS[i]}: ${a}`}
                  aria-pressed={pick?.choice === i}
                  {...anyFinger(() => answer(i))}
                  className={`relative flex min-h-[72px] w-full items-center rounded-2xl p-3 text-left font-festive text-xl font-semibold ring-1 ring-inset ring-[#E3D6BB] focus:outline-none focus-visible:ring-4 focus-visible:ring-xmas-gold sm:min-h-[84px] sm:text-2xl ${look}`}
                >
                  <span className={`mr-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-bold ${good || bad ? 'bg-white text-xmas-ink' : 'bg-xmas-ink text-white'}`}>
                    {good ? <Check size={22} strokeWidth={3} aria-hidden="true" /> : LETTERS[i]}
                  </span>
                  <span className="min-w-0 flex-1">{a}</span>
                  {/* Which answer the team took stays on the tablet: on the TV the other teams could copy it. */}
                  {pick?.choice === i && !now.shown && <span data-tv-skip="" aria-hidden="true" className="pointer-events-none absolute left-0 top-0 h-full w-full rounded-2xl bg-xmas-gold/25 ring-4 ring-inset ring-xmas-gold" />}
                </button>
              </li>
            );
          })}
        </ol>
        <p className="mt-4 rounded-2xl bg-[#F6E7C6] px-4 py-3 text-center font-festive text-xl font-semibold sm:text-2xl" aria-live="polite">
          {verdict === 'right'
            ? `Right! +${versusPoints(true, pick?.left ?? 0)} points`
            : verdict === 'wrong'
              ? 'Not this one. No points this time.'
              : verdict === 'late'
                ? 'Too slow. No points this time.'
                : pick
                  ? 'Locked in! Wait for the answer.'
                  : 'Tap your answer.'}
        </p>
      </Paper>
    </div>
  );
}
