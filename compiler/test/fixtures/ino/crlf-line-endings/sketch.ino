void setup() {
  pinMode(13, OUTPUT);
}

void loop() {
  blink();
}

void blink() {
  digitalWrite(13, !digitalRead(13));
}
