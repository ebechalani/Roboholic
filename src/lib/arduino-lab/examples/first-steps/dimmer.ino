/*
  First steps - Dimmer with a potentiometer
  -----------------------------------------
  WHAT IT DOES
    Turn the knob and the LED gets brighter or dimmer. The Serial Monitor
    (9600 baud) prints the knob position and the brightness five times a second.

  HOW IT WORKS
    analogRead() measures the voltage on an analog pin and gives a number
    from 0 to 1023. analogWrite() makes a ~ pin "partly on" with a number
    from 0 (off) to 255 (fully on). map() changes a number from one range
    to another, so 0..1023 becomes 0..255.

  TRY THIS
    - Turn the knob slowly and watch the numbers.
    - Swap the two last numbers of map(): the LED gets dimmer as you turn up.
    - Move the LED to pin 8, which has no ~: it can only be fully on or off.
*/

const int POT_PIN = A0;   // the S pin of the potentiometer
const int LED_PIN = 9;    // a ~ pin: it can do analogWrite()

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int knob = analogRead(POT_PIN);                // 0 .. 1023
  int brightness = map(knob, 0, 1023, 0, 255);   // 0 .. 255
  analogWrite(LED_PIN, brightness);

  Serial.print("Knob: ");
  Serial.print(knob);
  Serial.print("  Brightness: ");
  Serial.println(brightness);

  delay(200);
}
