#include <Arduino.h>
#line 1 "sketch.ino"
const char *page = R"html(<div class="x">
  { not code } ( nor this )
</div>)html";

#line 5 "sketch.ino"
void setup();
#line 10 "sketch.ino"
void loop();
#line 12 "sketch.ino"
void show();
#line 5 "sketch.ino"
void setup() {
  Serial.begin(9600);
  Serial.println(page);
}

void loop() {}

void show() {
  Serial.println(R"(})");
}

