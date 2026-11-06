// Servo: sweep a servo on pin 9 back and forth.
#include <Servo.h>

Servo arm;
int angle = 0;
int step = 1;

void setup() {
  arm.attach(9);
}

void loop() {
  arm.write(angle);
  angle += step;
  if (angle <= 0 || angle >= 180) {
    step = -step;
  }
  delay(15);
}
