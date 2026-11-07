#include <Arduino.h>
#line 1 "sketch.ino"
#line 1 "sketch.ino"
void setup();
#line 2 "sketch.ino"
void loop();
#line 4 "sketch.ino"
void fill(int *buffer, int &count, int values[], char name[10]);
#line 8 "sketch.ino"
const char *const label(const char * const *names, unsigned char index);
#line 12 "sketch.ino"
void matrix(int grid[3][3], int (*rows)[3]);
#line 14 "sketch.ino"
int & biggest(int &a, int &b);
#line 1 "sketch.ino"
void setup() {}
void loop() {}

void fill(int *buffer, int &count, int values[], char name[10]) {
  count = 0;
}

const char *const label(const char * const *names, unsigned char index) {
  return names[index];
}

void matrix(int grid[3][3], int (*rows)[3]) {}

int &biggest(int &a, int &b) {
  return a > b ? a : b;
}

