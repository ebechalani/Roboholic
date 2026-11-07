void blink(int times);
int  measure( int pin );

void setup() {
  blink(2);
}

void loop() {
  measure(A0);
}

void blink(int times) {
  for (int i = 0; i < times; i++) {}
}

int measure(int pin) {
  return analogRead(pin);
}

void other() {}
