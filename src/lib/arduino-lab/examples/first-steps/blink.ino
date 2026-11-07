/*
  First steps - Blink an LED
  --------------------------
  WHAT IT DOES
    The LED on pin 8 turns on for half a second, then off for half a second,
    again and again. The small L light on the board blinks with it.

  HOW IT WORKS
    setup() runs once when the board starts. loop() runs over and over.
    pinMode() tells the board that a pin is an output.
    digitalWrite() switches it: HIGH is on (5 volts), LOW is off (0 volts).
    delay() waits, in milliseconds (1000 ms = 1 second).

  TRY THIS
    - Change WAIT to 100: the LED blinks five times faster.
    - Make the LED stay on longer than it stays off.
    - Add a second LED on pin 7 and blink the two in turns.
*/

const int LED_PIN = 8;   // the S pin of the LED is wired to pin 8
const int WAIT = 500;    // how long the LED stays on, and off, in milliseconds

void setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(LED_BUILTIN, OUTPUT);   // the L light on the board, pin 13
}

void loop() {
  digitalWrite(LED_PIN, HIGH);      // on
  digitalWrite(LED_BUILTIN, HIGH);
  delay(WAIT);

  digitalWrite(LED_PIN, LOW);       // off
  digitalWrite(LED_BUILTIN, LOW);
  delay(WAIT);
}
