// LiquidCrystal I2C: a greeting and a running counter on a 16x2 display.
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);
unsigned long seconds = 0;

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("Hello, RoboHolic");
}

void loop() {
  lcd.setCursor(0, 1);
  lcd.print(seconds);
  seconds++;
  delay(1000);
}
