// The core's own libraries together: Wire, EEPROM, SPI and SoftwareSerial.
#include <EEPROM.h>
#include <SPI.h>
#include <SoftwareSerial.h>
#include <Wire.h>

SoftwareSerial link(10, 11);

void setup() {
  Serial.begin(9600);
  link.begin(4800);
  Wire.begin();
  SPI.begin();
  byte boots = EEPROM.read(0) + 1;
  EEPROM.update(0, boots);
  Serial.println(boots);
}

void loop() {
  Wire.beginTransmission(0x3C);
  Wire.write(0x00);
  byte answer = Wire.endTransmission();
  byte echoed = SPI.transfer(answer);
  if (link.available()) {
    Serial.write(link.read());
  }
  link.write(echoed);
  delay(500);
}
