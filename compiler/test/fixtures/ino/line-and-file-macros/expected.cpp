#include <Arduino.h>
#line 1 "sketch.ino"
const int here = __LINE__;
const char *file = __FILE__;

#line 4 "sketch.ino"
void setup();
#line 8 "sketch.ino"
void loop();
#line 10 "sketch.ino"
int line();
#line 4 "sketch.ino"
void setup() {
  Serial.println(__LINE__);
}

void loop() {}

int line() { return __LINE__; }

