#include <Arduino.h>
#line 1 "sketch.ino"
#line 1 "sketch.ino"
 extern "C" void cHandler();
#line 6 "sketch.ino"
 extern "C" void insideBlock();
#line 7 "sketch.ino"
 extern "C" int alsoInside(int x);
#line 10 "sketch.ino"
void setup();
#line 12 "sketch.ino"
void loop();
#line 1 "sketch.ino"
extern "C" void cHandler() {
  // C linkage
}

extern "C" {
  void insideBlock() {}
  int alsoInside(int x) { return x; }
}

void setup() {}

void loop() {
  cHandler();
}

