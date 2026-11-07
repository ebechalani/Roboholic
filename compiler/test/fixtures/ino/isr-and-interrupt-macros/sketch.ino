volatile int ticks = 0;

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
