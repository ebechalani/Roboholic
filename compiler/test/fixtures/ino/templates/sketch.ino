template <typename T>
T biggest(T a, T b) {
  return a > b ? a : b;
}

template<class T> void swapValues(T &a, T &b) { T t = a; a = b; b = t; }

template <typename T, int N>
int countOf(T (&array)[N]) {
  return N;
}

void setup() {
  int a = 1, b = 2;
  swapValues(a, b);
  Serial.println(biggest(a, b));
}

void loop() {}
