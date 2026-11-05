/**
 * Turn a sketch into the C++ file the compiler sees, as the Arduino IDE does.
 *
 * First version: adds the Arduino include and a #line directive so compiler
 * messages carry the sketch's own line numbers. It does not yet generate
 * function prototypes, so a function must be defined before it is used.
 *
 * Never throws.
 *
 * @param {string} sketch    the .ino source
 * @param {string} fileName  name used in #line directives and in compiler messages
 * @returns {string} C++ source
 */
export function inoToCpp(sketch, fileName = 'sketch.ino') {
  const quoted = JSON.stringify(String(fileName));
  return `#include <Arduino.h>\n#line 1 ${quoted}\n${String(sketch)}`;
}
