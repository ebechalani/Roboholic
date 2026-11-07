const char text[] PROGMEM = "stored in flash";
const unsigned char table[] PROGMEM = {1, 2, 3};

void flash(const char *p PROGMEM) {}

uint8_t readTable(uint8_t i) { return pgm_read_byte(&table[i]); }

void setup() {}
void loop() {}
