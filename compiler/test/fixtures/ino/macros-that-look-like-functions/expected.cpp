#include <Arduino.h>
#line 1 "sketch.ino"
#define REPEAT(n) for (int i = 0; i < (n); i++)
#define DECLARE_PIN(name, number) const int name = number;
#define MAKE_GETTER(name) int get_##name() { return name; }

DECLARE_PIN(ledPin, 13)
int level = 5;
#line 7 "sketch.ino"
int get_level();
#line 9 "sketch.ino"
void setup();
#line 15 "sketch.ino"
void loop();
#line 17 "sketch.ino"
void blink();
#line 7 "sketch.ino"
MAKE_GETTER(level)

void setup() {
  REPEAT(3) {
    blink();
  }
}

void loop() {}

void blink() {
  digitalWrite(ledPin, HIGH);
}

