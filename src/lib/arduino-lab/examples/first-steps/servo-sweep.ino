/*
  First steps - Servo sweep
  -------------------------
  WHAT IT DOES
    The servo arm turns slowly from 0 to 180 degrees, then back to 0, and
    keeps going. The Serial Monitor (9600 baud) says which way it is turning.

  HOW IT WORKS
    A servo is a motor that goes to the angle you ask for. The Servo library
    does the work: attach(pin) once in setup(), then write(angle) whenever
    you want it to move. The for loop counts the angle up one degree at a
    time, with a short delay so the arm can keep up.

  TRY THIS
    - Change delay(15) to delay(5): the arm moves faster.
    - Sweep only between 45 and 135 degrees.
    - Make the arm jump straight to 0, wait a second, then jump to 180.
*/

#include <Servo.h>

const int SERVO_PIN = 9;   // the S pin of the servo

Servo arm;                 // the object that talks to the servo

void setup() {
  arm.attach(SERVO_PIN);
  Serial.begin(9600);
}

void loop() {
  Serial.println("Turning to 180");
  for (int angle = 0; angle <= 180; angle++) {
    arm.write(angle);      // go to this angle
    delay(15);             // give the arm time to get there
  }

  Serial.println("Turning back to 0");
  for (int angle = 180; angle >= 0; angle--) {
    arm.write(angle);
    delay(15);
  }
}
