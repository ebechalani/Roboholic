#include <Arduino.h>
#line 1 "sketch.ino"
#pragma once
#pragma GCC diagnostic ignored "-Wunused-variable"
#line 3 "sketch.ino"
void setup();
#line 5 "sketch.ino"
void loop();
#line 9 "sketch.ino"
void helper();
#line 3 "sketch.ino"
void setup() {}
#pragma GCC optimize ("O2")
void loop() { helper(); }
#pragma pack(push, 1)
struct Packed { char a; int b; };
#pragma pack(pop)
void helper() {}

