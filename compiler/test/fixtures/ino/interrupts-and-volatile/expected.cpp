#include <Arduino.h>
#line 1 "sketch.ino"
volatile bool pressed = false;

#line 3 "sketch.ino"
void onPress();
#line 7 "sketch.ino"
void setup();
#line 12 "sketch.ino"
void loop();
#line 19 "sketch.ino"
void report();
#line 3 "sketch.ino"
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

