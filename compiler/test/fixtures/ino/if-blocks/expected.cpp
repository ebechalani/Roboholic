#include <Arduino.h>
#line 1 "sketch.ino"
#define USE_LCD 0

#if USE_LCD
void lcdShow(int v) {
  // not compiled
}
#else
#line 8 "sketch.ino"
void serialShow(int v);
#line 18 "sketch.ino"
void unoOnly();
#line 22 "sketch.ino"
void avrOnly();
#line 27 "sketch.ino"
void setup();
#line 31 "sketch.ino"
void loop();
#line 8 "sketch.ino"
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

