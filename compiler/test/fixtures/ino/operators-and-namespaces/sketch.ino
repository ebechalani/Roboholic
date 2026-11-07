struct Vec {
  int x, y;
};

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
