#include <Arduino.h>
#line 1 "sketch.ino"
void handler() __attribute__((noinline));
#line 4 "sketch.ino"
void fast();
#line 6 "sketch.ino"
void setup();
#line 7 "sketch.ino"
void loop();
#line 2 "sketch.ino"
void handler() {}

__attribute__((always_inline)) inline void fast() {}

void setup() {}
void loop() { fast(); handler(); }

