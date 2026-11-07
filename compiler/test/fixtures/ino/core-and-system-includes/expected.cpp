#include <Arduino.h>
#line 1 "sketch.ino"
#include <avr/wdt.h>
#line 2 "sketch.ino"
void resetSoon();
#line 5 "sketch.ino"
byte readByte(int address);
#line 9 "sketch.ino"
void setup();
#line 10 "sketch.ino"
void loop();
#line 2 "sketch.ino"
void resetSoon() { wdt_enable(WDTO_15MS); }
#include <EEPROM.h>
#include <Wire.h>
byte readByte(int address) {
  return EEPROM.read(address);
}
#include <avr/sleep.h>
void setup() {}
void loop() { resetSoon(); }

