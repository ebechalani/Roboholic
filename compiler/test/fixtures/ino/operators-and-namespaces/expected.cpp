#include <Arduino.h>
#line 1 "sketch.ino"
struct Vec {
  int x, y;
};

#line 5 "sketch.ino"
Vec operator +(const Vec &a, const Vec &b);
#line 16 "sketch.ino"
void setup();
#line 17 "sketch.ino"
void loop();
#line 5 "sketch.ino"
Vec operator+(const Vec &a, const Vec &b) {
  Vec v = {a.x + b.x, a.y + b.y};
  return v;
}

bool operator==(const Vec &a, const Vec &b) { return a.x == b.x && a.y == b.y; }

namespace maths {
  int square(int x) { return x * x; }
}

void setup() {}
void loop() {}

