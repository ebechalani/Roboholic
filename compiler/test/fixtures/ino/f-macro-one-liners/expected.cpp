#include <Arduino.h>
#line 1 "sketch.ino"
#line 1 "sketch.ino"
void hello();
#line 2 "sketch.ino"
void world();
#line 3 "sketch.ino"
static void quiet();
#line 5 "sketch.ino"
void setup();
#line 6 "sketch.ino"
void loop();
#line 1 "sketch.ino"
void hello() { Serial.println(F("hello")); }
void world() { Serial.print(PSTR("world")); }
static void quiet() { }

void setup() { hello(); world(); quiet(); }
void loop() {}

