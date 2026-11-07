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

void setup() {
  c.add();
}

void loop() {
  report();
}

void report() {
  Serial.println(c.value());
}
