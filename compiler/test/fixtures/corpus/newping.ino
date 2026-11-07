// NewPing: distance from an ultrasonic sensor, in centimetres.
#include <NewPing.h>

NewPing sonar(7, 8, 200);

void setup() {
  Serial.begin(9600);
}

void loop() {
  Serial.print(sonar.ping_cm());
  Serial.println(" cm");
  delay(100);
}
