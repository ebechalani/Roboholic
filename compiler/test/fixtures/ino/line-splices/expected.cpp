#include <Arduino.h>
#line 1 "sketch.ino"
#define LONG_MACRO(a, b) \
  ((a) + \
   (b))

#line 5 "sketch.ino"
void setup();
#line 12 "sketch.ino"
void loop();
#line 5 "sketch.ino"
void setup() {}

int add(int a, \
        int b) {
  return LONG_MACRO(a, b);
}

void loop() {}

