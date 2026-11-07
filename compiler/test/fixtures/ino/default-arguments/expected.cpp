#include <Arduino.h>
#line 1 "sketch.ino"
#line 7 "sketch.ino"
void setup();
#line 12 "sketch.ino"
void loop();
#line 18 "sketch.ino"
void plain(int x);
#line 1 "sketch.ino"
void blink(int times = 3, int ms = 200) {
  for (int i = 0; i < times; i++) {
    delay(ms);
  }
}

void setup() {
  blink();
  beep(440);
}

void loop() {}

void beep(int frequency, int duration = 100) {
  tone(8, frequency, duration);
}

void plain(int x) {}

