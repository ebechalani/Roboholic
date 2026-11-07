/*
  First steps - Traffic light
  ---------------------------
  WHAT IT DOES
    Three LEDs play a traffic light: red for 3 seconds, red and yellow
    together for 1 second, green for 3 seconds, yellow for 1 second, and
    round again. The Serial Monitor (9600 baud) names each step.

  HOW IT WORKS
    Each LED has its own pin. Instead of writing three digitalWrite() lines
    at every step, we write our own function, showLights(), with one
    parameter per LED. loop() then reads like the real sequence.

  TRY THIS
    - Make the green light last longer than the red one.
    - Make the green LED blink three times before the yellow comes on.
    - Add a button that stops the lights on red for pedestrians.
*/

const int RED_PIN = 4;
const int YELLOW_PIN = 3;
const int GREEN_PIN = 2;

void setup() {
  pinMode(RED_PIN, OUTPUT);
  pinMode(YELLOW_PIN, OUTPUT);
  pinMode(GREEN_PIN, OUTPUT);
  Serial.begin(9600);
}

// Switches the three LEDs at once. Each parameter is HIGH or LOW.
void showLights(int red, int yellow, int green) {
  digitalWrite(RED_PIN, red);
  digitalWrite(YELLOW_PIN, yellow);
  digitalWrite(GREEN_PIN, green);
}

void loop() {
  showLights(HIGH, LOW, LOW);
  Serial.println("Red: stop");
  delay(3000);

  showLights(HIGH, HIGH, LOW);
  Serial.println("Red and yellow: get ready");
  delay(1000);

  showLights(LOW, LOW, HIGH);
  Serial.println("Green: go");
  delay(3000);

  showLights(LOW, HIGH, LOW);
  Serial.println("Yellow: slow down");
  delay(1000);
}
