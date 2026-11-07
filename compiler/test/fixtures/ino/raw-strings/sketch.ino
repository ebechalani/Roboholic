const char *page = R"html(<div class="x">
  { not code } ( nor this )
</div>)html";

void setup() {
  Serial.begin(9600);
  Serial.println(page);
}

void loop() {}

void show() {
  Serial.println(R"(})");
}
