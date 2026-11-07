typedef unsigned char u8;
typedef void (*Handler)(int);
typedef struct {
  u8 pin;
  Handler onChange;
} Button;

Button buttons[2];

u8 pinOf(Button &b) { return b.pin; }

void setup() {}
void loop() {}

void dispatch(Handler h, int v) { h(v); }
