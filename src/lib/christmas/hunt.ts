/**
 * "The Great Present Hunt": a treasure hunt for a group of mixed ages. Every
 * card has a job for the youngest, the middle ones and the oldest, so a team
 * can only finish together:
 *  - the little ones count the bells: they say where the letter goes;
 *  - the older ones decode the letter (moved 3 places, like the elves' cipher);
 *  - the ones in between solve the riddle, which leads to the next card.
 *
 * The six places form a circle, so every team can start at a different card.
 */

export interface HuntCard {
  /** Where the coach sticks this card. */
  place: string;
  /** Bells on the card: the position of its letter in the word. */
  bells: number;
  /** The letter as printed on the card, 3 places further in the alphabet. */
  secret: string;
  /** Leads to the next card (the last one leads back to the first). */
  riddle: string;
}

/** How far the letters are moved. */
export const HUNT_SHIFT = 3;

/** The word the six letters make: teams tell it to the coach to get the treasure. */
export const HUNT_WORD = 'SLEIGH';

export const HUNT_CARDS: readonly HuntCard[] = [
  { place: 'The whiteboard', bells: 4, secret: 'L', riddle: 'I open and I close all day, but I never say a word. You knock on me before you come in.' },
  { place: 'The door', bells: 1, secret: 'V', riddle: 'I am made of glass. You can see the sky through me, but I keep the rain outside.' },
  { place: 'A window', bells: 6, secret: 'K', riddle: 'I have four legs but I cannot walk. You draw on me, eat on me and build robots on me.' },
  { place: 'A table (stick it underneath)', bells: 3, secret: 'H', riddle: 'I have a back but no head, and legs but no feet. When your legs are tired, you come to me.' },
  { place: 'The coach’s chair', bells: 5, secret: 'J', riddle: 'I am green, I wear lights, and I only come indoors in December.' },
  { place: 'The Christmas tree', bells: 2, secret: 'O', riddle: 'I am flat and wide. The coach writes on me and wipes it all away again.' },
];

/** Move a capital letter along the alphabet, round the corner after Z. */
export function shiftLetter(letter: string, by: number): string {
  const n = letter.charCodeAt(0) - 65;
  return String.fromCharCode(65 + ((((n + by) % 26) + 26) % 26));
}

/** Decode (or encode) a text: letters move, everything else stays. */
export function shiftText(text: string, by: number): string {
  return text.toUpperCase().replace(/[A-Z]/g, (c) => shiftLetter(c, by));
}
