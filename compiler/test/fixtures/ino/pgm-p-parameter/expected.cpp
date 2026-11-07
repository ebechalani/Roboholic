#include <Arduino.h>
#line 1 "sketch.ino"
const char greeting[] PROGMEM = "hello";

void printFlash(PGM_P text) {
  char c;
  while ((c = pgm_read_byte(text++))) Serial.write(c);
}

#line 8 "sketch.ino"
void setup();
#line 12 "sketch.ino"
void loop();
#line 14 "sketch.ino"
void printRam(const char *text);
#line 8 "sketch.ino"
void setup() {
  printFlash(greeting);
}

void loop() {}

void printRam(const char *text) {
  Serial.print(text);
}

