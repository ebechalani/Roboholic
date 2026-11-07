#include <Arduino.h>
#line 1 "sketch.ino"
char open = '{';
char close = '}';
char quote = '\'';
char dquote = '"';
char paren = '(';

#line 7 "sketch.ino"
void setup();
#line 11 "sketch.ino"
void loop();
#line 13 "sketch.ino"
char pick(char c);
#line 7 "sketch.ino"
void setup() {
  if (open == '{') Serial.println(')');
}

void loop() {}

char pick(char c) {
  return c == '"' ? '\\' : c;
}

