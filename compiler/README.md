# Arduino Lab compile service

Turns an Arduino sketch into Intel HEX for an Arduino UNO, with Arduino's own
avr-gcc `7.3.0-atmel3.6.1-arduino7` and AVR core `1.8.8` and the same command
lines the Arduino IDE runs. The HEX is byte for byte what the IDE builds (the
tests check that against the IDE's own arduino-cli). The Arduino Lab in the
platform calls it when a student presses Upload; the browser then flashes the
HEX over Web Serial.

It is a separate Vercel project (root directory `compiler/`) and holds **no
secrets**. Contract: `docs/ARDUINO_LAB.md`, section 9.

## API

```
POST /api/compile      Authorization: Bearer <Firebase ID token>
  { "sketch": "<.ino source>", "board": "uno" }
200 { "ok": true, "hex", "sizes": { "program", "programMax", "data", "dataMax" },
      "warnings": [], "core": "1.8.8", "ms", "libraries": [...], "output": "Sketch uses ..." }
200 { "ok": false, "errors": [{ "line", "column", "message" }], "output": "..." }
400 bad_request · 401 unauthorized · 403 origin_not_allowed · 405 method_not_allowed
413 too_large · 429 rate_limited (Retry-After) · 500 internal · 503 compiler_unavailable · 504 timeout
    { "ok": false, "error", "message" }

GET /api/health  →  { "ok": true, "toolchain": true, "core": "1.8.8", "boards": ["uno"],
                      "libraries": [{ "name", "version", "headers": [] }] }
                    (503 with "toolchain": false when this deployment has no bundle)
```

`libraries` and `output` in a successful answer are extras beyond section 9.
`line` is the line of the sketch as the student wrote it; `line` and `column`
are `null` when the compiler gave none. `hex` uses the line endings of the
machine that built it (CRLF from the Windows dev server, LF on Vercel).

Libraries a sketch may include (pinned in `libraries.json`, newest version
that supports AVR in Arduino's library index, SHA-256 checked):
Servo 1.3.0, LiquidCrystal I2C 1.1.2, LiquidCrystal 1.0.7, DHT sensor library
1.4.7, Adafruit Unified Sensor 1.1.15, Adafruit NeoPixel 1.15.5, NewPing 1.9.7,
and the core's Wire, EEPROM, SPI and SoftwareSerial.

## Security model

Compiling untrusted C++ can be turned into reading the server's files, so the
first defence is that there is nothing worth reading: this project has no
environment variables of its own, no keys, no database access. It checks
callers with Firebase ID tokens, which needs only Google's public keys.

On top of that, in the order a request meets them (`lib/service.js`):

1. **CORS** (`lib/http.js`): browsers may call only from the origins in
   `config.json` (`https://roboholic.vercel.app`, `http://localhost:3000`).
2. **Token** (`lib/auth.js`): RS256, signed by a key in Google's securetoken
   JWKS, `aud` = `roboholic-18333`, `iss` = `https://securetoken.google.com/roboholic-18333`,
   `exp` in the future, `iat` / `auth_time` in the past, `sub` non-empty.
   Nothing the caller sent is read before this passes.
3. **Rate limit** (`lib/ratelimit.js`): per user, 10 a minute and 150 an hour.
   The count lives in the function instance's memory, so with several
   instances the real limit is a multiple of that; a shared store would cost money.
4. **Size**: body ≤ 150 kB, sketch ≤ 100 kB; at most 2 compiles at once per
   instance, others wait up to 15 s; a compile gets 30 s of wall time.
5. **Include allow-list** (`lib/safety.js`, `lib/pipeline.js`): a `-M` pass
   lists every file the preprocessor would open, however the include is
   spelled (absolute, `../`, computed through macros, `%:include`,
   `#include_next`, `#import`); the job is refused before compiling if any lies
   outside the toolchain, the core, the libraries and the job's own directory.
6. **Assembly check**: the assembly the compiler and the link-time optimiser
   produced (kept with `-save-temps`) is searched for `.incbin`, `.include`,
   `.macro`, `.irp`, `.irpc`, `.altmacro`, `.mri` and line splices. A HEX is
   returned only when every file is clean, so a file the assembler was tricked
   into reading (through `asm()` or a section name) never leaves the server.
   Assembler messages are never returned (they quote what they read).
7. **Messages** (`lib/messages.js`): only lines that are recognisably the
   compiler's or the linker's, about the sketch or an allowed file, are
   returned, with server paths replaced by short names;
   `-fno-diagnostics-show-caret` keeps source lines out.
8. **Children** (`lib/exec.js`): every compiler process gets an environment
   built from nothing (PATH of the toolchain, TMPDIR of the job, `LC_ALL=C`),
   so it cannot see the function's own environment; on Linux it also runs
   under `ulimit` (memory, file size, CPU time, no core dumps). Every job has
   its own directory under `/tmp`, deleted afterwards.

`test/safety.test.mjs` tries each of these against a file outside the lab and
asserts, for each, whether it is refused or harmless. Harmless, by design:
`__has_include` and `#pragma GCC dependency` (they reveal whether a file
exists, or its date, never its content) and `#line "<path>"`.

## How it is built

`scripts/prepare.mjs` (Vercel's install step) downloads the Linux toolchain
and the core (SHA-256 checked), unpacks them in plain JavaScript (no bzip2 on
the build image), unpacks the library zips, compiles `core.a` and every
library's objects the way arduino-cli does, prunes the toolchain to what a C++
build for the ATmega328P needs, **compiles and links a test sketch with the
pruned tree** (a missing file fails the deployment, not the students), and
packs `bundle/avr-bundle.tar.gz`, which `vercel.json` packages into the
compile function. Nothing is fetched at run time and no copy is served
publicly. Everything is built under `/tmp/arduino-lab`, the path the function
unpacks it to on its first request.

Measured in WSL (Ubuntu, Node 22) from a clean directory, with the archives
already downloaded:

| | |
|---|---|
| prepare.mjs, whole run | 38.6 s (of which 27.5 s unpacking the .tar.bz2 in JavaScript) |
| toolchain as downloaded, unpacked | 233 MB (2022 files) |
| bundle | 410 files, **46.3 MB unpacked, 18.0 MB packed** |
| largest files | cc1plus 15.2 MB, lto1 13.0 MB, avr5 libgcc.a 5.7 MB |
| first request of a fresh process (unpack + compile blink) | 1.25 s (unpack 1.06 s) |
| warm requests, the 11-sketch corpus | 196–538 ms, median 281 ms |

On Windows with the IDE's toolchain the same corpus takes 1.1–2.5 s per sketch.

## Deploying it (second Vercel project, free Hobby plan)

1. In Vercel: **Add New → Project**, import the same GitHub repository as the platform.
2. **Root Directory: `compiler`**. Framework Preset: **Other**. Leave the
   build, output and install settings alone (`vercel.json` sets them:
   install = `npm install && node scripts/prepare.mjs`, output = `public`).
3. Add **no** environment variables. Deploy. The install step takes about a
   minute (it downloads 45 MB and builds the bundle).
4. Open `https://<compiler project>.vercel.app/api/health`: it must say
   `"ok": true, "toolchain": true`.
5. In the **platform's** Vercel project, add the environment variable
   `NEXT_PUBLIC_ARDUINO_COMPILER_URL = https://<compiler project>.vercel.app`
   (no trailing slash) and redeploy the platform.
6. If the platform is served from a domain other than
   `https://roboholic.vercel.app`, add it to `allowedOrigins` in `config.json`
   and redeploy this project.
7. Check from a signed-in browser, or with a token:
   `node scripts/smoke.mjs --url https://<compiler project>.vercel.app --token <Firebase ID token>`.

Vercel facts relied on (from Vercel's documentation; not testable from here):
Hobby functions may run 60 s (`maxDuration: 60`) with at least 1024 MB; the
unpacked function bundle limit is 250 MB (this one adds 18 MB packed); only
`/tmp` is writable (512 MB) and survives between warm invocations; the build
image is Linux x86_64 with network access; `includeFiles: "bundle/**"` copies
the bundle into the compile function. If that last fact ever fails,
`/api/compile` answers 503 and `/api/health` shows it: the bundle is never
downloaded at run time.

Memory: up to two compiles share an instance (`limits.maxConcurrent`), so each
compiler process is capped at 420 MB of address space (`lib/exec.js`) to keep
two of them plus Node inside 1024 MB. All 11 corpus sketches build under the
cap; two concurrent macro-bomb sketches end as compile errors instead of the
instance being killed (checked in WSL inside a 1024 MB, no-swap cgroup).

The toolchain is GPL software from Arduino's download server
(sources: https://github.com/arduino/toolchain-avr), used unmodified and only
inside the function; this deployment does not redistribute it.

## Running it locally (Windows)

Needs the Arduino IDE 2 with the AVR core 1.8.8 (it brings the toolchain).
Nothing in the IDE's own setup is changed.

```
cd compiler
npm install
node scripts/prepare.mjs --local      # core.a and the libraries into .cache/local (about 12 s)
node dev-server.mjs --no-auth         # http://localhost:8787, tokens NOT checked (it says so loudly)
node dev-server.mjs                   # same, checking real Firebase tokens
```

Point the platform at it with `NEXT_PUBLIC_ARDUINO_COMPILER_URL=http://localhost:8787`.
On Linux the service uses the bundle, as on Vercel (unless `ARDUINO_LAB_LOCAL=1`):
run `node scripts/prepare.mjs` first.

## Tests

```
node --test test/*.test.mjs           # npm test
node scripts/smoke.mjs                # the corpus through the real handler, with timings
node scripts/oracle.mjs [--show]      # rebuild test/fixtures/corpus/*.hex with the IDE's arduino-cli
```

(`node --test test/` with a directory no longer works on Node 24; give the files.)

- `messages`: compiler, linker and assembler output → `{ line, column, message }`.
- `auth`: a key pair made in the test and a local JWKS: good, wrong `aud`,
  wrong `iss`, expired, tampered, wrong key, unsigned/HMAC, missing, bad `sub`, future `iat`.
- `ratelimit`, `env` (a child cannot see a variable set in the server's
  environment), `bundle` (what the bundle keeps; archives cannot write outside
  their destination), `service` (every HTTP answer above), `safety`, and
  `corpus`: 11 sketches (plain Blink, the lab's `blink-serial`, one per
  library, the core libraries together, several at once) whose HEX must equal
  the IDE's.

The tests that compile use this machine's toolchain (`.cache/local` on
Windows, the bundle on Linux) and are skipped, with the reason, when there is none.
