/** The cards of "Act It or Draw It": one child acts or draws, the team guesses. */
import { PICTURES } from './pictures';
import { shuffled, type Rng } from './rng';

export type ActLevel = 'little' | 'middle' | 'big';

export interface ActCard {
  word: string;
  /** The little ones cannot read yet. */
  emoji?: string;
  how: 'act' | 'draw';
}

export const ACT_LEVELS: Record<ActLevel, { label: string; ages: string; seconds: number }> = {
  little: { label: 'With pictures', ages: 'Ages 4–6', seconds: 90 },
  middle: { label: 'Easy words', ages: 'Ages 7–9', seconds: 75 },
  big: { label: 'Hard words', ages: 'Ages 10 and up', seconds: 60 },
};

/** Little ones act only what has a movement or a sound; the rest they draw. */
const LITTLE_ACT = ['santa', 'bell', 'reindeer', 'snowman', 'robot', 'penguin', 'bear', 'train'];
const LITTLE_DRAW = ['tree', 'gift', 'star', 'snowflake', 'candle', 'heart', 'house', 'moon', 'carrot', 'lollipop'];

const WORDS: Record<'middle' | 'big', Record<ActCard['how'], readonly string[]>> = {
  middle: {
    act: ['Building a snowman', 'Throwing a snowball', 'Ice skating', 'Opening a present', 'Santa in the chimney', 'Wrapping a present', 'Baking cookies', 'Skiing', 'Ringing a bell', 'A robot dancing', 'Singing a carol', 'Putting the star on the tree'],
    draw: ['Sleigh', 'Christmas tree', 'Stocking', 'Candy cane', 'Gingerbread man', 'Igloo', 'Santa’s hat', 'Fireplace', 'Reindeer', 'Mittens', 'Snow globe', 'Robot with a scarf'],
  },
  big: {
    act: ['Getting a present you do not like', 'Walking on thin ice', 'Untangling the Christmas lights', 'A penguin on a hot day', 'Missing the last bus in the snow', 'An elf who works too much', 'Eating soup that is too hot', 'Taking a family photo', 'A robot with an empty battery', 'Hiding a present', 'Falling asleep at the table', 'A reindeer learning to fly'],
    draw: ['North Pole', 'White Christmas', 'Traffic jam', 'Secret Santa', 'Snowstorm', 'Winter holiday', 'Santa’s workshop', 'Jingle Bells', 'Midnight', 'Family dinner', 'Avalanche', 'Wish list'],
  },
};

/** All the cards of a level, shuffled, acting and drawing in turn. */
export function actDeck(level: ActLevel, rng: Rng): ActCard[] {
  const cards = (how: ActCard['how']): ActCard[] => {
    if (level !== 'little') return shuffled(rng, WORDS[level][how]).map((word) => ({ word, how }));
    const ids = how === 'act' ? LITTLE_ACT : LITTLE_DRAW;
    return shuffled(rng, PICTURES.filter((p) => ids.includes(p.id))).map((p) => ({ word: p.word, emoji: p.emoji, how }));
  };
  const act = cards('act');
  const draw = cards('draw');
  return Array.from({ length: Math.min(act.length, draw.length) }, (_, i) => [act[i], draw[i]]).flat();
}

/**
 * The place in the deck of the card for this turn. The deck goes act, draw,
 * act, draw: with an even number of teams it moves on by one card every round,
 * or the same team would act the whole game.
 */
export function cardAt(turn: number, teams: number, cards: number): number {
  return (turn + (teams % 2 === 0 ? Math.floor(turn / teams) : 0)) % cards;
}

/** Another card of the same kind for this place; the old one goes behind all the others. */
export function otherCard(deck: readonly ActCard[], at: number): ActCard[] {
  const places = deck.flatMap((c, i) => (i >= at && c.how === deck[at].how ? [i] : []));
  const next = [...deck];
  places.forEach((place, i) => (next[place] = deck[places[(i + 1) % places.length]]));
  return next;
}
