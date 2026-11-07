// Temperature in °C, humidity in % – shown on the LCD.
const char unit[] PROGMEM = "°C"; int shown = 0; void show() { shown++; }

void setup() {
  Serial.println(F("Température"));
}

void loop() { show(); }
