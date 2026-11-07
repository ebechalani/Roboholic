static int counter = 0;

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
