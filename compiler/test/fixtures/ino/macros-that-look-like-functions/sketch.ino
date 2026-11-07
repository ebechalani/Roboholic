#define REPEAT(n) for (int i = 0; i < (n); i++)
#define DECLARE_PIN(name, number) const int name = number;
#define MAKE_GETTER(name) int get_##name() { return name; }

DECLARE_PIN(ledPin, 13)
int level = 5;
MAKE_GETTER(level)

void setup() {
  REPEAT(3) {
    blink();
  }
}

void loop() {}

void blink() {
  digitalWrite(ledPin, HIGH);
}
