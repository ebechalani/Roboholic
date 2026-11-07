#define USE_LCD 0

#if USE_LCD
void lcdShow(int v) {
  // not compiled
}
#else
void serialShow(int v) {
  Serial.println(v);
}
#endif

#if 0
void neverCompiled() {}
#endif

#ifdef ARDUINO_AVR_UNO
void unoOnly() {}
#endif

#if defined(__AVR__) && ARDUINO >= 100
void avrOnly() {}
#elif defined(ESP32)
void espOnly() {}
#endif

void setup() {
  serialShow(1);
}

void loop() {}
