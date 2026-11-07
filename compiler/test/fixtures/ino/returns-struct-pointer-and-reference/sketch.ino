struct Node { int v; Node *next; };
Node nodes[4];

Node *first() { return &nodes[0]; }
Node &second() { return nodes[1]; }
const Node *const third() { return &nodes[2]; }

void setup() {}
void loop() {}
