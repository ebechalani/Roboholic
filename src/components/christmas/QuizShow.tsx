'use client';

/**
 * Christmas Quiz Show (all ages). With teams, everybody answers every
 * question by holding up a card; the coach shows the answer and taps the
 * teams that had it. Alone, you just tap your answer. In a challenge of the
 * live TV there is no host: see QuizVersus.
 */
import { useState } from 'react';
import { Check, Eye, Timer } from 'lucide-react';
import { QUIZ_LENGTH, QUIZ_LEVELS, drawQuiz, type AskedQuestion, type QuizLevel } from '@/lib/christmas/quiz';
import { Button, Choice, Confetti, Paper, useCountdown } from './kit';
import QuizVersus from './QuizVersus';
import { sfx } from './sound';
import { ScoreBoard, TEAMS, winnerText } from './teams';
import { GOALS, steps } from '@/lib/christmas/tv';
import { useAward, useStatus } from './tv/onair';
import { useVersus } from './tv/versus';

const POINTS = 10;
const LETTERS = ['A', 'B', 'C', 'D'];

export default function QuizShow() {
  // All groups of the TV play against each other: then every tablet is one team, and the clock asks the questions.
  const versus = useVersus('quiz');
  return versus ? <QuizVersus versus={versus} /> : <HostedQuiz />;
}

function HostedQuiz() {
  const [level, setLevel] = useState<QuizLevel>('little');
  const [teams, setTeams] = useState(3);
  const [length, setLength] = useState<number>(QUIZ_LENGTH);
  const [game, setGame] = useState<AskedQuestion[] | null>(null);
  const [n, setN] = useState(0);
  const [shown, setShown] = useState(false);
  /** Alone: the answer that was tapped. */
  const [tapped, setTapped] = useState<number | null>(null);
  /** The teams that had this question right. */
  const [right, setRight] = useState<readonly number[]>([]);
  const [scores, setScores] = useState<number[]>([]);
  const [parties, setParties] = useState(0);
  const [timeUp, setTimeUp] = useState(false);
  const countdown = useCountdown(() => {
    setTimeUp(true);
    sfx.bell();
  });

  const questions = game?.length ?? 0;
  const over = game !== null && n >= questions;
  /** Right answers of the best team. */
  const top = Math.max(0, ...scores) / POINTS;
  useStatus(!game ? '' : over ? 'The quiz is over' : `Question ${n + 1} of ${questions}`, n, questions);
  useAward('quiz', over && top > 0, steps((100 * top) / Math.max(1, questions), GOALS.quiz), `had ${top} of ${questions} quiz questions right`);

  const start = () => {
    setGame(drawQuiz(level, Math.random, length));
    setN(0);
    setShown(false);
    setTapped(null);
    setRight([]);
    setTimeUp(false);
    setScores(Array<number>(teams).fill(0));
    countdown.stop();
    sfx.bell();
  };

  if (!game) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-7 text-center">
        <p className="max-w-lg text-lg text-white/90">Each team holds up A, B, C or D. Then show the answer and tap every team that had it right.</p>
        <Choice label="Level" value={level} options={(Object.keys(QUIZ_LEVELS) as QuizLevel[]).map((l) => ({ value: l, label: QUIZ_LEVELS[l].label, note: QUIZ_LEVELS[l].ages }))} onChange={setLevel} />
        <Choice label="Teams" value={teams} options={[1, 2, 3, 4, 5, 6].map((t) => ({ value: t, label: t === 1 ? 'Alone' : `${t} teams` }))} onChange={setTeams} />
        <Choice label="Questions" value={length} options={[5, 10].map((q) => ({ value: q, label: `${q} questions` }))} onChange={setLength} />
        <Button size="big" onClick={start}>
          Start the show
        </Button>
      </div>
    );
  }

  const alone = teams === 1;
  const finished = n >= game.length;

  if (finished) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
        <Confetti burst={parties} />
        <span className="text-8xl" aria-hidden="true">
          🏆
        </span>
        <p className="font-festive text-4xl font-bold sm:text-5xl">{alone ? `${scores[0] / POINTS} of ${game.length} right!` : winnerText(scores)}</p>
        {!alone && <ScoreBoard scores={scores} />}
        <div className="flex flex-wrap justify-center gap-2">
          <Button calm onClick={start}>
            New questions
          </Button>
          <Button calm look="plain" onClick={() => setGame(null)}>
            Change level or teams
          </Button>
        </div>
      </div>
    );
  }

  const { question, answers, right: correct } = game[n];

  const show = (choice: number | null) => {
    if (shown) return;
    countdown.stop();
    setTapped(choice);
    setShown(true);
    if (choice === null) sfx.star();
    else if (choice === correct) {
      sfx.good();
      setRight([0]);
    } else sfx.oops();
  };

  const next = () => {
    setScores(scores.map((s, t) => s + (right.includes(t) ? POINTS : 0)));
    setShown(false);
    setTapped(null);
    setRight([]);
    setTimeUp(false);
    if (n + 1 >= game.length) {
      setParties((p) => p + 1);
      sfx.win();
    }
    setN(n + 1);
  };

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-festive text-lg font-semibold">
          Question {n + 1} of {game.length}
        </p>
        {!shown &&
          (countdown.running ? (
            <p className="font-festive text-4xl font-bold tabular-nums text-xmas-gold" aria-label={`${countdown.left} seconds left`}>
              {countdown.left}
            </p>
          ) : timeUp ? (
            <p className="font-festive text-2xl font-bold text-xmas-gold">Time is up!</p>
          ) : (
            <Button look="plain" onClick={() => countdown.start(QUIZ_LEVELS[level].seconds)}>
              <Timer size={20} aria-hidden="true" /> Start {QUIZ_LEVELS[level].seconds} seconds
            </Button>
          ))}
      </div>

      <Paper className="flex flex-col gap-4">
        <h2 className="text-center font-festive text-2xl font-semibold leading-snug sm:text-4xl">{question.q}</h2>
        {question.show?.kind === 'picture' && (
          <p className="text-center text-4xl leading-relaxed sm:text-6xl" aria-hidden="true">
            {question.show.text}
          </p>
        )}
        {question.show?.kind === 'code' && (
          <pre className="mx-auto overflow-x-auto rounded-2xl bg-xmas-ink px-6 py-4 text-lg leading-relaxed text-[#E7F0FF] sm:text-2xl">
            <code>{question.show.text}</code>
          </pre>
        )}
        <ol className="grid gap-3 sm:grid-cols-2">
          {answers.map((a, i) => {
            const good = shown && i === correct;
            const bad = shown && tapped === i && i !== correct;
            const look = good ? 'bg-[#1E7A4B] text-white' : bad ? 'bg-xmas-berry text-white' : shown ? 'bg-white opacity-50' : 'bg-white';
            const inner = (
              <>
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-bold ${good || bad ? 'bg-white text-xmas-ink' : 'bg-xmas-ink text-white'}`}>
                  {good ? <Check size={22} strokeWidth={3} aria-label="Right answer" /> : LETTERS[i]}
                </span>
                <span className="min-w-0 flex-1">{a}</span>
              </>
            );
            const box = `flex min-h-[68px] w-full items-center gap-3 rounded-2xl p-3 text-left font-festive text-xl font-semibold ring-1 ring-inset ring-[#E3D6BB] sm:text-2xl ${look}`;
            return (
              <li key={a} className={answers.length === 3 && i === 2 ? 'sm:col-span-2' : ''}>
                {alone ? (
                  <button type="button" disabled={shown} onClick={() => show(i)} className={`${box} focus:outline-none focus-visible:ring-4 focus-visible:ring-xmas-gold ${shown ? '' : 'hover:bg-[#FFF3DA]'}`}>
                    {inner}
                  </button>
                ) : (
                  <div className={box}>{inner}</div>
                )}
              </li>
            );
          })}
        </ol>
        {shown && (
          <p className="rounded-2xl bg-[#F6E7C6] px-4 py-3 text-center text-lg sm:text-xl" aria-live="polite">
            {question.fact}
          </p>
        )}
      </Paper>

      {shown ? (
        <div className="flex flex-col items-center gap-3">
          {!alone && (
            <div role="group" aria-label="Which teams had it right?" className="flex flex-wrap items-center justify-center gap-2">
              <span className="w-full text-center font-festive text-lg font-semibold lg:mr-2 lg:w-auto">Who had it right? Tap the teams.</span>
              {TEAMS.slice(0, teams).map((t, i) => {
                const on = right.includes(i);
                return (
                  <button
                    key={t.name}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      setRight(on ? right.filter((x) => x !== i) : [...right, i]);
                      if (on) sfx.tap();
                      else sfx.good();
                    }}
                    className={`flex min-h-[52px] min-w-[104px] items-center justify-center gap-2 rounded-2xl px-4 font-festive text-lg font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-white ${on ? 'ring-4 ring-white' : 'opacity-60'}`}
                    style={{ background: t.colour, color: t.ink }}
                  >
                    {on && <Check size={20} strokeWidth={3} aria-hidden="true" />} {t.name}
                    <span className="tabular-nums">{on ? `${scores[i]} + ${POINTS}` : scores[i]}</span>
                  </button>
                );
              })}
            </div>
          )}
          <Button calm size="big" onClick={next}>
            {n + 1 >= game.length ? 'Show the result' : 'Next question'}
          </Button>
        </div>
      ) : (
        !alone && (
          <div className="flex justify-center">
            <Button calm size="big" onClick={() => show(null)}>
              <Eye size={22} aria-hidden="true" /> Show the answer
            </Button>
          </div>
        )
      )}
      {!alone && !shown && <ScoreBoard scores={scores} />}
    </div>
  );
}
