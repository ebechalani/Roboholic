#include <Arduino.h>
#line 1 "sketch.ino"
#line 1 "sketch.ino"
void say(int x);
#line 2 "sketch.ino"
void say(const char *s);
#line 3 "sketch.ino"
void say(float f, int digits);
#line 5 "sketch.ino"
void setup(void);
#line 6 "sketch.ino"
void loop(void);
#line 1 "sketch.ino"
void say(int x) { Serial.println(x); }
void say(const char *s) { Serial.println(s); }
void say(float f, int digits) { Serial.println(f, digits); }

void setup(void) {}
void loop(void) {
  say(1);
}

