/*
  First steps - Distance to the Serial Monitor
  --------------------------------------------
  WHAT IT DOES
    Twice a second the Serial Monitor (9600 baud) prints how far away the
    thing in front of the ultrasonic sensor is, for example "Distance: 50 cm".
    Move the distance slider to try other distances.

  HOW IT WORKS
    The sensor works like a bat. A short pulse on TRIG makes it send a click
    you cannot hear. The ECHO pin then stays HIGH until the click comes back.
    pulseIn() measures how long that takes, in microseconds. Sound needs about
    58 microseconds to go one centimetre and come back, so we divide by 58.

  TRY THIS
    - Print the distance in metres (divide by 100).
    - Add an LED on pin 8 and light it when something is closer than 20 cm.
*/

const int TRIG_PIN = 3;   // we send the click from here
const int ECHO_PIN = 2;   // the sensor answers here

void setup() {
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  Serial.begin(9600);
}

void loop() {
  // 1. A clean 10 microsecond pulse on TRIG sends one click
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  // 2. How long ECHO stays HIGH, in microseconds (give up after 30 ms)
  long travelTime = pulseIn(ECHO_PIN, HIGH, 30000);

  // 3. Turn the time into a distance
  int distance = travelTime / 58;   // centimetres

  if (travelTime == 0) {
    Serial.println("No echo. Is the sensor wired to pins 3 and 2?");
  } else {
    Serial.print("Distance: ");
    Serial.print(distance);
    Serial.println(" cm");
  }

  delay(500);
}
