#pragma once
#pragma GCC diagnostic ignored "-Wunused-variable"
void setup() {}
#pragma GCC optimize ("O2")
void loop() { helper(); }
#pragma pack(push, 1)
struct Packed { char a; int b; };
#pragma pack(pop)
void helper() {}
