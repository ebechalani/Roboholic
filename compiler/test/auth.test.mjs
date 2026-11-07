// Firebase ID token checks (lib/auth.js) against a key pair made here and a local JWKS.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { AuthError, bearerToken, createTokenVerifier } from '../lib/auth.js';

const PROJECT = 'roboholic-18333';
const ISSUER = `https://securetoken.google.com/${PROJECT}`;
const NOW = Date.UTC(2026, 10, 7, 12, 0, 0);
const nowS = Math.floor(NOW / 1000);

let key;
let otherKey;
let verify;

before(async () => {
  key = await generateKeyPair('RS256', { extractable: true });
  otherKey = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...(await exportJWK(key.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  verify = createTokenVerifier({ projectId: PROJECT, keys: createLocalJWKSet({ keys: [jwk] }), now: () => NOW });
});

/** A Firebase-shaped ID token; `claims` and `header` override the defaults. */
function token({ claims = {}, header = {}, signWith = key.privateKey } = {}) {
  const payload = { aud: PROJECT, iss: ISSUER, sub: 'student-1', iat: nowS - 60, exp: nowS + 3540, auth_time: nowS - 600, ...claims };
  for (const [name, value] of Object.entries(payload)) if (value === undefined) delete payload[name];
  return new SignJWT(payload).setProtectedHeader({ alg: 'RS256', kid: 'k1', typ: 'JWT', ...header }).sign(signWith);
}

/** Assert that `promise` is refused with an AuthError. */
async function refused(promise, reason) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof AuthError, `expected AuthError, got ${error}`);
    if (reason) assert.equal(error.reason, reason);
    assert.match(error.message, /Sign in/);
    return true;
  });
}

test('a good token gives the user id', async () => {
  const { uid, claims } = await verify(await token());
  assert.equal(uid, 'student-1');
  assert.equal(claims.aud, PROJECT);
});

test('a token for another Firebase project is refused', async () => {
  await refused(verify(await token({ claims: { aud: 'someone-else' } })), 'ERR_JWT_CLAIM_VALIDATION_FAILED');
});

test('a token from another issuer is refused', async () => {
  await refused(verify(await token({ claims: { iss: 'https://securetoken.google.com/someone-else' } })), 'ERR_JWT_CLAIM_VALIDATION_FAILED');
  await refused(verify(await token({ claims: { iss: 'https://accounts.google.com' } })), 'ERR_JWT_CLAIM_VALIDATION_FAILED');
});

test('an expired token is refused, with a message that says so', async () => {
  const expired = await token({ claims: { iat: nowS - 7200, exp: nowS - 3600 } });
  await assert.rejects(verify(expired), (error) => error instanceof AuthError && error.reason === 'expired' && /run out/.test(error.message));
});

test('a tampered token is refused', async () => {
  const [head, , signature] = (await token()).split('.');
  const forged = Buffer.from(JSON.stringify({ aud: PROJECT, iss: ISSUER, sub: 'teacher-1', iat: nowS - 60, exp: nowS + 3540 })).toString('base64url');
  await refused(verify(`${head}.${forged}.${signature}`), 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED');
});

test('a token signed with a key that is not Google\'s is refused', async () => {
  await refused(verify(await token({ signWith: otherKey.privateKey })), 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED');
  await refused(verify(await token({ header: { kid: 'unknown' } })), 'ERR_JWKS_NO_MATCHING_KEY');
});

test('unsigned and HMAC tokens are refused', async () => {
  const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ aud: PROJECT, iss: ISSUER, sub: 'x', iat: nowS, exp: nowS + 60 })).toString('base64url')}.`;
  await refused(verify(none));
  const hmac = await new SignJWT({ aud: PROJECT, iss: ISSUER, sub: 'x', iat: nowS, exp: nowS + 60 })
    .setProtectedHeader({ alg: 'HS256', kid: 'k1' })
    .sign(new TextEncoder().encode('a-shared-secret-of-enough-length-1234'));
  await refused(verify(hmac));
});

test('a missing token is refused', async () => {
  await refused(verify(null), 'missing');
  await refused(verify(''), 'missing');
  await refused(verify('not-a-jwt'));
});

test('a token without a user, or issued in the future, is refused', async () => {
  await refused(verify(await token({ claims: { sub: '' } })));
  await refused(verify(await token({ claims: { sub: undefined } })));
  await refused(verify(await token({ claims: { sub: 'x'.repeat(129) } })), 'bad-sub');
  await refused(verify(await token({ claims: { iat: nowS + 3600, exp: nowS + 7200 } })), 'iat-in-future');
  await refused(verify(await token({ claims: { auth_time: nowS + 3600 } })), 'auth-time-in-future');
  await refused(verify(await token({ claims: { exp: undefined } })));
});

test('bearerToken reads only a well-formed Authorization header', () => {
  assert.equal(bearerToken('Bearer aaa.bbb.ccc'), 'aaa.bbb.ccc');
  assert.equal(bearerToken('bearer aaa.bbb.ccc '), 'aaa.bbb.ccc');
  assert.equal(bearerToken(['Bearer aaa.bbb.ccc']), 'aaa.bbb.ccc');
  assert.equal(bearerToken('Basic dXNlcjpwYXNz'), null);
  assert.equal(bearerToken('Bearer'), null);
  assert.equal(bearerToken('Bearer a.b.c d'), null);
  assert.equal(bearerToken(undefined), null);
});
