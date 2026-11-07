#line 1 "sketch.ino"
#include <Arduino.h>

int value = HIGH;

#line 5 "sketch.ino"
void setup();
#line 6 "sketch.ino"
void loop();
#line 7 "sketch.ino"
void report();
#line 5 "sketch.ino"
void setup() {}
void loop() { report(); }
void report() { Serial.println(value); }

