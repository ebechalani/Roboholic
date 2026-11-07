void setup() {}

struct Reading {
  int value;
};

void loop() {
  Reading r = measure();
}

Reading measure() {
  Reading r;
  r.value = analogRead(A0);
  return r;
}

void show(Reading r) {
  Serial.println(r.value);
}
