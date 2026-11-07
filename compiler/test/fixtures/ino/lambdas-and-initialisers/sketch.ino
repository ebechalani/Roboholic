auto doubler = [](int x) { return x * 2; };
int table[] = { 1, 2, 3 };
String names[2] = {"a", "b"};

void setup() {
  auto local = [](int y) -> int { return y; };
}

void loop() {}

int third() { return table[2]; }
