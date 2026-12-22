/*
  Christmas - The musical Christmas tree
  --------------------------------------
  Five LEDs swap places on every note while a buzzer plays
  the chorus of Jingle Bells.

  Parts: five LEDs on pins 8 to 12 (each with a 220 ohm resistor),
         one passive buzzer on pin 4.

  Try this:
    - change HALF_BEAT to make the song faster or slower
    - invent your own light pattern in showLights()
    - add a push button on pin 2 that starts the show
*/

const int BUZZER = 4;

const int LIGHTS = 5;
const int lightPins[LIGHTS] = {8, 9, 10, 11, 12};

// The five notes of the chorus, in hertz.
const int NOTE_C = 262;
const int NOTE_D = 294;
const int NOTE_E = 330;
const int NOTE_F = 349;
const int NOTE_G = 392;

// Half a beat, in milliseconds.
const int HALF_BEAT = 150;

// The song: 51 notes ...
const int NOTES = 51;
const int melody[NOTES] = {
  NOTE_E, NOTE_E, NOTE_E, NOTE_E, NOTE_E, NOTE_E,
  NOTE_E, NOTE_G, NOTE_C, NOTE_D, NOTE_E,
  NOTE_F, NOTE_F, NOTE_F, NOTE_F, NOTE_F, NOTE_E, NOTE_E, NOTE_E, NOTE_E,
  NOTE_E, NOTE_D, NOTE_D, NOTE_E, NOTE_D, NOTE_G,
  NOTE_E, NOTE_E, NOTE_E, NOTE_E, NOTE_E, NOTE_E,
  NOTE_E, NOTE_G, NOTE_C, NOTE_D, NOTE_E,
  NOTE_F, NOTE_F, NOTE_F, NOTE_F, NOTE_F, NOTE_E, NOTE_E, NOTE_E, NOTE_E,
  NOTE_G, NOTE_G, NOTE_F, NOTE_D, NOTE_C
};

// ... and how many half beats each note lasts.
const int halfBeats[NOTES] = {
  2, 2, 4, 2, 2, 4,
  2, 2, 3, 1, 8,
  2, 2, 3, 1, 2, 2, 2, 1, 1,
  2, 2, 2, 2, 4, 4,
  2, 2, 4, 2, 2, 4,
  2, 2, 3, 1, 8,
  2, 2, 3, 1, 2, 2, 2, 1, 1,
  2, 2, 2, 2, 8
};

void setup() {
  for (int i = 0; i < LIGHTS; i++) {
    pinMode(lightPins[i], OUTPUT);
  }
  pinMode(BUZZER, OUTPUT);
}

void loop() {
  for (int note = 0; note < NOTES; note++) {
    int duration = halfBeats[note] * HALF_BEAT;
    showLights(note);
    // Stop a little early, so two equal notes sound like two.
    tone(BUZZER, melody[note], duration - 20);
    delay(duration);
  }

  allLights(HIGH);
  delay(2000);
  allLights(LOW);
  delay(1000);
}

// Every second LED is on. With the next note they swap.
void showLights(int step) {
  for (int i = 0; i < LIGHTS; i++) {
    if ((i + step) % 2 == 0) {
      digitalWrite(lightPins[i], HIGH);
    } else {
      digitalWrite(lightPins[i], LOW);
    }
  }
}

void allLights(int level) {
  for (int i = 0; i < LIGHTS; i++) {
    digitalWrite(lightPins[i], level);
  }
}
