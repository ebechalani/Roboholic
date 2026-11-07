#include <Arduino.h>
#line 1 "sketch.ino"
struct Point {
  int x;
  int y;
};

#line 6 "sketch.ino"
Point origin();
#line 11 "sketch.ino"
Point add(Point a, Point b);
#line 16 "sketch.ino"
void setup();
#line 20 "sketch.ino"
void loop();
#line 6 "sketch.ino"
Point origin() {
  Point p = {0, 0};
  return p;
}

Point add(Point a, Point b) {
  Point p = {a.x + b.x, a.y + b.y};
  return p;
}

void setup() {
  Point p = add(origin(), origin());
}

void loop() {}

