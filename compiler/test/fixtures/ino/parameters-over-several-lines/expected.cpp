#include <Arduino.h>
#line 1 "sketch.ino"
#line 1 "sketch.ino"
void setup();
#line 3 "sketch.ino"
void loop();
#line 14 "sketch.ino"
long sum( long a, long b );
#line 1 "sketch.ino"
void setup() {}

void loop() {
  draw(1, 2, 3);
}

void draw(int x,
          int y,   // the row
          int colour /* 0 = off */)
{
  Serial.println(x + y + colour);
}

long sum(
  long a,
  long b
) {
  return a + b;
}

