#include <Arduino.h>
#line 1 "sketch.ino"
typedef unsigned char u8;
typedef void (*Handler)(int);
typedef struct {
  u8 pin;
  Handler onChange;
} Button;

Button buttons[2];

#line 10 "sketch.ino"
u8 pinOf(Button &b);
#line 12 "sketch.ino"
void setup();
#line 13 "sketch.ino"
void loop();
#line 15 "sketch.ino"
void dispatch(Handler h, int v);
#line 10 "sketch.ino"
u8 pinOf(Button &b) { return b.pin; }

void setup() {}
void loop() {}

void dispatch(Handler h, int v) { h(v); }

