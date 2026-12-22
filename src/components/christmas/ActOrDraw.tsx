'use client';

/** Act It or Draw It (teams): one child sees the card, the team guesses before the time is up. */
import { useState } from 'react';
import { Check, Eye, Shuffle, X } from 'lucide-react';
import { ACT_LEVELS, actDeck, cardAt, otherCard, type ActCard, type ActLevel } from '@/lib/christmas/act';
import { Button, Choice, Confetti, Paper, useCountdown, useRest } from './kit';
import { sfx } from './sound';
import { ScoreBoard, TEAMS, winnerText } from './teams';
import { GOALS, steps } from '@/lib/christmas/tv';
import { useAward, useStatus } from './tv/onair';
import { useAwake } from './tv/useAwake';

const ROUNDS = 3;

type Phase = 'ready' | 'pass' | 'look' | 'play' | 'result' | 'over';

export default function ActOrDraw() {
  const [level, setLevel] = useState<ActLevel>('little');
  const [teams, setTeams] = useState(2);
  const [phase, setPhase] = useState<Phase>('ready');
  const [deck, setDeck] = useState<ActCard[]>([]);
  const [turn, setTurn] = useState(0);
  const [scores, setScores] = useState<number[]>([]);
  const [won, setWon] = useState(0);
  const [parties, setParties] = useState(0);
  const { seconds } = ACT_LEVELS[level];

  const countdown = useCountdown(() => {
    sfx.oops();
    setWon(0);
    setPhase('result');
  });

  // Every step has its button in about the same place: a double tap would skip the card.
  const { resting } = useRest(`${phase}-${turn}`);

  // Nobody touches the tablet while the clock runs.
  useAwake(phase === 'play');

  const at = cardAt(turn, teams, Math.max(1, deck.length));
  const card = deck.length > 0 ? deck[at] : null;
  const team = turn % teams;
  const fast = countdown.left > seconds / 2;

  const turns = scores.length * ROUNDS;
  const points = scores.reduce((a, b) => a + b, 0);
  useStatus(phase === 'ready' ? '' : phase === 'over' ? `${points} ${points === 1 ? 'point' : 'points'} together` : phase === 'play' ? 'Who can guess it?' : `Turn ${turn + 1} of ${turns}`, phase === 'over' ? turns : turn, turns);
  // Nobody hears on the TV that a group has nothing.
  useAward('act', phase === 'over' && points > 0, steps((50 * points) / Math.max(1, turns), GOALS.act), `scored ${points} ${points === 1 ? 'point' : 'points'} in Act It or Draw It`);

  const start = () => {
    setDeck(actDeck(level, Math.random));
    setTurn(0);
    setScores(Array(teams).fill(0));
    setPhase('pass');
    sfx.bell();
  };

  const guessed = () => {
    const points = fast ? 2 : 1;
    countdown.stop();
    setWon(points);
    setScores((s) => s.map((n, i) => (i === team ? n + points : n)));
    setPhase('result');
    sfx.star();
  };

  const next = () => {
    if (turn + 1 >= ROUNDS * teams) {
      setPhase('over');
      setParties((p) => p + 1);
      sfx.win();
      return;
    }
    setTurn(turn + 1);
    setPhase('pass');
  };

  const how = card?.how === 'act' ? { emoji: '🎭', text: 'Act it!', rule: 'No words and no pointing at things.' } : { emoji: '✏️', text: 'Draw it!', rule: 'On paper or on the board. No letters and no numbers.' };

  if (phase === 'ready' || phase === 'over' || !card) {
    return (
      <div className={`flex flex-1 flex-col items-center justify-center gap-6 text-center ${resting}`}>
        <Confetti burst={parties} />
        {phase === 'over' ? (
          <>
            <p className="font-festive text-4xl font-bold sm:text-6xl">{winnerText(scores)}</p>
            <ScoreBoard scores={scores} />
          </>
        ) : (
          <p className="max-w-lg text-xl text-white/90">One of you sees a secret card and acts it or draws it. The team guesses. Fast teams get 2 points.</p>
        )}
        <Choice
          label="Level"
          value={level}
          options={(Object.keys(ACT_LEVELS) as ActLevel[]).map((l) => ({ value: l, label: ACT_LEVELS[l].label, note: ACT_LEVELS[l].ages }))}
          onChange={setLevel}
        />
        <Choice label="How many teams" value={teams} options={[2, 3, 4].map((n) => ({ value: n, label: `${n} teams` }))} onChange={setTeams} />
        <Button size="big" onClick={start}>
          {phase === 'over' ? 'Play again' : 'Start'}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center gap-6 text-center">
      <ScoreBoard scores={scores} turn={team} />
      {/* The TV looks at the card and the clock, and not at the space around them. */}
      <div data-tv-view="" data-tv-fill="" className={`flex w-full max-w-xl flex-1 flex-col justify-center ${resting}`}>
        <div className="flex flex-col items-center gap-6">
          {phase === 'pass' && (
            <>
              <p className="font-festive text-3xl font-bold sm:text-4xl">Team {TEAMS[team].name}: send one player!</p>
              <p className="text-lg text-white/90">Everybody else looks away. Only the player may see the card.</p>
              <Button size="big" onClick={() => setPhase('look')}>
                <Eye size={26} aria-hidden="true" /> Show me the card
              </Button>
            </>
          )}
          {phase === 'look' && (
            <>
              {/* A secret: the live TV shows a covered card. */}
              <Paper data-tv-hide="" className="w-full">
                <p className="font-festive text-2xl font-semibold">
                  <span aria-hidden="true">{how.emoji}</span> {how.text}
                </p>
                {card.emoji && (
                  <p className="my-3 text-8xl leading-none" aria-hidden="true">
                    {card.emoji}
                  </p>
                )}
                <p className="my-3 font-festive text-4xl font-bold sm:text-5xl">{card.word}</p>
                <p className="text-xmas-ink/80">{how.rule}</p>
              </Paper>
              <Button
                size="big"
                onClick={() => {
                  countdown.start(seconds);
                  setPhase('play');
                  sfx.bell();
                }}
              >
                Hide it and start
              </Button>
              <Button look="plain" onClick={() => setDeck(otherCard(deck, at))}>
                <Shuffle size={20} aria-hidden="true" /> Another card
              </Button>
            </>
          )}
          {phase === 'play' && (
            <>
              <p className="font-festive text-3xl font-bold">
                <span aria-hidden="true">{how.emoji}</span> {how.text}
              </p>
              <p role="timer" className={`font-festive text-8xl font-bold tabular-nums sm:text-9xl ${countdown.left <= 10 ? 'text-[#FF9AA8]' : 'text-xmas-gold'}`}>
                {countdown.left}
              </p>
              <p className="text-lg text-white/90">{fast ? 'Guess it now for 2 points' : '1 point'}</p>
              <div className="flex flex-wrap justify-center gap-3">
                <Button look="pine" size="big" onClick={guessed}>
                  <Check size={26} aria-hidden="true" /> Guessed!
                </Button>
                <Button
                  look="plain"
                  onClick={() => {
                    countdown.stop();
                    setWon(0);
                    setPhase('result');
                  }}
                >
                  <X size={20} aria-hidden="true" /> We give up
                </Button>
              </div>
            </>
          )}
          {phase === 'result' && (
            <>
              <Paper className="w-full">
                <p className="text-lg text-xmas-ink/80">It was</p>
                {card.emoji && (
                  <p className="my-2 text-7xl leading-none" aria-hidden="true">
                    {card.emoji}
                  </p>
                )}
                <p className="font-festive text-4xl font-bold">{card.word}</p>
              </Paper>
              <p className="font-festive text-2xl font-semibold">{won > 0 ? `${won} ${won === 1 ? 'point' : 'points'} for ${TEAMS[team].name}!` : 'No point this time. Clap for the player!'}</p>
              <Button size="big" onClick={next}>
                {turn + 1 >= ROUNDS * teams ? 'Who won?' : 'Next team'}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
