#define LEDS 4
#define PIN_TYPE uint8_t
#define BRIGHT 255

PIN_TYPE pins[LEDS] = {3, 5, 6, 9};

void setAll(PIN_TYPE values[LEDS], int level) {
  for (int i = 0; i < LEDS; i++) analogWrite(values[i], level);
}

PIN_TYPE firstPin() { return pins[0]; }

void setup() {
  setAll(pins, BRIGHT);
}

void loop() {}
