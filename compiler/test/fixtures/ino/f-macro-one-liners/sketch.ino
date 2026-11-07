void hello() { Serial.println(F("hello")); }
void world() { Serial.print(PSTR("world")); }
static void quiet() { }

void setup() { hello(); world(); quiet(); }
void loop() {}
