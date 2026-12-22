'use client';

/** The teams of the group games. They are colours, so no child has to type a name. */
import { COLOURS } from './kit';

export interface Team {
  name: string;
  colour: string;
  /** Colour of the text on the team's colour. */
  ink: string;
}

export const TEAMS: readonly Team[] = [
  { name: 'Red', colour: COLOURS.red, ink: '#FFFFFF' },
  { name: 'Green', colour: '#1E7A4B', ink: '#FFFFFF' },
  { name: 'Gold', colour: COLOURS.gold, ink: '#14213D' },
  { name: 'Blue', colour: '#2467C2', ink: '#FFFFFF' },
  { name: 'Purple', colour: '#6D3FD1', ink: '#FFFFFF' },
  { name: 'White', colour: '#F4F7FF', ink: '#14213D' },
];

/** The scores side by side. The team whose turn it is stands out. */
export function ScoreBoard({ scores, turn = null }: { scores: readonly number[]; turn?: number | null }) {
  return (
    <ul aria-label="Scores" className="flex flex-wrap justify-center gap-2">
      {scores.map((score, i) => (
        <li
          key={TEAMS[i].name}
          aria-current={turn === i}
          className={`flex min-w-[92px] items-center justify-between gap-3 rounded-2xl px-4 py-2 font-festive font-semibold ${turn === i ? 'ring-4 ring-white' : turn === null ? '' : 'opacity-70'}`}
          style={{ background: TEAMS[i].colour, color: TEAMS[i].ink }}
        >
          <span>{TEAMS[i].name}</span>
          <span className="text-xl tabular-nums">{score}</span>
        </li>
      ))}
    </ul>
  );
}

/** Who won: one team, or several with the same score. */
export function winners(scores: readonly number[]): number[] {
  const best = Math.max(...scores);
  return scores.flatMap((s, i) => (s === best ? [i] : []));
}

/** 'Team Red wins!' or 'Red and Blue share first place!' */
export function winnerText(scores: readonly number[]): string {
  const names = winners(scores).map((i) => TEAMS[i].name);
  if (names.length === 1) return `Team ${names[0]} wins!`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} share first place!`;
}
