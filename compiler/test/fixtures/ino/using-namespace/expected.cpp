#include <Arduino.h>
#line 1 "sketch.ino"
namespace util {
  int clamp(int v) { return v < 0 ? 0 : v; }
}

using namespace util;
#line 13 "sketch.ino"
int twice(int x);
#line 6 "sketch.ino"
void setup() {}

using util::clamp;
void loop() {
  clamp(-1);
}

int twice(int x) { return 2 * x; }

