#include <Arduino.h>
#line 1 "sketch.ino"
class Counter {
 public:
  Counter() : count(0) {}
  void add() { count++; }
  int value() const { return count; }
  static Counter make();

 private:
  int count;
};

Counter Counter::make() { return Counter(); }

Counter c;

#line 16 "sketch.ino"
void setup();
#line 20 "sketch.ino"
void loop();
#line 24 "sketch.ino"
void report();
#line 16 "sketch.ino"
void setup() {
  c.add();
}

void loop() {
  report();
}

void report() {
  Serial.println(c.value());
}

