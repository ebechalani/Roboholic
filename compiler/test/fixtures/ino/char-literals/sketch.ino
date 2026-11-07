char open = '{';
char close = '}';
char quote = '\'';
char dquote = '"';
char paren = '(';

void setup() {
  if (open == '{') Serial.println(')');
}

void loop() {}

char pick(char c) {
  return c == '"' ? '\\' : c;
}
