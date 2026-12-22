/**
 * The Christmas pictures of Picture Bingo and Elf Memory, and the cards made
 * from them. Only emoji that Windows 10 and older tablets can draw.
 */
import { shuffled, type Rng } from './rng';

export interface Picture {
  id: string;
  emoji: string;
  word: string;
}

export const PICTURES: readonly Picture[] = [
  { id: 'tree', emoji: '🎄', word: 'Tree' },
  { id: 'santa', emoji: '🎅', word: 'Santa' },
  { id: 'gift', emoji: '🎁', word: 'Present' },
  { id: 'star', emoji: '⭐', word: 'Star' },
  { id: 'bell', emoji: '🔔', word: 'Bell' },
  { id: 'reindeer', emoji: '🦌', word: 'Reindeer' },
  { id: 'snowman', emoji: '⛄', word: 'Snowman' },
  { id: 'snowflake', emoji: '❄️', word: 'Snowflake' },
  { id: 'candle', emoji: '🕯️', word: 'Candle' },
  { id: 'cookie', emoji: '🍪', word: 'Cookie' },
  { id: 'lollipop', emoji: '🍭', word: 'Lollipop' },
  { id: 'sweet', emoji: '🍬', word: 'Sweet' },
  { id: 'bow', emoji: '🎀', word: 'Bow' },
  { id: 'robot', emoji: '🤖', word: 'Robot' },
  { id: 'penguin', emoji: '🐧', word: 'Penguin' },
  { id: 'heart', emoji: '❤️', word: 'Heart' },
  { id: 'house', emoji: '🏠', word: 'House' },
  { id: 'music', emoji: '🎵', word: 'Music' },
  { id: 'cake', emoji: '🎂', word: 'Cake' },
  { id: 'milk', emoji: '🥛', word: 'Milk' },
  { id: 'carrot', emoji: '🥕', word: 'Carrot' },
  { id: 'train', emoji: '🚂', word: 'Train' },
  { id: 'moon', emoji: '🌙', word: 'Moon' },
  { id: 'bear', emoji: '🐻', word: 'Bear' },
];

/** A bingo card: the pictures from left to right, top to bottom. */
export type BingoCard = Picture[];

/** Pictures on a side of a bingo card: 3 for the little ones, 4 for the others. */
export type BingoSize = 3 | 4;

/**
 * Cards for a group. No two cards hold the same set of pictures, so two
 * children can never fill the whole card at the same moment by accident.
 */
export function makeBingoCards(count: number, size: BingoSize, rng: Rng): BingoCard[] {
  const cards: BingoCard[] = [];
  const seen = new Set<string>();
  while (cards.length < count) {
    const card = shuffled(rng, PICTURES).slice(0, size * size);
    const key = card
      .map((p) => p.id)
      .sort()
      .join();
    if (seen.has(key)) continue;
    seen.add(key);
    cards.push(card);
  }
  return cards;
}

/** One card of the memory game. */
export interface MemoryCard {
  key: string;
  picture: Picture;
}

/** A shuffled deck with `pairs` different pictures, twice each. */
export function makeMemoryDeck(pairs: number, rng: Rng): MemoryCard[] {
  const chosen = shuffled(rng, PICTURES).slice(0, pairs);
  return shuffled(
    rng,
    chosen.flatMap((picture) => [
      { key: `${picture.id}-1`, picture },
      { key: `${picture.id}-2`, picture },
    ]),
  );
}
