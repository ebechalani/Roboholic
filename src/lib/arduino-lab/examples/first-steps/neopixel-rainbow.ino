/*
  First steps - NeoPixel rainbow
  ------------------------------
  WHAT IT DOES
    The eight lights of the ring show a rainbow that slowly turns around.

  HOW IT WORKS
    NeoPixels share one data wire; the Adafruit_NeoPixel library sends every
    pixel its own colour. A colour can be named by its hue, its place on the
    colour wheel: 0 is red, 21845 is green, 43690 is blue, 65535 is red again.
    ColorHSV() turns a hue into a colour, gamma32() makes it look natural to
    the eye, and show() sends the whole ring at once.

  TRY THIS
    - Change STEP to 1024: the rainbow turns faster.
    - Change setBrightness(60) to 255 for full power.
    - Give every pixel the same colour: ring.fill(ring.Color(0, 0, 255)).
*/

#include <Adafruit_NeoPixel.h>

const int PIXEL_PIN = 6;       // the DIN pin of the ring
const int PIXEL_COUNT = 8;     // how many lights the ring has
const long STEP = 256;         // how far the wheel turns at every loop

// The object that talks to the ring: number of pixels, pin, pixel type
Adafruit_NeoPixel ring(PIXEL_COUNT, PIXEL_PIN, NEO_GRB + NEO_KHZ800);

long firstHue = 0;             // hue of pixel 0: 0 .. 65535 is one full turn

void setup() {
  ring.begin();
  ring.setBrightness(60);      // 0..255: a soft light is easier on the eyes
  ring.show();                 // all off to start with
}

void loop() {
  // Spread the colour wheel around the ring, starting at firstHue
  for (int i = 0; i < PIXEL_COUNT; i++) {
    long hue = (firstHue + i * 65536L / PIXEL_COUNT) % 65536L;
    ring.setPixelColor(i, ring.gamma32(ring.ColorHSV(hue)));
  }
  ring.show();

  firstHue = (firstHue + STEP) % 65536L;   // turn the wheel a little
  delay(20);
}
