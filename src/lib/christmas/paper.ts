/** Ten games with paper and pencils only: for a power cut, a slow Wi-Fi or tired eyes. */
export interface PaperGame {
  title: string;
  ages: string;
  minutes: number;
  needs: string;
  steps: readonly string[];
}

export const PAPER_GAMES: readonly PaperGame[] = [
  {
    title: 'Santa on your head',
    ages: 'Ages 4 and up',
    minutes: 10,
    needs: 'A paper plate or a book, a sheet and a pencil for each child',
    steps: [
      'Everybody puts the sheet on their head, on top of the plate, and holds it with one hand.',
      'Say slowly: draw a face. Now the hat. Now the beard. Now two eyes. Nobody may look.',
      'Take the sheets down and laugh. Show them all: 2 points if the eyes are in the face, 1 point if the beard touches the chin.',
    ],
  },
  {
    title: 'Roll a snowman',
    ages: 'Ages 4–8',
    minutes: 10,
    needs: 'One dice for every 3–4 children, a sheet and a pencil for each child',
    steps: [
      'Draw on the board, each next to its dots: 1 = body, 2 = head, 3 = eyes, 4 = carrot nose, 5 = hat, 6 = arms.',
      'Take turns with the dice. Draw the part you rolled. The body comes first, then the head, then the rest.',
      'You have that part already? Pass the dice on. The first complete snowman wins.',
    ],
  },
  {
    title: 'Fold-over elf',
    ages: 'Ages 5 and up',
    minutes: 15,
    needs: 'A sheet folded in four strips and a pencil for each child',
    steps: [
      'Everybody draws a head with a hat in the top strip, then folds it back so only the neck lines can be seen.',
      'Pass the sheet to the left. Draw the arms and the tummy, fold, pass. Then the legs, fold, pass. Then the shoes.',
      'Unfold the sheets. Give every elf a name.',
    ],
  },
  {
    title: 'Snowball questions',
    ages: 'Ages 6 and up',
    minutes: 10,
    needs: 'One sheet and a pencil for each child, free floor space',
    steps: [
      'Everybody writes a question for the others, for example: what is your favourite Christmas food? Younger ones draw a thing, and the finder says what it is.',
      'Crumple the sheets into snowballs. Two teams, one line in the middle. Throw for 30 seconds, never at faces.',
      'Stop! Everybody picks up one snowball, reads the question out loud and answers it.',
    ],
  },
  {
    title: 'Human printer',
    ages: 'Ages 6–12',
    minutes: 15,
    needs: 'Squared paper, one pencil for every two children',
    steps: [
      'One child colours squares in a 6 × 6 grid to make a small picture: a tree, a present, a star. The partner does not see it.',
      'Read it out row by row like a computer: white, white, black, black, white, white.',
      'The partner is the printer and colours the squares. Compare the two pictures, then change places. Every wrong square is a bug.',
    ],
  },
  {
    title: 'Find the sleigh',
    ages: 'Ages 8 and up',
    minutes: 25,
    needs: 'Squared paper and a pencil for each child',
    steps: [
      'Everybody draws two 8 × 8 grids with A–H and 1–8. Hide on the first one: a sleigh (4 squares in a straight line), two reindeer (3 squares each, straight too) and three presents (1 square each).',
      'Take turns to call a square: D5! The other says snow (miss) or found (hit). Mark your calls on the second grid.',
      'Whoever finds everything first wins.',
    ],
  },
  {
    title: 'Tree and star relay',
    ages: 'Ages 6 and up',
    minutes: 10,
    needs: 'A 3 × 3 grid on the floor with tape, three paper trees and three paper stars',
    steps: [
      'Two teams in two lines. The first of each team runs and puts a tree or a star in a square, runs back and touches the next hand.',
      'All three are down? The next runner moves one of their own to another square.',
      'Three in a row wins. Best of five.',
    ],
  },
  {
    title: 'Present by air mail',
    ages: 'Ages 7 and up',
    minutes: 20,
    needs: 'Two sheets and a pencil for each child, tape, three hoops or tape circles on the floor',
    steps: [
      'Everybody folds a paper plane and writes their name on it.',
      'Fly from a line on the floor. The circles are chimneys at 2, 4 and 6 metres: 1, 3 and 5 points. Three flights each. Nobody stands in front of the line: everybody flies, then everybody fetches.',
      'Change one thing on your plane, only one, and fly again. Did it get better? That is how engineers test.',
    ],
  },
  {
    title: 'Star on the tower',
    ages: 'Ages 8 and up',
    minutes: 20,
    needs: 'Ten sheets, 50 cm of tape and one paper star for each team of 3–4, a tape measure',
    steps: [
      'Build the highest tower that carries the star. You have 12 minutes, and only the ten sheets and the tape.',
      'Say when 5 minutes and 1 minute are left. Then hands off!',
      'A tower counts if it stands for 10 seconds. Measure from the floor to the star. Ask the winners which shape was strong.',
    ],
  },
  {
    title: 'Christmas letters',
    ages: 'Ages 9 and up',
    minutes: 15,
    needs: 'A sheet with five columns and a pencil for each child or pair',
    steps: [
      'Columns: food, country, present, something cold, a name. One child says the alphabet silently, another says stop: that is the letter. Skip Q, U, X, Y and Z.',
      'Fill every column with a word that starts with this letter. The first one who has finished says stop, or the coach does after 2 minutes, and all pencils go down.',
      '10 points for a word nobody else has, 5 points for a word that others have too. Play five letters.',
    ],
  },
];
