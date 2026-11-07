/*
  First steps - Temperature on the LCD
  ------------------------------------
  WHAT IT DOES
    Every 2 seconds the screen shows the temperature on the first row and the
    humidity on the second row, for example "Temp: 24.0 C" and "Humidity: 55 %".
    Move the sensor's sliders to see the numbers change.

  HOW IT WORKS
    The DHT11 sensor sends its readings on one wire; the DHT library reads
    them for us. The screen talks over I2C, two wires called SDA and SCL,
    and the LiquidCrystal_I2C library writes on it: setCursor(column, row)
    chooses where the next text goes, print() writes it.
    A float is a number with a decimal point. print(temperature, 1) shows
    one digit after the point.

  TRY THIS
    - Show the temperature in Fahrenheit: sensor.readTemperature(true).
    - Write "Too hot!" on the second row when it is above 30 degrees.
*/

#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <DHT.h>

const int DHT_PIN = 2;                // the DATA pin of the sensor

DHT sensor(DHT_PIN, DHT11);           // the sensor: its pin and its model
LiquidCrystal_I2C lcd(0x27, 16, 2);   // the screen: address, 16 columns, 2 rows

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.print("Reading...");
  sensor.begin();
  Serial.begin(9600);
}

void loop() {
  delay(2000);   // the sensor has a new reading every 2 seconds

  float temperature = sensor.readTemperature();   // degrees Celsius
  float humidity = sensor.readHumidity();         // percent

  // isnan() is true when the sensor did not answer
  if (isnan(temperature) || isnan(humidity)) {
    lcd.clear();
    lcd.print("No reading");
    return;   // leave loop() now; it runs again right away
  }

  lcd.clear();
  lcd.setCursor(0, 0);          // first row
  lcd.print("Temp: ");
  lcd.print(temperature, 1);    // one digit after the point
  lcd.print(" C");

  lcd.setCursor(0, 1);          // second row
  lcd.print("Humidity: ");
  lcd.print(humidity, 0);       // no decimals
  lcd.print(" %");

  Serial.print(temperature, 1);
  Serial.print(" C  ");
  Serial.print(humidity, 0);
  Serial.println(" %");
}
