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
