void handler() __attribute__((noinline));
void handler() {}

__attribute__((always_inline)) inline void fast() {}

void setup() {}
void loop() { fast(); handler(); }
