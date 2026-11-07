#include <Arduino.h>
#line 1 "sketch.ino"
#define LEDS 4
#define PIN_TYPE uint8_t
#define BRIGHT 255

PIN_TYPE pins[LEDS] = {3, 5, 6, 9};

#line 7 "sketch.ino"
void setAll(uint8_t values[4], int level);
#line 11 "sketch.ino"
uint8_t firstPin();
#line 13 "sketch.ino"
void setup();
#line 17 "sketch.ino"
void loop();
#line 7 "sketch.ino"
void setAll(PIN_TYPE values[LEDS], int level) {
  for (int i = 0; i < LEDS; i++) analogWrite(values[i], level);
}

PIN_TYPE firstPin() { return pins[0]; }

void setup() {
  setAll(pins, BRIGHT);
}

void loop() {}

