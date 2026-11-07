#include <Arduino.h>
#line 1 "sketch.ino"
#line 1 "sketch.ino"
void setup();
#line 5 "sketch.ino"
void loop();
#line 9 "sketch.ino"
void blink();
#line 1 "sketch.ino"
void setup() {
  pinMode(13, OUTPUT);
}

void loop() {
  blink();
}

void blink() {
  digitalWrite(13, !digitalRead(13));
}

