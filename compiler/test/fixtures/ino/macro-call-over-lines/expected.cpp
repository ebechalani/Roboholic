#include <Arduino.h>
#line 1 "sketch.ino"
#define ID(x) x

int value = ID(
  42
);

#line 7 "sketch.ino"
void setup();
#line 9 "sketch.ino"
void later();
#line 11 "sketch.ino"
void loop();
#line 7 "sketch.ino"
void setup() {}

ID(void) later() {}

void loop() {}

