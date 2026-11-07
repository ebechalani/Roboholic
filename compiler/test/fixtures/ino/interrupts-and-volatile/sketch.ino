volatile bool pressed = false;

void onPress() {
  pressed = true;
}

void setup() {
  pinMode(2, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(2), onPress, FALLING);
}

void loop() {
  if (pressed) {
    pressed = false;
    report();
  }
}

void report() { Serial.println("pressed"); }
