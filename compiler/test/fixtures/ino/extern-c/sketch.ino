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
