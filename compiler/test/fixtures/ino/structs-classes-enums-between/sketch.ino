enum Colour { RED, GREEN, BLUE };

void setup() {}

class Led {
 public:
  Led(int pin) : pin_(pin) {}
  void on() { digitalWrite(pin_, HIGH); }
  void off();
 private:
  int pin_;
};

void Led::off() { digitalWrite(pin_, LOW); }

typedef struct {
  int a;
  int b;
} Pair;

enum class Mode : uint8_t { Idle, Running };

Mode nextMode(Mode m) {
  return m == Mode::Idle ? Mode::Running : Mode::Idle;
}

union Value {
  int i;
  float f;
};

void loop() {}

Colour favourite() { return GREEN; }
