// Several libraries in one sketch: a DHT read shown on an I2C display, a
// servo as the dial, a NeoPixel as the warning light.
#include <DHT.h>
#include <LiquidCrystal_I2C.h>
#include <Servo.h>
#include <Adafruit_NeoPixel.h>

DHT dht(2, DHT22);
LiquidCrystal_I2C lcd(0x27, 16, 2);
Servo dial;
Adafruit_NeoPixel light(1, 6, NEO_GRB + NEO_KHZ800);

void setup() {
  dht.begin();
  lcd.init();
  lcd.backlight();
  dial.attach(9);
  light.begin();
}

void loop() {
  float temperature = dht.readTemperature();
  float humidity = dht.readHumidity();
  lcd.setCursor(0, 0);
  lcd.print(temperature);
  lcd.print(" C ");
  lcd.setCursor(0, 1);
  lcd.print(humidity);
  lcd.print(" % ");
  dial.write(constrain(map((long)temperature, 0, 50, 0, 180), 0, 180));
  if (temperature > 30) {
    light.setPixelColor(0, light.Color(255, 0, 0));
  } else {
    light.setPixelColor(0, light.Color(0, 80, 0));
  }
  light.show();
  delay(2000);
}
