#include <Arduino.h>
#line 1 "sketch.ino"
static int counter = 0;

#line 3 "sketch.ino"
static void tick();
#line 7 "sketch.ino"
int twice(int x);
#line 9 "sketch.ino"
static unsigned long long big(unsigned long x);
#line 13 "sketch.ino"
const char * name();
#line 15 "sketch.ino"
unsigned int reading();
#line 17 "sketch.ino"
long long total(long long a, signed char b);
#line 21 "sketch.ino"
void setup();
#line 22 "sketch.ino"
void loop();
#line 3 "sketch.ino"
static void tick() {
  counter++;
}

inline int twice(int x) { return 2 * x; }

static inline unsigned long long big(unsigned long x) {
  return x;
}

const char *name() { return "board"; }

unsigned int reading() { return analogRead(A0); }

long long total(long long a, signed char b) { return a + b; }

volatile byte flag;

void setup() {}
void loop() {}

