#include <Arduino.h>
#line 1 "sketch.ino"
#define max3(a, b, c) max(max(a, b), c)

int max = 10;
int min = 0;

#line 6 "sketch.ino"
void setup();
#line 10 "sketch.ino"
void loop();
#line 12 "sketch.ino"
int limit();
#line 6 "sketch.ino"
void setup() {
  int m = max3(1, 2, 3);
}

void loop() {}

int limit() { return max; }

