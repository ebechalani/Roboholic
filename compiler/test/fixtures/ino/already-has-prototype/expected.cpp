#include <Arduino.h>
#line 1 "sketch.ino"
void blink(int times);
int  measure( int pin );

#line 4 "sketch.ino"
void setup();
#line 8 "sketch.ino"
void loop();
#line 16 "sketch.ino"
int measure(int pin);
#line 20 "sketch.ino"
void other();
#line 4 "sketch.ino"
void setup() {
  blink(2);
}

void loop() {
  measure(A0);
}

void blink(int times) {
  for (int i = 0; i < times; i++) {}
}

int measure(int pin) {
  return analogRead(pin);
}

void other() {}

