#include <Arduino.h>
#line 1 "sketch.ino"
struct Node { int v; Node *next; };
Node nodes[4];

#line 4 "sketch.ino"
Node* first();
#line 5 "sketch.ino"
Node& second();
#line 6 "sketch.ino"
const Node*const third();
#line 8 "sketch.ino"
void setup();
#line 9 "sketch.ino"
void loop();
#line 4 "sketch.ino"
Node *first() { return &nodes[0]; }
Node &second() { return nodes[1]; }
const Node *const third() { return &nodes[2]; }

void setup() {}
void loop() {}

