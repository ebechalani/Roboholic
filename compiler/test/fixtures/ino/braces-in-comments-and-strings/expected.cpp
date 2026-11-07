#include <Arduino.h>
#line 1 "sketch.ino"
// A comment with { braces } and ( parentheses ) in it.
/* A block comment: void hidden() { } */
const char *msg = "a string with } and ) in it {";
const char *path = "C:\\temp\\{x}";

#line 6 "sketch.ino"
void setup();
#line 12 "sketch.ino"
void loop();
#line 16 "sketch.ino"
int helper(int x);
#line 6 "sketch.ino"
void setup() {
  Serial.begin(9600);
  Serial.println("}");  // a closing brace in a string
  /* } */
}

void loop() {
  Serial.println(msg);
}

int helper(int x) {
  return x + 1;  // }
}

