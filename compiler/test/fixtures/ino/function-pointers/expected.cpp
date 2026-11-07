#include <Arduino.h>
#line 1 "sketch.ino"
#line 4 "sketch.ino"
void setup();
#line 8 "sketch.ino"
void loop();
#line 12 "sketch.ino"
void tick();
#line 14 "sketch.ino"
int smaller(int a, int b);
#line 16 "sketch.ino"
void onPress();
#line 1 "sketch.ino"
void (*callback)() = &tick;
int (*compare)(int, int) = (smaller);

void setup() {
  attachInterrupt(digitalPinToInterrupt(2), onPress, FALLING);
}

void loop() {
  callback();
}

void tick() {}

int smaller(int a, int b) { return a < b ? a : b; }

void onPress() {}

