#include <avr/wdt.h>
void resetSoon() { wdt_enable(WDTO_15MS); }
#include <EEPROM.h>
#include <Wire.h>
byte readByte(int address) {
  return EEPROM.read(address);
}
#include <avr/sleep.h>
void setup() {}
void loop() { resetSoon(); }
