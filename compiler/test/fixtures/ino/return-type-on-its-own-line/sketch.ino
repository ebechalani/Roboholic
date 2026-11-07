int counter = 0;

int
nextValue() {
  return ++counter;
}

unsigned long
  elapsed(unsigned long since)
{
  return millis() - since;
}

void setup() {}
void loop() {}
