const char greeting[] PROGMEM = "hello";

void printFlash(PGM_P text) {
  char c;
  while ((c = pgm_read_byte(text++))) Serial.write(c);
}

void setup() {
  printFlash(greeting);
}

void loop() {}

void printRam(const char *text) {
  Serial.print(text);
}
