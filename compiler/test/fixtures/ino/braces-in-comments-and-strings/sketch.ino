// A comment with { braces } and ( parentheses ) in it.
/* A block comment: void hidden() { } */
const char *msg = "a string with } and ) in it {";
const char *path = "C:\\temp\\{x}";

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
