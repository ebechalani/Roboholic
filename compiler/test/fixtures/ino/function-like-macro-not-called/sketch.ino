#define max3(a, b, c) max(max(a, b), c)

int max = 10;
int min = 0;

void setup() {
  int m = max3(1, 2, 3);
}

void loop() {}

int limit() { return max; }
