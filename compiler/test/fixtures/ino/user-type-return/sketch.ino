struct Point {
  int x;
  int y;
};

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
