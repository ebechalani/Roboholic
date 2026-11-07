/**
 * The compile service on this machine: the same handlers as on Vercel, on
 * http://localhost:8787 (or --port <n>).
 *
 *   node dev-server.mjs              tokens are checked against Firebase, as in production
 *   node dev-server.mjs --no-auth    tokens are NOT checked: every caller is "local-dev"
 *
 * On Windows (or with ARDUINO_LAB_LOCAL=1) it compiles with the Arduino IDE's
 * own toolchain and the tree built by `node scripts/prepare.mjs --local`; on
 * Linux it uses the bundle, as a Vercel function does. Point the platform at
 * it with NEXT_PUBLIC_ARDUINO_COMPILER_URL=http://localhost:8787.
 */
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { config } from './lib/config.js';
import { createRateLimiter } from './lib/ratelimit.js';
import { createCompileHandler, createHealthHandler } from './lib/service.js';
import { rootFor, toolchainMode } from './lib/toolchain.js';

const args = process.argv.slice(2);
const noAuth = args.includes('--no-auth');
const port = args.includes('--port') ? Number(args[args.indexOf('--port') + 1]) : 8787;
const log = (line) => console.log(`[compiler] ${line}`);

if (noAuth) {
  const bar = '!'.repeat(72);
  console.warn(
    [
      bar,
      '!!  --no-auth: ID tokens are NOT checked. Anyone who can reach this port can compile.',
      '!!  For local development only. Never run it like this where others can reach it.',
      bar,
    ].join('\n'),
  );
}

const compile = createCompileHandler({
  log,
  ...(noAuth
    ? {
        verify: async () => ({ uid: 'local-dev' }),
        // Without accounts every request is the same user; let a developer work without waiting.
        limiter: createRateLimiter([{ windowMs: 60_000, max: 120 }]),
      }
    : {}),
});
const health = createHealthHandler();
const page = readFileSync(new URL('./public/index.html', import.meta.url));

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (pathname === '/api/compile') return void compile(req, res);
  if (pathname === '/api/health') return void health(req, res);
  if (pathname === '/' || pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return void res.end(page);
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found\n');
});

// Only this machine: a dev server, auth or not, has no business on the network.
server.listen(port, '127.0.0.1', () => {
  log(`listening on http://localhost:${port} (${toolchainMode()} toolchain at ${rootFor()})`);
  log(`allowed origins: ${config.allowedOrigins.join(', ')}`);
  log(noAuth ? 'auth: OFF (--no-auth)' : `auth: Firebase ID tokens for project ${config.firebaseProjectId}`);
});
