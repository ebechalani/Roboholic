#include <Arduino.h>
#line 1 "sketch.ino"
int counter = 0;
#line 2 "sketch.ino"
int nextValue();
#line 7 "sketch.ino"
unsigned long elapsed(unsigned long since);
#line 14 "sketch.ino"
void setup();
#line 15 "sketch.ino"
void loop();
#line 2 "sketch.ino"

int
nextValue() {
  return ++counter;
}

unsigned long
  elapsed(unsigned long since)
{
  return millis() - since;
}

void setup() {}
void loop() {}

