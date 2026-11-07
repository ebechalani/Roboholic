# Arduino Lab — architecture and module contracts

A Tinkercad-style Arduino simulator inside the RoboHolic platform. A student
places parts on a canvas, wires them to an Arduino UNO, writes a real Arduino
C++ sketch (or snaps blocks together), runs it against a virtual board, and
then uploads the very same sketch to a real UNO over USB.

It grew out of the ZERO1 Smart Board simulator (`github.com/ebechalani/zero1smartboard`).
That project's engine is reused unchanged; what is new here is that the parts
are no longer fixed to one board (the ZERO1 board is now just one preset
circuit), and that sketches can be compiled and flashed to hardware.

`src/lib/arduino-lab/circuit/types.ts`, `sim/types.ts`, `upload/types.ts`,
`project.ts` and `src/components/arduino-lab/parts/types.ts` are the binding
contracts. If you find you must change one, change it minimally, keep
everything compiling, and say so at the end of your work.

---

## 1. What v1 is, and is not

**In:** UNO + 18 part types wired with jumper wires straight to the UNO's
header pins; logic-level simulation; C++ editor; serial monitor; examples
(including the ZERO1 board as a preset); compile + upload to a real
UNO / Nano (ATmega328P); block programming.

**Not in v1:** a breadboard, loose resistors, part-to-part wires, an
electrical solver, boards other than the 328P family. A wire always joins ONE
part terminal to ONE header hole of the UNO. Nothing in the contracts should
make those impossible later, but do not build towards them now.

Hard constraint for the whole platform: **everything costs $0** (Vercel Hobby,
Firebase Spark). No paid service, no billing account, no file storage.

---

## 2. Data flow

```
                         ┌────────────── Run in the simulator ──────────────┐
 LabProject              │                                                  │
  ├─ circuit ──buildCircuit()──▶ Board + one PartRuntime per working part   │
  ├─ values ───────────────────▶ (slider positions fed to the runtimes)     │
  └─ code ─────transpile()─────▶ JS ──▶ Executor ──▶ drives the Board ──────┘
        │                                               ▲ UI reads PartRuntime.state() every frame
        │
        └──────────── Upload to a real board ─────────────────────────────────
              POST {compiler}/api/compile ──▶ Intel HEX (avr-gcc, Arduino's flags)
              Web Serial + STK500v1 ──▶ optiboot on the UNO ──▶ sketch runs
```

The simulator never needs the network. Upload needs the compile service
(`compiler/`, a separate Vercel project that holds no secrets) and a
Chromium browser (Web Serial).

---

## 3. Repository layout and ownership

```
docs/ARDUINO_LAB.md                         this file
compiler/                                   the compile service              [compiler]
src/lib/arduino-lab/
  engine/                                   ported ZERO1 engine: transpiler, runtime, libs, peripherals
    peripherals/led|rgb|buzzer|sevenseg.ts  + rgbled.ts                      [parts-lights]
    peripherals/button|potldr.ts            + digital-sensor|analog-sensor|joystick.ts  [parts-inputs]
    peripherals/servo|motor|dht|ultrasonic|lcd.ts                            [parts-modules]
    (everything else in engine/ is frozen — do not edit)
  circuit/
    types.ts uno.ts layout.ts catalog.ts build.ts        given — frozen
    parts/lights.ts  (+ parts/lights/*)                  [parts-lights]
    parts/inputs.ts  (+ parts/inputs/*)                  [parts-inputs]
    parts/modules.ts (+ parts/modules/*)                 [parts-modules]
    presets.ts                                           [examples]
  sim/
    types.ts                                             given — frozen
    session.ts audio.ts                                  [sim]
  upload/
    types.ts                                             given — frozen
    intel-hex.ts stk500.ts boards.ts web-serial.ts compile-client.ts monitor.ts index.ts   [upload]
  examples/
    zero1/*.ino                                          given (the 21 ZERO1 sketches)
    index.ts sketches.ts (+ more)                        [examples]
  project.ts config.ts                                   given — frozen
src/components/arduino-lab/
  parts/types.ts parts/index.ts                          given — frozen
  parts/lights.tsx  (+ parts/lights/*)                   [parts-lights]
  parts/inputs.tsx  (+ parts/inputs/*)                   [parts-inputs]
  parts/modules.tsx (+ parts/modules/*)                  [parts-modules]
  (canvas, editor, panels, shell)                        second wave — see §10
tests/arduino-lab/
  engine/*.test.ts                                       given (273 tests, must stay green)
  fixtures/                                              given: optiboot_atmega328.hex, blink-serial.{ino,hex}
  parts-lights.test.ts parts-inputs.test.ts parts-modules.test.ts   [the family]
  sim.test.ts                                            [sim]
  upload/*.test.ts                                       [upload]
  examples.test.ts                                       [examples]
```

**Only touch files you own.** Everything marked "given — frozen" is read-only
for you. Other agents are working in the same checkout at the same time: their
files may be half-written, and `tsc` may report errors in files that are not
yours — ignore those, fix every error in files that are.

---

## 4. Conventions

- TypeScript strict. `import type` for types. No `any` in exported signatures.
  Every exported function, class and constant has a short doc comment that
  says what it is for, in the voice of the existing engine code.
- App code imports with the `@/` alias (`@/lib/arduino-lab/...`). Files inside
  `src/lib/arduino-lab` import each other with relative paths.
- `src/lib/arduino-lab/**` is framework-free: no React, no `next/*`, no DOM at
  module load (the simulator session and the Web Serial transport touch
  `window` / `navigator` only inside functions).
- Anything a student reads (issues, errors, hints) is written for a
  12–15-year-old: say what is wrong and what to do about it. No jargon, no
  blame, no exclamation marks.
- Tests: Vitest, node environment, `tests/arduino-lab/**/*.test.ts`. Test
  behaviour (input → observable state), not implementation. Use `VirtualClock`
  from the engine wherever time matters.
- Commands (Windows; in Git Bash first run `export PATH="$PATH:/c/Program Files/nodejs"`):
  - typecheck: `npx tsc --noEmit --incremental false` (always pass
    `--incremental false`: several agents share this checkout and the
    incremental cache goes stale)
  - tests: `npx vitest run tests/arduino-lab/<your file>`; before you finish,
    `npx vitest run` for everything.
- **Do not** run `next build`, `next dev`, `npm run build`, `npm install` in
  the repo root, `git commit`, `git push` or `git stash`. Dependencies are
  already installed (`codemirror`, `@codemirror/*`, `blockly`, `vitest`,
  `avr8js`, `@types/w3c-web-serial`). If you believe another dependency is
  needed, do without it and say so in your report.
- Create and edit files with the Write/Edit tools, not shell heredocs (shell
  quoting on this machine mangles backslashes and quotes).

---

## 5. Circuit model (`circuit/`)

Read `circuit/types.ts` in full — it is short. In brief:

- A **net** is what a wire can end on: an I/O pin (`D0`…`D13`, `A0`…`A5`) or a
  power pin (`5V`, `3V3`, `GND`, `VIN`). `netToPin('D7') === 7`,
  `netToPin('A0') === 14` (engine pin numbers), power nets give `null`.
- `UNO_HEADER_PINS` (`uno.ts`) lists every hole of the UNO's headers with its
  position; several holes share a net (`GND.1`, `GND.2`, `GND.3`; `SDA` is `A4`).
- A **Part** has a `type`, a `label`, a position, and `props` (settings chosen
  while editing). Its type's `PartDef.terminals(props)` lists its terminals.
- A **Wire** joins `(part, terminal)` to one header hole (`pin` = `HeaderPin.id`).
- Each terminal takes at most one wire.

`build.ts` (given) does the generic work:

- `checkCircuit(circuit)` → `CircuitIssue[]`: missing wires, wires on the wrong
  kind of pin (by `TerminalDef.need`), two driving terminals on one pin, the
  D0/D1 serial warning, plus whatever `PartModule.check` adds.
- `buildCircuit(circuit, clock, values)` → `BuiltCircuit`: a fresh `Board`, the
  UNO's built-in LED (`BUILTIN_LED_ID`, pin 13), and for every part without an
  error a `PartRuntime` from `PartModule.build`. `build` is never called for a
  part with a missing or wrong required wire, so inside `build` every
  non-optional terminal is known to be validly wired.

### A part module

```ts
export const ledPart: PartModule<LedState> = {
  def: { type: 'led', name: 'LED', labelPrefix: 'LED', category: 'output',
         description: '…', size: { w: 44, h: 70 },
         terminals: () => rowTerminals({ w: 44, h: 70 }, [
           { id: 'sig', label: 'S', need: 'digital', allowPower: true }, GND ]),
         props: [ … ], controls: [] },
  build(ctx) { … return { peripherals: [led], state: () => led.state, setControl() {} }; },
  idle: () => ({ on: false, brightness: 0 }),
};
```

Rules for part modules:

- **Peripheral ids must be unique on the board.** Use `ctx.part.id` (or
  `` `${ctx.part.id}:x` `` when a part needs several).
- `state()` is called every animation frame: return the engine peripheral's
  own live state object where you can; never allocate in it.
- `setControl(key, value)` receives `ControlDef.key`s. Apply
  `ctx.values` once inside `build` so a run starts with the sliders where the
  student left them.
- `idle(props, values)` is what is drawn when nothing runs: everything off,
  but controls shown where they are (a potentiometer knob keeps its position).
- Lay terminals out with `rowTerminals(size, specs)` from `layout.ts`; use the
  exported `VCC` and `GND` specs for the supply pins so every module names
  them the same way.
- Engine peripherals may be extended, **backwards compatibly** (the 273
  engine tests must keep passing untouched): add an optional trailing
  `options` argument for an explicit `id` and for what used to be a global
  `board.config` setting. New peripherals go in new files in
  `engine/peripherals/` and are imported directly from there (do not edit
  `engine/peripherals/index.ts` or `engine/types.ts`, except that the lights
  family may add the pixel array to `RgbState`).

### The 18 part types (binding)

Type ids, terminal ids, prop keys and control keys below are stored in
projects and referenced by examples and blocks: **use them exactly**.
`need` is `digital` unless stated. `drives` marks terminals where the PART
drives the wire. Sizes are w×h in pixels and may be adjusted a little.

**Family `lights`** — `circuit/parts/lights.ts`, `components/.../parts/lights.tsx`

| type | name · labelPrefix | terminals | props (key: values, **default**) | state |
|---|---|---|---|---|
| `led` | LED · LED | `sig` S (allowPower), `gnd` | `color`: **red** green yellow blue white | `{ on, brightness 0..1 }` |
| `rgb-led` | RGB LED · RGB LED | cathode: `r` R, `g` G, `b` B, `gnd` — anode: `r`,`g`,`b`, `vcc` | `common`: **cathode** anode | `{ r, g, b }` 0..255 light output |
| `neopixel` | NeoPixel · NeoPixel | `vcc`, `din` DIN, `gnd` | `shape`: single **ring** strip; `count` 1..24 (**8**; single forces 1) | `{ pixels: number[] }` packed 0xRRGGBB |
| `buzzer` | Buzzer · Buzzer | `sig` S, `gnd` | `kind`: **active** passive | `{ freq: number\|null, level }` |
| `relay` | Relay · Relay | `vcc`, `gnd`, `in` IN | `trigger`: **high** low | `{ on }` |
| `seven-seg` | 7-segment display · Display | `vcc`, `gnd`, `data` DS, `latch` ST, `clock` SH | `common`: **cathode** anode; `order`: **Q0=a** Q7=a | `{ segments: boolean[8] }` a..g,dp |

- LED wired to `5V` is always on, to `3V3` on at 0.6, to `GND` off.
- An active buzzer sounds on HIGH and also follows `tone()`; a passive one only `tone()`.
- A relay with `trigger: low` is on while its pin is LOW.

**Family `inputs`** — `circuit/parts/inputs.ts`, `components/.../parts/inputs.tsx`

| type | name · labelPrefix | terminals | props | controls (key) | state |
|---|---|---|---|---|---|
| `button` | Push button · Button | pulldown/pullup: `vcc`, `sig` S (drives), `gnd` — none: `sig`, `gnd` | `wiring`: **pulldown** pullup none; `color`: **red** blue green yellow black | `pressed` momentary | `{ pressed }` |
| `slide-switch` | Slide switch · Switch | same as button | `wiring` (same) | `on` toggle (**false**) | `{ on }` |
| `potentiometer` | Potentiometer · Pot | `vcc`, `sig` S (analog, drives), `gnd` | — | `position` range 0..1023 (**512**) | `{ value }` |
| `ldr` | Light sensor · Light sensor | `vcc`, `sig` S (analog, drives), `gnd` | `direction`: **brighter-higher** brighter-lower | `light` range 0..100 % (**60**) | `{ light, adc }` |
| `digital-sensor` | Digital sensor · Sensor | `vcc`, `gnd`, `out` OUT (drives) | `kind`: **pir** tilt obstacle touch hall flame sound vibration line; `activeLevel`: **high** low | `active` toggle (**false**) | `{ active }` |
| `analog-sensor` | Analog sensor · Sensor | `vcc`, `gnd`, `out` AO (analog, drives) | `kind`: **generic** temperature sound gas soil water flame | `level` range 0..1023 (**512**) | `{ value }` |
| `joystick` | Joystick · Joystick | `gnd`, `vcc`, `vrx` VRx (analog, drives), `vry` VRy (analog, drives), `sw` SW (drives, optional) | — | `x`, `y` range 0..1023 (**512**), `pressed` momentary | `{ x, y, pressed }` |

- Button wiring: `pulldown` pressed = HIGH; `pullup` pressed = LOW; `none`
  pressed = LOW and released = floating (the sketch needs `INPUT_PULLUP`).
- The digital and analog sensors are generic modules; `kind` only changes the
  name, the picture and the wording of the control. Give them palette
  `variants` (see `PartDef.variants`) so the palette shows "Motion sensor
  (PIR)", "Tilt switch", "Temperature sensor (LM35)" … as tiles of their own.
  For `kind: temperature` show °C next to the raw value (LM35: 10 mV/°C).
- The joystick button pulls its pin to GND when pressed and floats otherwise.

**Family `modules`** — `circuit/parts/modules.ts`, `components/.../parts/modules.tsx`

| type | name · labelPrefix | terminals | props | controls | state | libraries |
|---|---|---|---|---|---|---|
| `servo` | Servo motor · Servo | `sig` S, `vcc`, `gnd` | — | — | `{ attached, angle, target }` | `Servo.h` |
| `dc-motor` | DC motor · Motor | `sig` IN, `vcc`, `gnd` | — | — | `{ running, speed, angle }` | — |
| `ultrasonic` | Ultrasonic sensor · Ultrasonic | `vcc`, `trig` TRIG, `echo` ECHO (drives), `gnd` | — | `distance` range 2..400 cm (**50**) | `{ distanceCm, lastPingAt }` | — |
| `dht` | Temperature & humidity sensor · DHT | `vcc`, `data` DATA (drives), `gnd` | `model`: **DHT11** DHT22 | `temperature` −10..50 °C step 0.5 (**24**), `humidity` 0..100 % (**55**) | `{ temperature, humidity }` | `DHT.h` |
| `lcd-i2c` | LCD 16×2 (I2C) · LCD | `gnd`, `vcc`, `sda` SDA (need `sda`), `scl` SCL (need `scl`) | `address`: **0x27** 0x3F (strings) | — | the engine's `LcdState` | `LiquidCrystal_I2C.h` |

- Two LCDs on the same address is an error from `check`.

---

## 6. Part drawings (`src/components/arduino-lab/parts/`)

One `PartView` per part type (`parts/types.ts`), registered in the family's
`*_VIEWS` map under the part type id.

- Draw **only the body**, as SVG elements in part-local pixels inside
  `0..def.size.w` × `0..def.size.h`. The canvas adds the terminals with their
  labels, the part's name, the selection outline and the range sliders. Leave
  the **bottom 16 px** of the body plain (the canvas prints terminal labels
  there, in white on the board colour).
- Look: a small breakout module. A rounded PCB (`rx 6`) in `#1F3A5F`, the real
  component drawn on it, white silkscreen text ≥ 7 px. Flat with soft
  gradients; no photos, no external assets, no emoji. Lit things glow
  (halo opacity follows brightness).
- `<defs>` ids must be unique per part: prefix them with `part.id`.
- `momentary` and `toggle` controls are operated on the body (press the cap,
  flip the lever): call `onControl(key, value)` from pointer handlers and show
  `cursor: pointer`, but only when `running` is true. `range` controls are
  drawn by the canvas — do not draw sliders.
- When `working` is false or nothing is running, `state` is the module's idle
  state: draw the part switched off, controls in their stored position.
- Views are pure functions of their props: no state, no effects, no timers.
  Anything that animates is already in `state` (servo angle, motor angle).
- Use `parts/kit.tsx` (given — frozen): `<Pcb w h />` for the board with its
  label strip, `<Silk>` for silkscreen text, `<GlowGradient>` + `uid(part, name)`
  for glows, and the colour constants (`PCB`, `SILK`, `METAL`, `PLASTIC`,
  `LED_COLORS`, `mix`). Every body starts with `<Pcb …/>`.
- The ZERO1 simulator's board drawing (`C:/Users/PC/Documents/GitHub/zero1smartboard/src/ui/board-svg.ts`
  and `board-view.ts`) already draws most of these components; borrow shapes
  and proportions from it rather than inventing them.
- Smoke-test every view: `tests/arduino-lab/parts-<family>.view.test.tsx`
  renders each one inside an `<svg>` with `renderToStaticMarkup` (from
  `react-dom/server`; see `tests/arduino-lab/kit.view.test.tsx`), once idle
  and once in a lit / pressed / moved state, and asserts that the markup
  differs between the two in the way a student would see (a different fill,
  a rotated group). You cannot look at the result — the drawings will be
  reviewed in a browser afterwards — so keep the geometry simple and correct
  rather than ornate: everything inside the body box, nothing overlapping the
  label strip, text that fits.

---

## 7. Simulator session (`sim/`)

`createSimSession(events: SimEvents, options?: { clock?: Clock }): SimSession`
in `sim/session.ts` — contract in `sim/types.ts`.

- `start`: `transpile(code)`; on errors return them. Otherwise stop any run,
  `buildCircuit(circuit, clock, values)`, reset the clock, create an
  `Executor` with the line map, start it **without awaiting it**, set status
  `running`, forward `board.serial.onTx` to `onSerial`, and return the
  circuit's issues. When the executor ends, set `stopped` or `error`.
  Port the orchestration from the ZERO1 app (`run()` / `stop()` in
  `zero1smartboard/src/ui/app.ts`, including the run token that lets a newer
  `start` win over an older one that is still stopping) and `detectBaud`
  from its `serial-monitor.ts`.
- `frame()`: `board.tick(clock.now())`, then the buzzer: sound the first
  working `buzzer` part whose state has a frequency. Port
  `zero1smartboard/src/ui/audio.ts` into `sim/audio.ts` (Web Audio; created
  lazily on the first sound so browsers allow it; silent in node).
- Default clock: the engine's `RealClock`. Tests inject a `VirtualClock`.
- The session never throws from its public methods.

---

## 8. Upload (`upload/`)

Contract in `upload/types.ts`.

- `intel-hex.ts` — `parseIntelHex(text): { data: Uint8Array; start: number }`
  (record types 00, 01, 02, 04; checksum verified; gaps filled with 0xFF;
  `UploadError('bad-hex')` otherwise).
- `boards.ts` — `BOARDS: BoardProfile[]`: Arduino UNO (115200), Arduino Nano
  (115200, then 57600 for the old bootloader). ATmega328P signature
  `1E 95 0F`; accept `1E 95 14` (328) and `1E 95 16` (328PB) too. Page 128.
  Max sketch 32256 bytes (30720 behind the old 2 KB bootloader — when the
  board only answered at 57600, use that limit).
- `stk500.ts` — `flashStk500v1({ transport, hex, board, onProgress }): Promise<FlashResult>`.
  STK500v1 as optiboot speaks it: pulse DTR/RTS to reset; `0x30 0x20` until
  `0x14 0x10` (retry; on failure fall back to the next baud via
  `transport.setBaud`); read signature `0x75 0x20`; enter programming mode
  `0x50 0x20`; for each page load address `0x55 lo hi 0x20` (address in
  **words**) and program `0x64 hiLen loLen 'F' …data 0x20`; then read each
  page back (`0x74 hiLen loLen 'F' 0x20`) and compare; leave `0x51 0x20`.
  Every failure is an `UploadError` whose `hint` tells a student what to try.
- `web-serial.ts` — `isWebSerialSupported()`, `requestBoardPort()` (filters
  for Arduino, CH340, FTDI and CP210x USB ids, and a way to show every port),
  `rememberedPorts()`, `openWebSerialTransport(port, baud): Promise<SerialTransport>`.
- `compile-client.ts` — `compileSketch(code, { baseUrl, token, board, signal }): Promise<CompileResult>`
  against the API in §9.
- `monitor.ts` — `openBoardMonitor(port, baud, onText): Promise<{ write(text): Promise<void>; close(): Promise<void> }>`
  for the real board's Serial Monitor.
- `index.ts` — `uploadSketch(...)`: compile, then flash, reporting stages.

**Verification without hardware.** `avr8js` simulates the ATmega328P but
treats the `SPM` instruction as a no-op. Build a test double,
`tests/arduino-lab/upload/sim-uno.ts`: an ATmega328P running the genuine
optiboot (`tests/arduino-lab/fixtures/optiboot_atmega328.hex`, reset vector
at the boot section 0x7E00, `MCUSR.EXTRF` set on an external reset) with
`SPM` emulated around `avrInstruction` (page erase / temporary-buffer fill /
page write / RWW enable, driven by `SPMCSR`), the watchdog reset wired up
(`MCUSR.WDRF`, so optiboot jumps to the sketch), and USART0 bridged to a
`SerialTransport` whose `sleep`/timeouts run on simulated time. The tests
then flash `fixtures/blink-serial.hex` through `flashStk500v1`, check that
the flash matches byte for byte, let the sketch run and observe pin 13
toggling and `Serial.println(millis())` arriving at 9600 baud. That proves
reset → sync → write → verify → run against the real bootloader.

---

## 9. Compile service (`compiler/`)

A separate Vercel project (root directory `compiler/`), with **no secrets**:
compiling untrusted C++ can be turned into reading the server's files, so the
compiler must not share a process environment with the platform's Firebase
admin key. It authenticates callers with Firebase ID tokens, which need only
Google's public keys.

### API

```
POST /api/compile      Authorization: Bearer <Firebase ID token>
  { "sketch": "<.ino source>", "board": "uno" }
200 { "ok": true, "hex": "...", "sizes": { "program", "programMax", "data", "dataMax" },
      "warnings": [], "core": "1.8.8", "ms": 1234 }
200 { "ok": false, "errors": [{ "line", "column", "message" }], "output": "..." }
400 bad_request · 401 unauthorized · 413 too_large · 429 rate_limited
500 internal · 503 compiler_unavailable · 504 timeout      { "ok": false, "error", "message" }
GET /api/health → { "ok": true, "toolchain": true, "core": "1.8.8", "boards": ["uno"],
                    "libraries": [{ "name", "version", "headers": [] }] }
```

CORS: `Access-Control-Allow-Origin` only for origins in `config.json`
(`https://roboholic.vercel.app`, `http://localhost:3000`); answer `OPTIONS`.
Firebase project id: `roboholic-18333`.

### Build

Arduino's own toolchain and core, at the versions the Arduino IDE installs
(checksums are from Arduino's package index):

- avr-gcc `7.3.0-atmel3.6.1-arduino7`, Linux x86_64 —
  `https://downloads.arduino.cc/tools/avr-gcc-7.3.0-atmel3.6.1-arduino7-x86_64-pc-linux-gnu.tar.bz2`
  SHA-256 `bd8c37f6952a2130ac9ee32c53f6a660feb79bee8353c8e289eb60fdcefed91e`
- Arduino AVR core `1.8.8` — `https://downloads.arduino.cc/cores/staging/avr-1.8.8.tar.bz2`
  SHA-256 `a234c2a43dcd01ce54be665806f183b8e6ec4e966d2e3e0c3358b63023d6390c`

`scripts/prepare.mjs` runs at install time on Vercel (Linux): download, verify
SHA-256, unpack (pure JS — do not assume `bzip2` exists), compile the core and
the libraries with the commands below, prune the toolchain to what
`-mmcu=atmega328p` C++ builds need (no `cc1`, no other multilibs, no plugin
headers), and write `bundle/avr-bundle.tar.gz`. The function unpacks it to
`/tmp` on its first request. Everything must be built under the same absolute
path it will be unpacked to at run time.

The commands, exactly as the Arduino IDE runs them (captured from arduino-cli
1.4.1; a direct build with them is **byte-identical** to the IDE's hex):

```
sketch/core .cpp  avr-g++ -c -g -Os -w -std=gnu++11 -fpermissive -fno-exceptions -ffunction-sections
                  -fdata-sections -fno-threadsafe-statics -Wno-error=narrowing -MMD -flto
                  -mmcu=atmega328p -DF_CPU=16000000L -DARDUINO=10607 -DARDUINO_AVR_UNO -DARDUINO_ARCH_AVR
                  -I<core>/cores/arduino -I<core>/variants/standard [-I<lib>…] x.cpp -o x.cpp.o
core .c           avr-gcc -c -g -Os -w -std=gnu11 -ffunction-sections -fdata-sections -MMD -flto
                  -fno-fat-lto-objects  (same -mmcu/-D/-I)
core .S           avr-gcc -c -g -x assembler-with-cpp -flto -MMD  (same -mmcu/-D/-I)
archive           avr-gcc-ar rcs core.a <each core object, in ASCII order of file name>
link              avr-gcc -w -Os -g -flto -fuse-linker-plugin -Wl,--gc-sections -mmcu=atmega328p
                  -o sketch.elf sketch.cpp.o <library objects> core.a -L<build> -lm
hex               avr-objcopy -O ihex -R .eeprom sketch.elf sketch.hex
size              avr-size -A sketch.elf      program = .text + .data (max 32256); data = .data + .bss (max 2048)
```

`.ino` → `.cpp` as the IDE does it: `#include <Arduino.h>`, `#line 1 "sketch.ino"`,
the sketch up to its first function, a generated prototype for every
top-level function that has none (each preceded by `#line <its line>`), then
`#line <n>` and the rest. The oracle is the IDE's own arduino-cli:
`"C:/Users/PC/AppData/Local/Programs/Arduino IDE/resources/app/lib/backend/resources/arduino-cli.exe"`
with `--config-file C:/Users/PC/.arduinoIDE/arduino-cli.yaml`
(`compile --fqbn arduino:avr:uno --build-path <dir> --verbose`; the generated
file is `<dir>/sketch/<Name>.ino.cpp`, the hex `<dir>/<Name>.ino.hex`).

Libraries (pinned, with SHA-256 from Arduino's `library_index.json` at
`C:/Users/PC/AppData/Local/Arduino15/library_index.json`): Servo,
LiquidCrystal I2C, LiquidCrystal, DHT sensor library (+ Adafruit Unified
Sensor), Adafruit NeoPixel, NewPing; plus the core's bundled Wire, EEPROM,
SPI, SoftwareSerial.

### Layout and ownership inside `compiler/`

```
compiler/
  package.json vercel.json config.json libraries.json README.md public/index.html   [compiler-service]
  api/compile.js api/health.js                                                       [compiler-service]
  lib/ino.js                 .ino → .cpp (prototypes, #line)                         [compiler-ino]
  lib/*.js (everything else) toolchain, pipeline, auth, http                          [compiler-service]
  scripts/prepare.mjs dev-server.mjs                                                  [compiler-service]
  test/ino.test.mjs test/fixtures/ino/**                                              [compiler-ino]
  test/*.test.mjs (everything else)                                                   [compiler-service]
```

Plain ES modules (`"type": "module"`), Node ≥ 20, no TypeScript, no build step
for the code itself. Tests with `node --test`. The one contract between the
two owners:

```js
// compiler/lib/ino.js
/**
 * Turn a sketch into the C++ file the compiler sees, as the Arduino IDE does.
 * Never throws: a sketch it cannot make sense of is passed through with only
 * the include and #line added, and the compiler reports the problem.
 */
export function inoToCpp(sketch, fileName = 'sketch.ino') → string
```

A first version that adds no prototypes is already in place so the service
can be built against it.

### Safety

No secrets in this project is the main defence. On top of it: compiler
children get a scrubbed environment; every job runs in its own directory
under `/tmp` and is deleted; a first `-M` pass lists every file the
preprocessor would open and the job is refused if any lies outside the
toolchain, the core, the libraries or the job directory;
`-fno-diagnostics-show-caret` so diagnostics never quote files; sketch size,
output size and wall time are capped; requests are rate limited per user.

---

## 10. UI (`src/components/arduino-lab/`, `src/app/lab/arduino/page.tsx`)

Route `/lab/arduino`, open to any signed-in user (the app's `AppGate` already
handles sign-in; in demo mode — no Firebase keys — everything is open).

```
┌ top bar ───────────────────────────────────────────────────────────────────┐
│ ← Dashboard │ project name │ New · Open · Save │ Examples ▾ │ Blocks | Code │
│                                   ▶ Start simulation  /  ■ Stop   ⬆ Upload   │
├─────────┬──────────────────────────────────┬────────────────────────────────┤
│ palette │  circuit canvas                  │  code editor (or blocks)        │
│ (parts  │  UNO + parts + wires             │                                 │
│ by      │  inspector card when something   ├────────────────────────────────┤
│ group)  │  is selected                     │  Serial Monitor │ Console │ Wiring │
└─────────┴──────────────────────────────────┴────────────────────────────────┘
```

Full-height, no site Navbar/Footer (this is a tool, it needs the room). The
right column is resizable with a drag handle and can be hidden. Built for
laptops (≥ 1024 px); on narrower screens the columns stack and nothing breaks.

Look: the platform's own — Tailwind, white cards, `rounded-xl`, accent
`#2563EB`, page background `#F8FAFF`, `lucide-react` icons, the same button
styles as the rest of the app (see `src/app/admin/students/page.tsx`).
Start is green, Stop is red, Upload is the dark-blue gradient
`linear-gradient(135deg, #0F2044, #2563EB)`.

### Ownership

```
src/components/arduino-lab/
  types.ts                         props contracts                      given — frozen
  UploadDialog.tsx BlocksEditor.tsx  placeholders (third wave)          given — frozen
  CircuitCanvas.tsx + canvas/*     the canvas                           [ui-canvas]
  CodeEditor.tsx SerialMonitor.tsx ConsolePanel.tsx IssuesPanel.tsx     [ui-panels]
  store.ts                         project state, history               [ui-shell]
  ArduinoLab.tsx TopBar.tsx Palette.tsx Inspector.tsx ExamplesMenu.tsx persistence.ts   [ui-shell]
src/app/lab/arduino/page.tsx                                            [ui-shell]
tests/arduino-lab/ui-store.test.ts                                      [ui-shell]
tests/arduino-lab/ui-canvas.test.ts(x)                                  [ui-canvas]
tests/arduino-lab/ui-panels.test.tsx                                    [ui-panels]
```

Every UI file starts with `'use client'`. The three owners meet only through
the props in `types.ts`.

### Canvas (`CircuitCanvas`, props `CircuitCanvasProps`)

One `<svg>` filling its container, with a viewport group (pan + zoom).

- **Coordinates.** The UNO's top-left corner is at canvas (0, 0); it is
  `UNO_SIZE` big. Parts live anywhere (examples put them in rows above the
  board). A part's terminals are at `part.x + t.x, part.y + t.y`.
- **UNO** (`canvas/UnoBoard.tsx`), drawn from `circuit/uno.ts`: teal PCB
  (`#00878F`, edge `#006468`), black header strips with a gold-ringed hole and
  a silkscreen label for every `HeaderPin`, USB socket, barrel jack, the
  ATmega chip, reset button, and the ON / L / TX / RX LEDs at
  `UNO_LANDMARKS`. ON is lit while running; L follows the built-in LED
  (`built.board.getPeripheral(BUILTIN_LED_ID)`, an engine `LedPeripheral`:
  `state.brightness`); TX blinks when the sketch prints, RX when the monitor
  sends (subscribe to `built.board.on` for `serialTx`). Clicking the reset
  button while running calls `onResetBoard`.
- **Part frame** (`canvas/PartFrame.tsx`): a `<g>` at the part's position
  containing the part's `PartView` from `PART_VIEWS` (a plain labelled `<Pcb>`
  box when a type has no view), then for each terminal a metal pin from the
  body's bottom edge to the terminal point and its label printed in the
  body's bottom strip (white, 7 px, centred on the pin), the part's label
  centred above the body (11 px, `#334155`), an outline when selected, and a
  red (error) or amber (warning) "!" badge at the top-right corner when the
  part has issues, with the messages in a `<title>`. A part that is not
  working is drawn at 55 % opacity while running. State passed to the view:
  `built.parts.get(id).runtime.state()` when running and working, otherwise
  `module.idle(props, values)`.
- **Range controls.** For each `range` control of a part, while `running`
  (and also when the part is selected), an HTML slider in a `<foreignObject>`
  stacked above the part's label: the control's label, the slider, and the
  value with its unit. Moving it calls `onControl`. `momentary` and `toggle`
  controls belong to the part's own drawing.
- **Wires** (`canvas/WireLayer.tsx`), drawn above the board and under the
  parts' bodies: a cubic curve leaving the terminal straight down and
  arriving at the hole vertically, 3 px, round caps, on a 5.5 px white
  underlay so crossings read. Colour: `wire.color` if set, else by net —
  5V `#E11D48`, 3V3 `#F97316`, GND `#111827`, VIN `#7C2D12`, and for I/O nets
  a stable pick from `#2563EB #16A34A #EAB308 #9333EA #0891B2 #DB2777 #EA580C`
  (same net, same colour). A wide transparent stroke makes them easy to
  click; the selected wire is thicker with a blue halo.
- **Editing** (only when not `running`):
  - drag a part's body to move it (move locally while dragging, call
    `onMovePart` once on release; a click without movement selects);
  - press a terminal to start a wire: a preview curve follows the pointer and
    the holes light up — every wirable hole faintly, the holes that suit the
    terminal's `need` strongly (analog → A0–A5, power → 5V, ground → the three
    GNDs, sda → A4 and SDA, scl → A5 and SCL, digital/pwm → every numbered
    pin). Clicking a hole, or releasing the drag over one, calls `onConnect`.
    Escape or a click on empty canvas cancels;
  - click a wire or a part to select it; Delete / Backspace calls
    `onDeleteSelection` (never while typing in an input); Escape deselects.
- **While running:** no moving, wiring or deleting; pointer events on a part's
  body go to its view; a rAF loop calls `onFrame()` and then re-renders the
  parts. Stop the loop when `running` goes false.
- **Viewport:** drag the empty background to pan, wheel to zoom about the
  pointer (0.3×–3×), buttons for zoom in, zoom out and fit. Fit once when the
  canvas first has a size and whenever `fitNonce` changes. Background
  `#EEF2F8` with a faint dot grid that moves with the viewport.
- Use pointer events with pointer capture; touch must work (tablets).
- Put the geometry in pure functions (`canvas/geometry.ts`: terminal
  positions, wire paths, hit testing, fit-to-content, zoom about a point) and
  unit-test those; they are the part of the canvas that can be tested here.

### Code-side panels

- `CodeEditor` (CodeMirror 6, C++): line numbers, bracket matching, undo
  history, Tab indents by two spaces, lint gutter and underlines from
  `diagnostics`, `reveal` support, light theme matching the app. Controlled
  without losing the cursor: only replace the document when `value` differs
  from what the editor holds. Port from `zero1smartboard/src/ui/editor.ts`.
- `SerialMonitor`: monospace output that sticks to the bottom unless the
  student scrolled up, an input with Send (Enter sends), a line-ending
  choice (newline / none), autoscroll toggle, Clear, the baud and the source
  label. Port the behaviour of `zero1smartboard/src/ui/serial-monitor.ts`.
- `ConsolePanel`: messages with level colours; a message with a `line` is a
  button that calls `onJump`. `IssuesPanel`: errors first, then warnings,
  each clickable; an encouraging empty state ("The wiring looks good.").

### Shell

- `store.ts`: a reducer over `{ project, selection, past, future }` with
  actions for everything a student can do — add part (from a palette tile:
  type + optional variant), move, delete, connect, disconnect, set a prop,
  rename, set a control value, edit code, rename the project, switch mode,
  load a project, undo, redo. Rules:
  - a new part gets a unique id, the label `<prefix> <n>` (lowest free n for
    that prefix), its default props (variant props on top), a free spot on
    the canvas (rows above the board, left to right, no overlap), and **its
    power wires**: every `power` terminal to 5V and every `ground` terminal
    to GND (the hole from `defaultHoleForNet`);
  - changing a prop that changes the terminals drops wires on terminals that
    no longer exist and adds power wires for new supply terminals;
  - connecting replaces the wire already on that terminal;
  - undo/redo cover circuit changes only — not control positions (they are
    live, like turning a real knob) and not typing in the editor (CodeMirror
    has its own history); 100 steps; a drag is one step;
  - `selectIssues(state)` memoises `checkCircuit`.
- `ArduinoLab.tsx`: owns the reducer and one `SimSession`; batches serial
  text and console messages into state at most once per animation frame;
  keeps the serial buffer bounded (last 200 000 characters); Start runs the
  current code and circuit, Stop stops; any circuit edit is impossible while
  running because the canvas is locked. Live syntax check: `transpile()` 700 ms
  after the last edit feeds `diagnostics`. The bottom tabs show a count badge
  on Console (errors) and Wiring (issues); a failed Start switches to the tab
  that explains why.
- `Palette.tsx`: tiles grouped by `PartDef.category` (Outputs, Inputs,
  Sensors, Displays, Motion), a search box, each tile a small live drawing of
  the part (its `PartView` in idle state, scaled) with its name; a type with
  `variants` shows one tile per variant. Click adds the part. Disabled while
  running.
- `Inspector.tsx`: a card over the canvas's top-right corner for the
  selection. Part: editable name, its props (`PropDef` → select / number /
  toggle), **one drop-down per terminal** to choose its pin (the wirable
  holes that suit the terminal, grouped; choosing calls connect, "not
  connected" disconnects), its issues, Delete. Wire: where it goes, a colour
  picker (the palette above), Delete.
- `persistence.ts`: autosave the project to `localStorage` (debounced, key
  per signed-in user id, `anon` in demo mode), restore on load, "Save"
  downloads `<name>.rhlab.json`, "Open" reads one back — validate everything
  read from disk or storage (unknown part types and dangling wires are
  dropped, never trusted), and never let a bad file crash the page.
- `ExamplesMenu.tsx`: the examples by group; choosing one asks before
  replacing unsaved work.
- The page: `src/app/lab/arduino/page.tsx` renders `<ArduinoLab />`
  (client component, loaded with `next/dynamic` and `ssr: false` — the editor
  and the canvas need the browser).

---

## 11. Examples and presets (`examples/`, `circuit/presets.ts`)

`circuit/presets.ts`: named starting circuits — at least `zero1Preset()`, the
ZERO1 Smart Board expressed as parts and wires (pin map in
`engine/types.ts` `Z1`), and a blank UNO.

`examples/index.ts`: `EXAMPLES: LabExample[]`, each
`{ id, title, group, description, circuit, code, values? }`. All 21 ZERO1
sketches (`examples/zero1/*.ino`, embedded as strings by a small generated
module — Next.js cannot import `.ino` files) on the ZERO1 preset, plus a
"First steps" group on small purpose-built circuits (blink an LED, button and
LED, potentiometer dimmer, servo sweep, distance to Serial, temperature on an
LCD, traffic light, NeoPixel rainbow). Every example must build with no
circuit errors and run in the simulator: `tests/arduino-lab/examples.test.ts`
runs each for a moment of virtual time and asserts on what it does.
