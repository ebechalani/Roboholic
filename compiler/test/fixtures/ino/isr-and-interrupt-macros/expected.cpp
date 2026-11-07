#include <Arduino.h>
#line 1 "sketch.ino"
volatile int ticks = 0;

#line 7 "sketch.ino"
void setup();
#line 20 "sketch.ino"
void loop();
#line 24 "sketch.ino"
void show(int t);
#line 3 "sketch.ino"
ISR(TIMER1_COMPA_vect) {
  ticks++;
}

void setup() {
  noInterrupts();
  TCCR1A = 0;
  TCCR1B = (1 << WGM12) | (1 << CS12);
  OCR1A = 62500;
  TIMSK1 |= (1 << OCIE1A);
  interrupts();
}

ISR(INT0_vect, ISR_NOBLOCK) {
  ticks = 0;
}

void loop() {
  show(ticks);
}

void show(int t) {
  Serial.println(t);
}

