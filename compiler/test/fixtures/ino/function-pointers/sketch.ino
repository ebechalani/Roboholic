void (*callback)() = &tick;
int (*compare)(int, int) = (smaller);

void setup() {
  attachInterrupt(digitalPinToInterrupt(2), onPress, FALLING);
}

void loop() {
  callback();
}

void tick() {}

int smaller(int a, int b) { return a < b ? a : b; }

void onPress() {}
