#define LONG_MACRO(a, b) \
  ((a) + \
   (b))

void setup() {}

int add(int a, \
        int b) {
  return LONG_MACRO(a, b);
}

void loop() {}
