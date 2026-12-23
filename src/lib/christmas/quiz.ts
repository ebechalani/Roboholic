/**
 * The questions of the Christmas Quiz Show, at four levels. The coach reads
 * the first level aloud, so its answers have pictures.
 *
 * The right answer is always written first here; the game shuffles them.
 */
import type { Level } from './challenge';
import { shuffled, type Rng } from './rng';

export type QuizLevel = 'little' | 'junior' | 'explorer' | 'engineer';

export interface QuizQuestion {
  q: string;
  /** A picture or a piece of code shown under the question. */
  show?: { kind: 'picture' | 'code'; text: string };
  /** The answers, the right one first. */
  answers: readonly string[];
  /** Said after the answer: why, or something worth knowing. */
  fact: string;
}

export const QUIZ_LEVELS: Record<QuizLevel, { label: string; ages: string; seconds: number }> = {
  little: { label: 'Little elves', ages: 'Ages 4–7, read aloud', seconds: 20 },
  junior: { label: 'Junior elves', ages: 'Ages 8–9', seconds: 20 },
  explorer: { label: 'Explorers', ages: 'Ages 10–12', seconds: 25 },
  engineer: { label: 'Engineers', ages: 'Ages 13–15', seconds: 30 },
};

/** Questions in one game. */
export const QUIZ_LENGTH = 10;

export const QUESTIONS: Record<QuizLevel, readonly QuizQuestion[]> = {
  little: [
    { q: 'What goes on top of the Christmas tree?', answers: ['⭐ A star', '🧦 A sock', '🥕 A carrot'], fact: 'The star shines at the very top.' },
    { q: 'Who pulls Santa’s sleigh?', answers: ['🦌 Reindeer', '🐘 Elephants', '🐟 Fish'], fact: 'Reindeer are real animals. They live where it is very cold.' },
    { q: 'What colour is Rudolph’s nose?', answers: ['🔴 Red', '🔵 Blue', '⚫ Black'], fact: 'It shines bright red.' },
    { q: 'What is a snowman made of?', answers: ['❄️ Snow', '🍞 Bread', '🍫 Chocolate'], fact: 'When it gets warm, he melts into water.' },
    { q: 'What do you put on your hands when it is cold?', answers: ['🧤 Gloves', '👟 Shoes', '👓 Glasses'], fact: 'Gloves keep your fingers warm.' },
    { q: 'What comes next?', show: { kind: 'picture', text: '🔴 🔵 🔴 🔵 ❔' }, answers: ['🔴 Red', '🔵 Blue', '⭐ A star'], fact: 'Red, blue, red, blue. That is a pattern.' },
    { q: 'How many presents can you count?', show: { kind: 'picture', text: '🎁 🎁 🎁 🎁' }, answers: ['4', '3', '6'], fact: 'One, two, three, four.' },
    { q: 'Mix blue paint and yellow paint. What do you get?', answers: ['🎄 Green', '🍓 Red', '🍇 Purple'], fact: 'Green, like the Christmas tree.' },
    { q: 'What does a robot need to move?', answers: ['🔋 A battery', '🍪 A cookie', '🛏️ A nap'], fact: 'The battery gives the robot its energy.' },
    { q: 'Which one is cold?', answers: ['🍦 Ice cream', '🔥 Fire', '☀️ The sun'], fact: 'Ice cream is frozen, like snow.' },
    { q: 'What shape is a Christmas ball?', answers: ['⚽ Round', '📦 Square', '🔺 Triangle'], fact: 'Round, so it can roll away. Be careful!' },
    { q: 'What do we say when someone gives us a present?', answers: ['😊 Thank you', '👋 Goodbye', '😴 Good night'], fact: 'And we can give a big smile too.' },
    { q: 'Which animal loves the snow and ice?', answers: ['🐧 A penguin', '🐪 A camel', '🦁 A lion'], fact: 'Its thick feathers keep it warm.' },
    { q: 'In the stories, how does Santa come into the house?', answers: ['🏠 Down the chimney', '🚿 Out of the shower', '📺 Out of the TV'], fact: 'That is why his boots are so black.' },
    { q: 'Which one is the biggest?', answers: ['🦌 A reindeer', '🐭 A mouse', '🐜 An ant'], fact: 'With its antlers, a reindeer is taller than you.' },
    { q: 'What sound does a big bell make?', answers: ['🔔 Ding dong', '🐮 Moo', '🚗 Beep beep'], fact: 'Say it all together: ding dong!' },
  ],
  junior: [
    { q: 'How many arms does a snowflake usually have?', answers: ['6', '4', '5', '9'], fact: 'Frozen water builds itself into six-sided shapes.' },
    { q: 'Which day is Christmas Eve?', answers: ['24 December', '23 December', '25 December', '31 December'], fact: '“Eve” means the day before.' },
    { q: 'At what temperature does water freeze?', answers: ['0 °C', '10 °C', '50 °C', '100 °C'], fact: 'And at 100 °C it boils.' },
    { q: 'What is special about female reindeer?', answers: ['They have antlers too', 'They can fly', 'They have blue fur', 'They have six legs'], fact: 'In every other kind of deer, normally only the males grow antlers.' },
    { q: 'What do we call a tree that stays green all winter?', answers: ['Evergreen', 'Snowgreen', 'Everlight', 'Nevergreen'], fact: 'Firs, pines and cedars are evergreen.' },
    { q: 'In Lebanon, which spiced pudding do families make for a new baby and at Christmas?', answers: ['Meghli', 'Knefeh', 'Baklava', 'Maamoul'], fact: 'It is made with rice flour, caraway and cinnamon, with nuts on top.' },
    { q: 'What is a bûche de Noël?', answers: ['A cake that looks like a log', 'A wooden sleigh', 'A tall candle', 'A Christmas card'], fact: 'Bûche is French for log.' },
    { q: 'When it is Christmas in Australia, what season is it there?', answers: ['Summer', 'Winter', 'Spring', 'Autumn'], fact: 'Some families there have Christmas lunch on the beach.' },
    { q: 'Which part of a robot works like our eyes and ears?', answers: ['Sensors', 'Wheels', 'Batteries', 'Screws'], fact: 'Sensors tell the robot what is happening around it.' },
    { q: 'What tells a robot what to do?', answers: ['A program', 'A magnet', 'A mirror', 'A song'], fact: 'A program is a list of orders, one after the other.' },
    { q: '8 reindeer, 4 legs each. How many legs?', answers: ['32', '12', '24', '48'], fact: '8 × 4 = 32.' },
    { q: 'Where do polar bears live?', answers: ['In the far north', 'In the far south', 'In the desert', 'In the jungle'], fact: 'Penguins in Antarctica are at the other end of the world, so the two never meet.' },
    { q: 'Which of these is NOT a reindeer in the famous old poem?', answers: ['Sparky', 'Dasher', 'Comet', 'Blitzen'], fact: 'The poem has eight: Dasher, Dancer, Prancer, Vixen, Comet, Cupid, Donder and Blitzen.' },
    { q: 'What do Christmas lights need to shine?', answers: ['Electricity', 'Snow', 'Music', 'Salt'], fact: 'The current has to go all the way round and back. That is a circuit.' },
    { q: 'How many doors does an Advent calendar usually have?', answers: ['24', '7', '12', '31'], fact: 'One for each day from 1 to 24 December.' },
    { q: 'Which tree is on the flag of Lebanon?', answers: ['The cedar', 'The palm', 'The olive', 'The pine'], fact: 'Some cedars in Lebanon are more than a thousand years old.' },
  ],
  explorer: [
    { q: 'Every year one country sends London a giant Christmas tree. Which country?', answers: ['Norway', 'Canada', 'Switzerland', 'Germany'], fact: 'Norway has done it since 1947, to say thank you for help in the Second World War.' },
    { q: '“Silent Night” was sung for the first time in 1818. In which country?', answers: ['Austria', 'Italy', 'England', 'Spain'], fact: 'In a small church near Salzburg.' },
    { q: 'What is binary 101 in ordinary numbers?', answers: ['5', '3', '6', '101'], fact: '4 + 0 + 1 = 5.' },
    { q: 'What do the letters LED stand for?', answers: ['Light-emitting diode', 'Low-energy device', 'Long electric display', 'Light-energy detector'], fact: 'Emitting means sending out.' },
    { q: 'What are wild reindeer called in North America?', answers: ['Caribou', 'Moose', 'Elk', 'Bison'], fact: 'Reindeer and caribou are the same species.' },
    { q: 'When is the shortest day of the year in Lebanon?', answers: ['Around 21 December', 'Around 21 March', 'Around 21 June', 'Around 1 February'], fact: 'It is called the winter solstice. After it, the days get longer.' },
    { q: 'Why does salt melt the ice on a road?', answers: ['Salty water freezes at a lower temperature', 'Salt is warm', 'Salt soaks up the cold', 'Salt makes the road rough'], fact: 'So the ice turns to water even a little below 0 °C.' },
    { q: 'A robot does this 4 times: drive forward, turn right 90°. What does it draw?', answers: ['A square', 'A circle', 'A triangle', 'A star'], fact: 'Four equal sides, four right angles.' },
    { q: 'Which sensor measures distance with sound, the way a bat does?', answers: ['Ultrasonic sensor', 'Light sensor', 'Touch sensor', 'Colour sensor'], fact: 'It sends out a sound too high for us to hear and times the echo.' },
    { q: 'Where does the red Christmas flower, the poinsettia, come from?', answers: ['Mexico', 'China', 'Norway', 'Egypt'], fact: 'The red parts are leaves. The real flowers are the tiny yellow bits in the middle.' },
    { q: 'What is under the ice at the North Pole?', answers: ['The sea', 'Rock', 'Sand', 'A volcano'], fact: 'The North Pole is in the Arctic Ocean. The South Pole is on land.' },
    { q: '“Feliz Navidad” means Merry Christmas in which language?', answers: ['Spanish', 'Italian', 'Greek', 'Turkish'], fact: 'In Italian it is “Buon Natale”.' },
    { q: 'A robot wraps 40 presents an hour. How long for 1,200 presents?', answers: ['30 hours', '20 hours', '40 hours', '48 hours'], fact: '1,200 ÷ 40 = 30.' },
    { q: 'In coding, what do we call something that repeats?', answers: ['A loop', 'A bug', 'A sprite', 'A variable'], fact: 'Christmas lights that flash again and again run on a loop.' },
    { q: 'In which country did decorating a Christmas tree first become a tradition?', answers: ['Germany', 'Egypt', 'United States', 'Japan'], fact: 'Families there were doing it in the 1500s.' },
    { q: 'What is 26 December called in Britain?', answers: ['Boxing Day', 'Tree Day', 'Snow Day', 'Sleigh Day'], fact: 'People gave a “Christmas box”, a small gift, to workers.' },
  ],
  engineer: [
    { q: 'In the song you get gifts for twelve days, and every day you get all the earlier ones again. How many gifts is that in total?', answers: ['364', '78', '144', '365'], fact: '1 + 3 + 6 + 10 + … + 78 = 364. One for every day of the year, almost.' },
    { q: 'How many times does this print “Ho!”?', show: { kind: 'code', text: 'for i in range(1, 4):\n    print("Ho!")' }, answers: ['3', '4', '1', '5'], fact: 'range(1, 4) gives 1, 2 and 3. It stops before 4.' },
    { q: 'The tree may light up only when switch A and switch B are both on. Which logic gate do you need?', answers: ['AND', 'OR', 'XOR', 'NOT'], fact: 'OR would already light it with one switch.' },
    { q: 'Which scientist was born on Christmas Day 1642, by the calendar used in England then?', answers: ['Isaac Newton', 'Albert Einstein', 'Marie Curie', 'Galileo Galilei'], fact: 'By today’s calendar his birthday is 4 January 1643.' },
    { q: 'Which space telescope was launched on 25 December 2021?', answers: ['James Webb', 'Hubble', 'Kepler', 'Spitzer'], fact: 'It works about 1.5 million kilometres from Earth.' },
    { q: 'On Christmas Eve 1968, astronauts circled the Moon for the first time. Which mission was it?', answers: ['Apollo 8', 'Apollo 11', 'Apollo 13', 'Gemini 4'], fact: 'Seven months later Apollo 11 landed on the Moon.' },
    { q: 'Why do we put a resistor in series with an LED?', answers: ['To limit the current', 'To make it change colour', 'To store energy', 'To make it louder'], fact: 'Without it, too much current flows and the LED burns out.' },
    { q: 'What colour is #00FF00 on a web page?', answers: ['Green', 'Red', 'Blue', 'White'], fact: 'Two digits each for red, green and blue. Here only green is full.' },
    { q: 'What can PWM do for an LED on an Arduino?', answers: ['Make it brighter or dimmer', 'Change its colour', 'Make it play music', 'Charge it'], fact: 'It switches the LED on and off too fast for your eyes. More “on” time looks brighter.' },
    { q: 'Where does the X in Xmas come from?', answers: ['The Greek letter chi, the first letter of Christ', 'A pirate map', 'The Roman number ten', 'A spelling mistake'], fact: 'In Greek, Christ is written Χριστός.' },
    { q: 'What is 1010 + 0110 in binary?', answers: ['10000', '1110', '10110', '11000'], fact: '10 + 6 = 16, and 16 is 10000.' },
    { q: 'Who wrote “A Christmas Carol”, the story of Scrooge?', answers: ['Charles Dickens', 'Mark Twain', 'Jules Verne', 'William Shakespeare'], fact: 'It came out in December 1843.' },
    { q: 'An old string has 50 bulbs wired in series. One burns out and breaks the circuit. What happens?', answers: ['They all go out', 'Only that one goes out', 'The others get brighter', 'Half of them go out'], fact: 'In series there is only one road for the current. Break it anywhere and it stops everywhere.' },
    { q: 'What is the biggest number analogRead() can give on an Arduino UNO?', answers: ['1023', '255', '100', '5000'], fact: 'It measures with 10 bits, so there are 1,024 steps: 0 to 1023.' },
    { q: 'A sleigh covers 90 km in an hour and a half. What is its average speed?', answers: ['60 km/h', '45 km/h', '90 km/h', '135 km/h'], fact: '90 ÷ 1.5 = 60.' },
    { q: 'What does this Arduino line do?', show: { kind: 'code', text: 'tone(4, 440, 1000);' }, answers: ['Plays a note on pin 4 for one second', 'Blinks an LED 440 times', 'Waits 4 seconds', 'Reads a sensor on pin 440'], fact: '440 hertz is the note A. The last number is milliseconds.' },
  ],
};

/** A question ready to show: its answers in a random order. */
export interface AskedQuestion {
  question: QuizQuestion;
  answers: string[];
  /** Which of `answers` is right. */
  right: number;
}

/** The questions of one game: `QUIZ_LENGTH` different ones, in a random order. */
export function drawQuiz(level: QuizLevel, rng: Rng, length = QUIZ_LENGTH): AskedQuestion[] {
  return shuffled(rng, QUESTIONS[level])
    .slice(0, length)
    .map((question) => {
      const answers = shuffled(rng, question.answers);
      return { question, answers, right: answers.indexOf(question.answers[0]) };
    });
}

// ── In a challenge ───────────────────────────────────────────────
// Every tablet is one team, and all of them see the same question at the same
// moment. Nothing is sent for that: the questions come from the seed of the
// challenge, and the clock says which one is on.

/** Seconds to answer a question, and seconds in which the right answer is on the screen after that. */
export const VERSUS_ANSWER = 16;
export const VERSUS_SHOWN = 4;
const VERSUS_WINDOW = (VERSUS_ANSWER + VERSUS_SHOWN) * 1000;

/** How many whole questions fit into a round of so many seconds. */
export const versusLength = (seconds: number) => Math.max(1, Math.floor((seconds * 1000) / VERSUS_WINDOW));

/** Whose questions the three levels of a challenge ask. "Ages 10 and up" are two of our levels. */
const VERSUS_BANKS: readonly (readonly QuizLevel[])[] = [['little'], ['junior'], ['explorer', 'engineer']];

/**
 * The questions of a challenge: the same ones in the same order for every team
 * with the same seed. For the big ones the second half comes from the
 * engineers, so the quiz gets harder. A level has 16 questions: a very long
 * round gets no more than there are.
 */
export function drawVersusQuiz(level: Level, rng: Rng, length: number): AskedQuestion[] {
  const banks = VERSUS_BANKS[level];
  let asked: AskedQuestion[] = [];
  banks.forEach((bank, i) => {
    // The same number from every level; the easier one gets the odd question.
    const share = Math.ceil((length - asked.length) / (banks.length - i));
    asked = asked.concat(drawQuiz(bank, rng, share));
  });
  return asked;
}

/** Where the quiz of a challenge stands. */
export interface VersusNow {
  /** The question on the screen, counted from 0. With the number of questions: all of them are over. */
  k: number;
  /** The time to answer is up, and the right answer is on the screen. */
  shown: boolean;
  /** Milliseconds that are left to answer. */
  left: number;
}

/** `ms`: milliseconds since GO. `length`: how many questions there are. */
export function versusNow(ms: number, length: number): VersusNow {
  const at = Math.max(0, ms);
  const k = Math.floor(at / VERSUS_WINDOW);
  if (k >= length) return { k: length, shown: true, left: 0 };
  const left = Math.max(0, k * VERSUS_WINDOW + VERSUS_ANSWER * 1000 - at);
  return { k, shown: left === 0, left };
}

/** What a team answered: which of the answers, and how many milliseconds were left then. */
export interface VersusPick {
  choice: number;
  left: number;
}

/** The points for one answer: 100 for the right one and up to 50 more for a quick one. A wrong one brings nothing, so guessing does not pay. */
export function versusPoints(right: boolean, left: number): number {
  if (!right) return 0;
  return 100 + Math.round(50 * Math.min(1, Math.max(0, left / (VERSUS_ANSWER * 1000))));
}

/**
 * The points of a team, and how many answers were right. A question counts
 * only when its answer is on the screen: points that come at once would tell
 * the whole room on the TV which answer is the right one.
 */
export function versusScore(quiz: readonly AskedQuestion[], picks: readonly (VersusPick | undefined)[], now: VersusNow): { points: number; right: number } {
  let points = 0;
  let right = 0;
  quiz.forEach((asked, k) => {
    const pick = picks[k];
    if (!pick || pick.choice !== asked.right || k > now.k || (k === now.k && !now.shown)) return;
    points += versusPoints(true, pick.left);
    right++;
  });
  return { points, right };
}
