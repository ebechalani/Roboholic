#include <Arduino.h>
#line 1 "sketch.ino"
#line 1 "sketch.ino"
void setup();
#line 7 "sketch.ino"
void loop();
#line 11 "sketch.ino"
Reading measure();
#line 17 "sketch.ino"
void show(Reading r);
#line 1 "sketch.ino"
void setup() {}

struct Reading {
  int value;
};

void loop() {
  Reading r = measure();
}

Reading measure() {
  Reading r;
  r.value = analogRead(A0);
  return r;
}

void show(Reading r) {
  Serial.println(r.value);
}

