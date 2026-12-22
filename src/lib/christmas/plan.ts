/**
 * The coach plan of the Christmas camp: one half-day per age group, and one
 * for a group of mixed ages. Times are lengths, not clock times; the page
 * works out the clock from the starting time the coach picks.
 *
 * Every activity that uses a robot kit says what to do without the kit.
 */
import type { AgeId, GameId } from './games';

export type ActivityKind = 'screen' | 'make' | 'robot' | 'move' | 'break' | 'show';

export const KINDS: Record<ActivityKind, { label: string; colour: string }> = {
  screen: { label: 'On screen', colour: '#1D4E89' },
  make: { label: 'Make', colour: '#A43A6C' },
  robot: { label: 'Robots', colour: '#9C5A12' },
  move: { label: 'Move', colour: '#0F6B6B' },
  break: { label: 'Break', colour: '#5B6475' },
  show: { label: 'Show time', colour: '#A61E37' },
};

export interface PlanActivity {
  title: string;
  emoji: string;
  minutes: number;
  kind: ActivityKind;
  /** What the children do or learn, in one sentence. */
  goal: string;
  needs: readonly string[];
  steps: readonly string[];
  easier?: string;
  harder?: string;
  /** What to do when the kit is not there or does not work. */
  without?: string;
  /** Read this before starting. */
  safety?: string;
  /** The on-screen game this activity uses. */
  game?: GameId;
  /** A lesson on the platform with more help. */
  lesson?: { id: string; title: string };
}

export type PlanId = AgeId | 'mixed';

export interface AgePlan {
  id: PlanId;
  /** On the tab: '4–5'. */
  tab: string;
  title: string;
  /** How to run this group, in one or two sentences. */
  intro: string;
  activities: readonly PlanActivity[];
}

const SNACK: PlanActivity = {
  title: 'Snack break',
  emoji: '🍪',
  minutes: 15,
  kind: 'break',
  goal: 'Everybody eats, drinks and goes to the toilet.',
  needs: ['Snack', 'Water', 'Wipes'],
  steps: ['Wash hands first.', 'Check the allergy list before you hand anything out.', 'One coach stays with the group, the other sets up the next activity.'],
};

export const PLANS: readonly AgePlan[] = [
  {
    id: '4-5',
    tab: '4–5',
    title: 'Ages 4–5',
    intro: 'Short activities, lots of moving. Nobody needs to read. Best with one adult for every five or six children.',
    activities: [
      {
        title: 'Decorate the tree',
        emoji: '🎄',
        minutes: 15,
        kind: 'screen',
        goal: 'A calm start while everybody arrives.',
        needs: ['A tablet or laptop for every 2–3 children, or one projector', 'A printer, if you want them to take the tree home'],
        steps: [
          'Open Decorate the Tree. Show how to pull a decoration onto the tree.',
          'Each child hangs three decorations, then it is the next child’s turn.',
          'Switch the lights on together: count 3, 2, 1.',
          'Press Print. The child writes or draws their name under the tree.',
        ],
        without: 'Give each child a green paper triangle, glue and paper circles to stick on.',
        game: 'tree',
      },
      {
        title: 'Party wheel warm-up',
        emoji: '⛄',
        minutes: 10,
        kind: 'move',
        goal: 'Get the wiggles out and learn each other’s names.',
        needs: ['The Party Wheel on the big screen', 'Free floor space'],
        steps: ['Stand in a circle. Everybody says their name.', 'One child spins the wheel. Read out what it says and do it together.', 'Give every child one spin.'],
        game: 'wheel',
      },
      {
        title: 'Follow the lights',
        emoji: '💡',
        minutes: 10,
        kind: 'screen',
        goal: 'See a pattern and say what comes next.',
        needs: ['A tablet, or the big screen for the whole group'],
        steps: ['Play the first round together. Say the pattern out loud: red, gold, red, gold.', 'Let one child at a time touch the bulb that fits.', 'Stop when the tree is lit up.'],
        game: 'patterns',
      },
      {
        title: 'Pattern garland',
        emoji: '🔗',
        minutes: 20,
        kind: 'make',
        goal: 'Make the same kind of pattern by hand.',
        needs: ['Red and green paper strips, about 3 × 20 cm, 10 for each child', 'Glue sticks'],
        steps: [
          'Lay out red, green, red, green on the table. Ask: what comes next?',
          'Show how to glue a strip into a ring, and how the next strip goes through it.',
          'Each child makes 8 to 10 rings and keeps the pattern.',
          'Join all the pieces into one long garland. Count the rings together and hang it up.',
        ],
        easier: 'Use tape instead of glue: it holds straight away.',
        harder: 'Try red, red, green.',
      },
      SNACK,
      {
        title: 'You are the robot',
        emoji: '🤖',
        minutes: 20,
        kind: 'robot',
        goal: 'Give clear orders, one at a time. That is coding.',
        needs: ['Masking tape: a 4 × 4 grid on the floor, squares about 40 cm', '12 paper arrows', 'A soft toy as the present'],
        steps: [
          'Put the present on one square. One child is the robot reindeer and stands on another square.',
          'The others lay arrows on the floor to lead the robot to the present.',
          'The robot follows the arrows, one step for each arrow. Did it work? If not, change one arrow.',
          'Swap robots. Then play the first three levels of Code the Reindeer together on the screen.',
        ],
        harder: 'Put two chairs on the grid as trees. The robot has to go round them.',
        without: 'If you have the mTiny robots, use their map and pen for the second half.',
        game: 'reindeer',
      },
      {
        title: 'Magic snow',
        emoji: '❄️',
        minutes: 20,
        kind: 'make',
        goal: 'Mix two things and get something new that feels cold like snow.',
        needs: ['For every 5 children: 3 cups of baking soda and half a cup of white hair conditioner', 'A big bowl and a tray', 'Paper bits and twigs for eyes and arms'],
        steps: [
          'Put the baking soda in the bowl. Let everybody feel it: dry and powdery.',
          'Add the conditioner a spoon at a time and mix with your hands until it holds together like a snowball.',
          'Ask: how does it feel now? A little cold, like real snow?',
          'Each child makes a tiny snowman on the tray.',
        ],
        safety: 'It is not food. Keep it away from eyes and mouths, and wash hands afterwards. A child with sensitive skin wears gloves or uses play dough instead.',
      },
      {
        title: 'Picture bingo',
        emoji: '🔔',
        minutes: 15,
        kind: 'screen',
        goal: 'Look, listen and find the right picture.',
        needs: ['One printed 3 × 3 card for each child (from the coach page)', '9 counters for each child: building blocks or big paper circles'],
        steps: ['Give each child a card and counters.', 'Press Next picture. Say its name together.', 'Whoever has it puts a counter on it.', 'Three in a row shouts “Bingo!”. Play on until everybody has won.'],
        safety: 'Small children still put things in their mouths: no buttons, beans or coins as counters. They can also colour the pictures instead.',
        game: 'bingo',
      },
      {
        title: 'Snowman freeze and goodbye',
        emoji: '🎶',
        minutes: 10,
        kind: 'show',
        goal: 'A happy ending, and something to show the parents.',
        needs: ['Christmas music and a speaker'],
        steps: ['Dance while the music plays. When it stops, freeze like a snowman.', 'Take a photo under the garland.', 'Hand out the printed trees and snowmen at the door.'],
      },
    ],
  },
  {
    id: '6-7',
    tab: '6–7',
    title: 'Ages 6–7',
    intro: 'They love a mission. Work in pairs with two jobs, driver and navigator, and swap often.',
    activities: [
      {
        title: 'Elf memory',
        emoji: '🧝',
        minutes: 15,
        kind: 'screen',
        goal: 'A quiet start while everybody arrives.',
        needs: ['A tablet or laptop for every 2–4 children'],
        steps: ['Choose the number of teams and start with 6 pairs.', 'Turn two cards. A match means you keep them and go again.', 'When everybody is here, finish the game you are in.'],
        harder: 'Play with 10 pairs.',
        game: 'memory',
      },
      {
        title: 'Party wheel warm-up',
        emoji: '⛄',
        minutes: 10,
        kind: 'move',
        goal: 'Wake up the whole body.',
        needs: ['The Party Wheel on the big screen', 'Free floor space'],
        steps: ['Spin, read it out, do it together.', 'After each turn the child who did it best spins next.'],
        game: 'wheel',
      },
      {
        title: 'Code the reindeer',
        emoji: '🦌',
        minutes: 25,
        kind: 'screen',
        goal: 'Plan a list of orders, test it, and fix it when it goes wrong.',
        needs: ['A tablet or laptop for each pair'],
        steps: [
          'Do level 1 of Arrows together on the big screen.',
          'In pairs: the navigator points out the way with a finger, the driver presses the arrows. Swap after every level.',
          'When the reindeer bumps, look at the red block together. Which order was wrong?',
          'Pairs that finish all five levels can help the others or try the first Robot level.',
        ],
        easier: 'Walk the way on the floor first, one child being the reindeer.',
        harder: 'Try the first two Robot levels, with “turn left” and “turn right”.',
        game: 'reindeer',
      },
      {
        title: 'Build a robot sleigh',
        emoji: '🛷',
        minutes: 40,
        kind: 'robot',
        goal: 'Build a machine that pulls, then test how much it can pull.',
        needs: ['A WeDo 2.0 set and tablet for every 2–3 children', 'A small open box or paper tray as the sleigh, and string', 'Things to load: blocks, batteries, erasers'],
        steps: [
          'Build the Drive model (the lesson “WeDo: Drive” on the platform) and test that it moves.',
          'Tie the box behind it with 20 cm of string. That is the sleigh.',
          'Load one present. Does it still pull? Add one more each time and write down the number.',
          'Change one thing, like the motor power, and test again. What helped?',
        ],
        harder: 'Make it stop by itself in front of a wall with the motion sensor.',
        without: 'Make sleighs from shoe-box lids and string. Load them and pull them over the floor, a carpet and a table. Which slides best?',
        lesson: { id: 'wedo-l7', title: 'WeDo: Drive' },
      },
      SNACK,
      {
        title: 'Balloon sleigh race',
        emoji: '🎈',
        minutes: 25,
        kind: 'make',
        goal: 'Air rushes out one way, the sleigh shoots off the other way.',
        needs: ['For each team of 3–4: 5 m of smooth string, 1 straw, 2 balloons, tape', 'Paper and pencils for a small paper sleigh', 'Chairs to tie the string to'],
        steps: [
          'Each team draws and cuts out a paper sleigh, about as big as a hand.',
          'Thread the straw onto the string. Tie the string tightly between two chairs.',
          'A coach blows up the balloon and pinches it shut without a knot. Tape it under the straw and tape the sleigh on top.',
          'Count down and let go. Measure how far it went. Try again with more air.',
        ],
        safety: 'Coaches blow up the balloons. Pick up every bit of a burst balloon at once: it can choke a small child. Ask about latex allergy.',
      },
      {
        title: 'Quiz show',
        emoji: '🏆',
        minutes: 15,
        kind: 'show',
        goal: 'A team game to finish the day.',
        needs: ['The Quiz Show on the big screen, level Little elves', 'The answer cards A, B and C for each team (from the coach page)'],
        steps: ['Make 3 or 4 teams.', 'Read the question and the answers aloud. Teams talk, then hold up a card.', 'Press Show the answer and give the points.', 'Everybody claps for every team.'],
        game: 'quiz',
      },
    ],
  },
  {
    id: '8-9',
    tab: '8–9',
    title: 'Ages 8–9',
    intro: 'They can follow a plan on their own. Give the goal first, then let them try before you help.',
    activities: [
      {
        title: 'Secret Santa messages',
        emoji: '✉️',
        minutes: 15,
        kind: 'make',
        goal: 'Write and crack a secret code.',
        needs: ['Paper and pencils'],
        steps: [
          'Write the alphabet on the board. Under each letter write the one 3 places further: A becomes D, B becomes E, X becomes A.',
          'Crack this one together: KDSSB FKULVWPDV. It says HAPPY CHRISTMAS.',
          'Everybody writes a short secret message and swaps it with a partner.',
        ],
        harder: 'Choose your own number of places and tell nobody. Can your partner still crack it?',
      },
      {
        title: 'Candy piano',
        emoji: '🍬',
        minutes: 30,
        kind: 'robot',
        goal: 'Fruit and sweets carry electricity, so they can be piano keys.',
        needs: ['A Makey Makey and a laptop for every 3–4 children', '5 clementines, big marshmallows or balls of play dough for each group', 'From the Makey Makey box: one clip for EARTH and five of the white connector wires'],
        steps: [
          'Open Candy Piano and play Jingle Bells on the keyboard first: keys A, S, D, F and G.',
          'Plug the Makey Makey into the laptop. Clip one wire to EARTH. The player holds its other end.',
          'Turn the board over. Push a wire into each of the holes A, S, D, F and G, and stick the other ends into the five clementines.',
          'Hold EARTH in one hand and touch a clementine with the other. Follow the lights on the screen.',
          'Jobs: one plays, one checks the wires, one conducts. Swap after each song.',
        ],
        harder: 'Hold hands in a chain: the first holds EARTH, the last touches the fruit. Does it still play?',
        without: 'Play on the laptop keys or the touch screen.',
        safety: 'The fruit is part of the machine now, so nobody eats it. Only use the Makey Makey with a laptop, never with a mains gadget.',
        game: 'piano',
        lesson: { id: 'mm-3', title: 'Hands on a Makey Makey' },
      },
      {
        title: 'Code the reindeer',
        emoji: '🦌',
        minutes: 20,
        kind: 'screen',
        goal: 'Think like the robot: its left is not always your left.',
        needs: ['A laptop or tablet for each pair'],
        steps: ['Start with the Robot levels: forward, turn left, turn right.', 'Before you press Go, tell your partner what will happen.', 'After a bump, change only one order and test again.'],
        easier: 'Go back to the last two Arrows levels.',
        harder: 'Try Repeat: the long road needs only 2 blocks.',
        game: 'reindeer',
      },
      SNACK,
      {
        title: 'The tallest tree',
        emoji: '🌲',
        minutes: 30,
        kind: 'make',
        goal: 'Engineers plan, build, test and improve.',
        needs: ['For each team of 3: 20 sticks of dry spaghetti', '20 small marshmallows, or play dough rolled into small balls', 'A paper star and a ruler or tape measure'],
        steps: [
          'The task: build the tallest tree that stands by itself for 10 seconds with the star on top.',
          'Two minutes to draw a plan. No building yet.',
          '15 minutes to build. Call out the time every five minutes.',
          'Measure every tree. Look at the best one: where are the triangles? They keep it stiff.',
        ],
        harder: 'Take 5 sticks away and build it again.',
        safety: 'Marshmallows usually contain gelatine: use play dough if that is a problem for a family. Nobody eats the building material.',
      },
      {
        title: 'Gift Catcher tournament',
        emoji: '🎁',
        minutes: 15,
        kind: 'screen',
        goal: 'Quick turns and fair play.',
        needs: ['One laptop and the big screen'],
        steps: ['Everybody plays one round of one minute on Fast snow.', 'Write the scores on the board.', 'The four best play a final. The others cheer.'],
        harder: 'Use the Makey Makey as the controller: left arrow, right arrow and EARTH.',
        game: 'catcher',
      },
      {
        title: 'Quiz show',
        emoji: '🏆',
        minutes: 15,
        kind: 'show',
        goal: 'A team game to finish the day.',
        needs: ['The Quiz Show on the big screen, level Junior elves', 'The answer cards A, B, C and D for each team (from the coach page)'],
        steps: ['Make 3 or 4 teams. Each team picks a captain.', 'Teams talk quietly and hold up a card before the time is up.', 'Press Show the answer, read the fact and give the points.'],
        game: 'quiz',
      },
    ],
  },
  {
    id: '10-12',
    tab: '10–12',
    title: 'Ages 10–12',
    intro: 'Give them one big challenge and enough time to fail and try again.',
    activities: [
      {
        title: 'Reindeer loops',
        emoji: '🔁',
        minutes: 15,
        kind: 'screen',
        goal: 'Use a loop to do a long job with few blocks.',
        needs: ['A laptop or tablet for each pair'],
        steps: ['Start with the Repeat levels as soon as you arrive.', 'Each level has a limit on blocks. Look for the part that comes back.', 'Who solved level 5? Show the group how.'],
        easier: 'Do the last two Robot levels first.',
        game: 'reindeer',
      },
      {
        title: 'Sleigh delivery',
        emoji: '🛷',
        minutes: 55,
        kind: 'robot',
        goal: 'Program a robot to deliver three presents to three houses.',
        needs: [
          'A robot for every 2–3 children: mBot2, EV3 or SPIKE Prime',
          'Tape for a course of about 2 × 1.5 m: a start box and three houses (squares of 25 cm)',
          'Three paper cubes for each team as presents',
        ],
        steps: [
          'Show the course and the points: 10 for a present inside a house, 5 if it touches the line, 10 extra for coming back to the start box. Take away 2 for every time a hand touches the robot.',
          'Draw the route on paper and measure it.',
          'Program one house, test it, then add the next. Do not write everything at once.',
          'After 35 minutes: the official run. Two minutes for each team, best of two tries.',
        ],
        easier: 'Deliver one present by pushing it in a straight line.',
        harder: 'Use the ultrasonic sensor to stop in front of a house, or follow a line.',
        without: 'Teams write the program on paper cards and a blindfolded child is the robot. A partner walks beside for safety.',
      },
      SNACK,
      {
        title: 'The Locked Workshop',
        emoji: '🔐',
        minutes: 35,
        kind: 'screen',
        goal: 'Five puzzles, 30 minutes, one team.',
        needs: ['A laptop for each team of 3–5', 'Paper and pencils', 'For the version with hidden cards: the five printed cards (from the coach page)'],
        steps: [
          'Read the story aloud, then start the clock for everybody at the same time.',
          'A team may split up and work on different locks.',
          'A hint costs a minute. Let them argue a bit before you offer one.',
          'More moving: choose “Cards hidden in the room”, hide the printed cards, and let them search first.',
        ],
        game: 'escape',
      },
      {
        title: 'A card that lights up',
        emoji: '💡',
        minutes: 30,
        kind: 'make',
        goal: 'Build a real circuit inside a Christmas card.',
        needs: ['For each child: 1 LED, 1 coin cell (CR2032), about 40 cm of copper tape, a folded card, clear tape, a paper clip'],
        steps: [
          'Draw a tree on the front. Make two tiny holes where the star goes and push the legs of the LED through.',
          'Inside, run one strip of copper tape from each leg to the same corner. The strips must not touch.',
          'The long leg of the LED is plus. Put the coin cell on that strip with its + side down.',
          'Fold the corner over so the other strip touches the top of the cell. Hold it with the paper clip. It lights up.',
          'It does not? Turn the cell over, then press the tape down everywhere.',
        ],
        safety: 'A coin cell that is swallowed is an emergency: go to a hospital at once. Count the cells out and count them back in, keep them away from the younger groups, and keep them at the centre unless the parents say yes.',
        lesson: { id: 'elec-paper-circuits', title: 'Paper Circuits' },
      },
      {
        title: 'Quiz show',
        emoji: '🏆',
        minutes: 15,
        kind: 'show',
        goal: 'A team game to finish the day.',
        needs: ['The Quiz Show on the big screen, level Explorers', 'The answer cards A, B, C and D for each team (from the coach page)'],
        steps: ['Make 3 or 4 teams.', 'Hold up a card before the time is up.', 'A team that can explain the answer gets a round of applause.'],
        game: 'quiz',
      },
    ],
  },
  {
    id: '13-15',
    tab: '13–15',
    title: 'Ages 13–15',
    intro: 'Treat them like a workshop crew. They finish by running a game for the younger children.',
    activities: [
      {
        title: 'Quiz duel',
        emoji: '🏆',
        minutes: 15,
        kind: 'screen',
        goal: 'A warm-up for the brain while everybody arrives.',
        needs: ['The Quiz Show on the big screen, level Engineers', 'The answer cards A, B, C and D for each team (from the coach page)'],
        steps: ['Two teams. Ten questions.', 'The team that wins chooses first in the last workshop.'],
        game: 'quiz',
      },
      {
        title: 'The musical tree',
        emoji: '🎄',
        minutes: 60,
        kind: 'robot',
        goal: 'Program an Arduino to flash five LEDs and play Jingle Bells.',
        needs: [
          'For every pair: an Arduino UNO, a breadboard, jumper wires and a laptop with the Arduino IDE',
          '5 LEDs, 5 resistors of 220 Ω and a passive buzzer',
          'A cardboard tree with five holes for the LEDs',
        ],
        steps: [
          'Wire each LED: pin to resistor, resistor to the long leg, short leg to GND. Use pins 8, 9, 10, 11 and 12.',
          'Wire the buzzer: + to pin 4, − to GND.',
          'Open roboholic.vercel.app/christmas/musical-tree.ino on the laptop: it downloads the program. Open it in the Arduino IDE (say OK when it wants to make a folder) and upload it. Lights and music should start.',
          'Now change it: another speed, another light pattern, another song.',
          'Push the LEDs through the cardboard tree and show it to the others.',
        ],
        easier: 'Start with one LED and the Blink example, then add the others.',
        harder: 'Add a push button on pin 2 that starts the show, or fade the LEDs on pins 9 and 10 with analogWrite().',
        without: 'Build it in the Arduino Lab on the platform: Examples, then “The musical Christmas tree”. It needs a login.',
      },
      SNACK,
      {
        title: 'The Locked Workshop',
        emoji: '🔐',
        minutes: 40,
        kind: 'screen',
        goal: 'Python, hexadecimal, logic gates and an Arduino, against the clock.',
        needs: ['A laptop for each team of 3–4', 'Paper and pencils'],
        steps: ['Choose Engineers: 35 minutes.', 'Start all teams at the same time.', 'No searching on the internet. Hints cost a minute.', 'Afterwards every team explains one lock to the others.'],
        easier: 'Choose Elves for a mixed or younger team.',
        game: 'escape',
      },
      {
        title: 'Choose your workshop',
        emoji: '🛠️',
        minutes: 30,
        kind: 'robot',
        goal: 'Two workshops side by side. Everybody picks one.',
        needs: ['Tello: 1 drone for 3–4 teens, charged batteries, a paper “roof” of 50 × 50 cm', 'Tinkercad: a laptop each, and a 3D printer if you have one'],
        steps: [
          'Tello, the roof landing: program the drone to take off, fly 2 m and land on the paper roof. Three tries each. Closest to the middle wins.',
          'Tinkercad, the ornament: design a flat ornament, about 5 cm wide and 3 mm thick, with a 4 mm hole for the ribbon.',
          'Print the ornaments one after the other. Each takes roughly 20 to 30 minutes, so the last ones print after the camp.',
        ],
        safety: 'One drone in the air at a time, propeller guards on, long hair tied back, and nobody inside the marked flying area.',
        without: 'No drone and no printer: cut the ornaments out of cardboard after designing them.',
        lesson: { id: 'tl-1', title: 'Meet the Tello EDU & Flight Safety' },
      },
      {
        title: 'Helper elves',
        emoji: '🧝',
        minutes: 15,
        kind: 'show',
        goal: 'Explain something to a younger child. It is harder than it looks.',
        needs: ['A game for the younger group: Code the Reindeer or Gift Catcher'],
        steps: ['Each teen takes two younger children. Have those gone home already? Then the parents who are waiting.', 'The rule: you may explain, but you may not touch the screen.', 'Finish with the musical trees all playing together.'],
        game: 'reindeer',
      },
    ],
  },
  {
    id: 'mixed',
    tab: 'All together',
    title: 'All ages together',
    intro: 'Make “families”: teams of 4 to 6 with at least one little, one middle and one older child. The older ones look after the little ones.',
    activities: [
      {
        title: 'Party wheel',
        emoji: '⛄',
        minutes: 10,
        kind: 'move',
        goal: 'Break the ice.',
        needs: ['The Party Wheel on the big screen', 'Free floor space'],
        steps: ['Each family finds a name and a cheer.', 'The youngest of each family spins.', 'The whole family does what it says.'],
        game: 'wheel',
      },
      {
        title: 'The great present hunt',
        emoji: '🗝️',
        minutes: 35,
        kind: 'move',
        goal: 'Six cards, and every age is needed for each one.',
        needs: ['The six printed hunt cards (from the coach page)', 'Paper and a pencil for each family', 'A treasure: chocolates or small gifts, in a box or behind your desk'],
        steps: [
          'Before they come: stick each card at the place written in its corner. The cards stay there for all teams.',
          'Each family starts at a different card. At every card: the little ones count the bells, the oldest decode the letter (3 letters back), the others solve the riddle that leads to the next card.',
          'Write the letter down in the place the bells say: 1 bell is the first letter.',
          'After six cards the letters make a word. The family whispers it to you and gets the treasure. The word is SLEIGH.',
        ],
        easier: 'Tell the older ones how to decode: D becomes A, E becomes B.',
        safety: 'Check the allergy list before you choose the treasure.',
      },
      SNACK,
      {
        title: 'Team bingo',
        emoji: '🔔',
        minutes: 15,
        kind: 'screen',
        goal: 'One card for each family, little ones place the counters.',
        needs: ['One printed 4 × 4 card for each family', '16 counters for each family'],
        steps: ['Press Next picture and say its name.', 'First one line, then the whole card.', 'The winning family calls the next game.'],
        game: 'bingo',
      },
      {
        title: 'Gift Catcher relay',
        emoji: '🎁',
        minutes: 20,
        kind: 'screen',
        goal: 'Everybody scores for the family.',
        needs: ['One laptop and the big screen'],
        steps: ['Each family plays one round and swaps the driver every 15 seconds.', 'Little ones play on Gentle snow, older ones on Snowstorm.', 'Write the family scores on the board.'],
        game: 'catcher',
      },
      {
        title: 'Family quiz',
        emoji: '🏆',
        minutes: 20,
        kind: 'show',
        goal: 'A last game for everybody.',
        needs: ['The Quiz Show on the big screen', 'The answer cards A, B, C and D for each family (from the coach page)'],
        steps: ['Play five questions of Little elves: only the youngest may answer.', 'Then five of Junior elves for the middle ones and five of Explorers for the oldest.', 'Add up the points, clap for everybody and take the group photo.'],
        game: 'quiz',
      },
    ],
  },
];

/** Minutes of a whole plan. */
export function planMinutes(plan: AgePlan): number {
  return plan.activities.reduce((n, a) => n + a.minutes, 0);
}

/** Clock times for a plan that starts at `start` ('09:00'): one [from, to] per activity. */
export function planClock(plan: AgePlan, start: string): [string, string][] {
  // An emptied time field counts as nine o'clock.
  const parts = /^(\d{1,2}):(\d{2})/.exec(start);
  let at = parts ? Number(parts[1]) * 60 + Number(parts[2]) : 9 * 60;
  const show = (t: number) => `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  return plan.activities.map((a) => {
    const from = show(at);
    at += a.minutes;
    return [from, show(at)];
  });
}

/** What to get ready the evening before. */
export const TONIGHT: readonly { title: string; items: readonly string[] }[] = [
  {
    title: 'Charge and test',
    items: [
      'Charge tablets, laptops, robots and Tello batteries.',
      'iPads: they need iPadOS 13 or newer (Settings, General, About). So that they do not go dark: Settings, Display & Brightness, Auto-Lock, Never.',
      'Load the games page again on every device: you must see the button “Show us on the TV”. Play one game with sound. No sound on an iPad? Switch its silent mode off.',
      'Try the projector and the speakers.',
      'Live TV, in the rooms of the camp: connect a laptop to each TV, open /christmas/tv, press Start, put one tablet on it and play the small maze. It must move on the TV too. Tomorrow there is a new number.',
      'Each TV: switch off its “auto power off” (on many sets it ends after four hours). Each laptop: charger in, lid open, no updates in the morning.',
    ],
  },
  {
    title: 'Print',
    items: [
      'This plan, one for each coach.',
      'Bingo cards, one for each child (3 × 3 for ages 4–7, 4 × 4 for the others).',
      'Answer cards for the quiz, one page for each team.',
      'Hunt cards, one set, for a group of mixed ages.',
      'Workshop cards, only if you hide them in the room.',
      'The ten paper games, once for each room, and a few puzzles: without power you cannot print.',
    ],
  },
  {
    title: 'Buy or find',
    items: [
      'Ages 4–5: red and green paper, glue sticks, masking tape, baking soda, white hair conditioner, a soft toy.',
      'Ages 6–7: string, straws, balloons, tape, small boxes.',
      'Ages 8–9: clementines, dry spaghetti, small marshmallows or play dough.',
      'Ages 10–12: LEDs, CR2032 coin cells, copper tape, card, paper clips.',
      'Ages 13–15: LEDs, 220 Ω resistors, passive buzzers, cardboard.',
      'Everybody: plain and squared paper, pencils, dice, snacks, wipes and something for the treasure.',
    ],
  },
  {
    title: 'Ask the parents',
    items: ['Food allergies and food rules (nuts, gelatine).', 'Latex allergy, because of the balloons.', 'May we take photos?'],
  },
];
