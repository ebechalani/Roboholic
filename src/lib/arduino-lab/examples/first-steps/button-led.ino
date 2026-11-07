/*
  First steps - Button and LED
  ----------------------------
  WHAT IT DOES
    Hold the button down and the LED lights. Let go and it goes off.
    The Serial Monitor (9600 baud) says "Pressed" and "Released".

  HOW IT WORKS
    digitalRead() looks at a pin and gives HIGH or LOW. This button has a
    pull-down resistor, so its pin reads LOW until you press it, then HIGH.
    digitalWrite() takes HIGH or LOW too, so we can pass the reading straight
    to the LED.

  TRY THIS
    - Swap HIGH and LOW: light the LED when the button is NOT pressed.
    - Count the presses and print the number.
*/

const int BUTTON_PIN = 2;   // the S pin of the button
const int LED_PIN = 8;      // the S pin of the LED

int wasPressed = LOW;       // what the button read the last time round

void setup() {
  pinMode(BUTTON_PIN, INPUT);
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int pressed = digitalRead(BUTTON_PIN);   // HIGH while the button is held down
  digitalWrite(LED_PIN, pressed);          // the LED follows the button

  if (pressed != wasPressed) {             // only print when something changes
    if (pressed == HIGH) {
      Serial.println("Pressed");
    } else {
      Serial.println("Released");
    }
    wasPressed = pressed;
  }
}
