// Adafruit NeoPixel: a rainbow that turns around a ring of eight pixels.
#include <Adafruit_NeoPixel.h>

Adafruit_NeoPixel ring(8, 6, NEO_GRB + NEO_KHZ800);
unsigned int offset = 0;

void setup() {
  ring.begin();
  ring.setBrightness(60);
}

void loop() {
  for (int i = 0; i < ring.numPixels(); i++) {
    unsigned int hue = offset + i * (65536L / ring.numPixels());
    ring.setPixelColor(i, ring.gamma32(ring.ColorHSV(hue)));
  }
  ring.show();
  offset += 256;
  delay(20);
}
