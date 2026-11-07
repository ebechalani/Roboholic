void say(int x) { Serial.println(x); }
void say(const char *s) { Serial.println(s); }
void say(float f, int digits) { Serial.println(f, digits); }

void setup(void) {}
void loop(void) {
  say(1);
}
