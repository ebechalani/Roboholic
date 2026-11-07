#include <Arduino.h>
#line 1 "sketch.ino"
auto doubler = [](int x) { return x * 2; };
int table[] = { 1, 2, 3 };
String names[2] = {"a", "b"};

#line 5 "sketch.ino"
void setup();
#line 9 "sketch.ino"
void loop();
#line 11 "sketch.ino"
int third();
#line 5 "sketch.ino"
void setup() {
  auto local = [](int y) -> int { return y; };
}

void loop() {}

int third() { return table[2]; }

