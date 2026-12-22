/**
 * The Christmas camp's games: what they are called, who they are for and the
 * one line that explains them. The page and the coach plan both read this.
 */

/** The academy's age groups, as used everywhere on the platform. */
export type AgeId = '4-5' | '6-7' | '8-9' | '10-12' | '13-15';

export const AGES: readonly { id: AgeId; label: string }[] = [
  { id: '4-5', label: '4–5' },
  { id: '6-7', label: '6–7' },
  { id: '8-9', label: '8–9' },
  { id: '10-12', label: '10–12' },
  { id: '13-15', label: '13–15' },
];

export type GameId =
  | 'tree'
  | 'patterns'
  | 'reindeer'
  | 'memory'
  | 'catcher'
  | 'piano'
  | 'bingo'
  | 'wheel'
  | 'quiz'
  | 'escape'
  | 'flake'
  | 'maze'
  | 'snap'
  | 'race'
  | 'act'
  | 'tower'
  | 'cannon';

export interface GameInfo {
  id: GameId;
  title: string;
  /** Picture on the tile. Only emoji that old Windows machines also have. */
  emoji: string;
  /** What you do, in one short sentence. */
  blurb: string;
  ages: readonly AgeId[];
  /** Who plays: '1–2 players', 'Teams'. */
  players: string;
  /** Colour behind the picture. */
  tint: string;
}

export const GAMES: readonly GameInfo[] = [
  {
    id: 'tree',
    title: 'Decorate the Tree',
    emoji: '🎄',
    blurb: 'Hang the decorations, switch on the lights and print your tree.',
    ages: ['4-5', '6-7'],
    players: '1–3 players',
    tint: '#15603A',
  },
  {
    id: 'patterns',
    title: 'Follow the Lights',
    emoji: '💡',
    blurb: 'Which light comes next? Fix the pattern and light up the tree.',
    ages: ['4-5', '6-7'],
    players: '1–2 players',
    tint: '#B7791F',
  },
  {
    id: 'reindeer',
    title: 'Code the Reindeer',
    emoji: '🦌',
    blurb: 'Give the robot reindeer its orders so it brings the presents home.',
    ages: ['4-5', '6-7', '8-9', '10-12', '13-15'],
    players: '1–2 players',
    tint: '#1D4E89',
  },
  {
    id: 'memory',
    title: 'Elf Memory',
    emoji: '🧝',
    blurb: 'Turn two cards. If they match, you keep them.',
    ages: ['4-5', '6-7', '8-9'],
    players: '1–4 teams',
    tint: '#7B2D5B',
  },
  {
    id: 'catcher',
    title: 'Gift Catcher',
    emoji: '🎁',
    blurb: 'Steer the sleigh, catch the presents and keep away from the coal.',
    ages: ['6-7', '8-9', '10-12', '13-15'],
    players: '1 player, take turns',
    tint: '#A61E37',
  },
  {
    id: 'piano',
    title: 'Candy Piano',
    emoji: '🍬',
    blurb: 'Play Jingle Bells with five keys, or five clementines and a Makey Makey.',
    ages: ['6-7', '8-9', '10-12'],
    players: '1–3 players',
    tint: '#A43A6C',
  },
  {
    id: 'bingo',
    title: 'Picture Bingo',
    emoji: '🔔',
    blurb: 'The screen calls a picture. Do you have it on your card?',
    ages: ['4-5', '6-7', '8-9'],
    players: 'Whole group',
    tint: '#0F6B6B',
  },
  {
    id: 'wheel',
    title: 'Party Wheel',
    emoji: '⛄',
    blurb: 'Spin it, then everybody does what it says.',
    ages: ['4-5', '6-7', '8-9', '10-12', '13-15'],
    players: 'Whole group',
    tint: '#2B6CB0',
  },
  {
    id: 'quiz',
    title: 'Christmas Quiz Show',
    emoji: '🏆',
    blurb: 'Teams, a countdown and 64 questions at four levels.',
    ages: ['4-5', '6-7', '8-9', '10-12', '13-15'],
    players: '1–6 teams',
    tint: '#9C5A12',
  },
  {
    id: 'escape',
    title: 'The Locked Workshop',
    emoji: '🔐',
    blurb: 'Five locks, five puzzles and a countdown. Can your team open the workshop?',
    ages: ['10-12', '13-15'],
    players: 'Teams of 3–5',
    tint: '#3B3480',
  },
  {
    id: 'flake',
    title: 'Snowflake Maker',
    emoji: '❄️',
    blurb: 'Draw one line, get a whole snowflake. Print it for the window.',
    ages: ['4-5', '6-7', '8-9', '10-12'],
    players: '1 player',
    tint: '#2F6DB5',
  },
  {
    id: 'maze',
    title: 'Santa’s Maze',
    emoji: '🎅',
    blurb: 'Find the presents in the hedges, then bring Santa home.',
    ages: ['4-5', '6-7', '8-9', '10-12'],
    players: '1–2 players',
    tint: '#1F6B45',
  },
  {
    id: 'snap',
    title: 'Santa Snap',
    emoji: '👏',
    blurb: 'Two cards the same? First hand on the button wins the point.',
    ages: ['4-5', '6-7', '8-9', '10-12', '13-15'],
    players: '2 players',
    tint: '#8A2F7A',
  },
  {
    id: 'race',
    title: 'Reindeer Race',
    emoji: '🏁',
    blurb: 'Tap to gallop on GO. Do not tap on STOP: you slide back!',
    ages: ['4-5', '6-7', '8-9', '10-12', '13-15'],
    players: '2–4 players',
    tint: '#A8431A',
  },
  {
    id: 'act',
    title: 'Act It or Draw It',
    emoji: '🎭',
    blurb: 'One of you sees the secret card, the team has to guess it.',
    ages: ['4-5', '6-7', '8-9', '10-12', '13-15'],
    players: '2–4 teams',
    tint: '#5B3FA6',
  },
  {
    id: 'tower',
    title: 'Present Tower',
    emoji: '📦',
    blurb: 'Drop the presents on top of each other. How high can you go?',
    ages: ['4-5', '6-7', '8-9', '10-12', '13-15'],
    players: '1 player, take turns',
    tint: '#8C5A2B',
  },
  {
    id: 'cannon',
    title: 'Snowball Cannon',
    emoji: '🎯',
    blurb: 'Set the angle and the power, mind the wind, hit the coal.',
    ages: ['8-9', '10-12', '13-15'],
    players: '1–2 players',
    tint: '#34557F',
  },
];

/** The game with this id, or undefined for an address that names none. */
export function gameById(id: string): GameInfo | undefined {
  return GAMES.find((g) => g.id === id);
}

/** Whether the seasonal links are shown: from 1 December to 10 January. */
export function isChristmasSeason(date: Date): boolean {
  const month = date.getMonth();
  return month === 11 || (month === 0 && date.getDate() <= 10);
}
