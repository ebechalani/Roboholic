#include <Arduino.h>

int value = HIGH;

void setup() {}
void loop() { report(); }
void report() { Serial.println(value); }
