namespace util {
  int clamp(int v) { return v < 0 ? 0 : v; }
}

using namespace util;
void setup() {}

using util::clamp;
void loop() {
  clamp(-1);
}

int twice(int x) { return 2 * x; }
