#include <Arduino.h>
#line 1 "sketch.ino"
// Temperature in °C, humidity in % – shown on the LCD.
#line 2 "sketch.ino"
void show();
#line 4 "sketch.ino"
void setup();
#line 8 "sketch.ino"
void loop();
#line 2 "sketch.ino"
const char unit[] PROGMEM = "°C"; int shown = 0; void show() { shown++; }

void setup() {
  Serial.println(F("Température"));
}

void loop() { show(); }

