#include <Arduino.h>
#line 1 "sketch.ino"
const char text[] PROGMEM = "stored in flash";
const unsigned char table[] PROGMEM = {1, 2, 3};

#line 6 "sketch.ino"
uint8_t readTable(uint8_t i);
#line 8 "sketch.ino"
void setup();
#line 9 "sketch.ino"
void loop();
#line 4 "sketch.ino"
void flash(const char *p PROGMEM) {}

uint8_t readTable(uint8_t i) { return pgm_read_byte(&table[i]); }

void setup() {}
void loop() {}

