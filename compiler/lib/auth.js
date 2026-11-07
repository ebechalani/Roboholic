/**
 * Who is calling: Firebase ID tokens, checked with Google's public keys only.
 *
 * The platform signs students in with Firebase Authentication; the browser
 * sends the ID token it already holds. Verifying one needs no secret, which
 * is the point: this service never holds the platform's admin key. The rules
 * are Firebase's own (firebase.google.com/docs/auth/admin/verify-id-tokens):
 *
 *   - signed with RS256 by a key in Google's securetoken JWKS (by `kid`),
 *   - `aud` is the Firebase project id,
 *   - `iss` is https://securetoken.google.com/<project id>,
 *   - `exp` is in the future, `iat` (and `auth_time` when present) in the past,
 *   - `sub` (the user id) is a non-empty string of at most 128 characters.
 */
import { createRemoteJWKSet, errors, jwtVerify } from 'jose';

/** Google's public keys for Firebase ID tokens, as a JWK set. */
export const GOOGLE_SECURETOKEN_JWKS =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

/** Seconds of clock difference between Google and this server that are forgiven. */
const CLOCK_TOLERANCE_S = 60;

/** A token that was refused. `reason` is for logs; `message` is for the student. */
export class AuthError extends Error {
  constructor(reason, message = 'Sign in again, then press Upload.') {
    super(message);
    this.name = 'AuthError';
    this.reason = reason;
  }
}

/**
 * The token of an `Authorization: Bearer <token>` header, or null.
 *
 * @param {string | string[] | undefined} header
 * @returns {string | null}
 */
export function bearerToken(header) {
  const value = Array.isArray(header) ? header[0] : header;
  if (typeof value !== 'string') return null;
  const m = /^Bearer\s+([A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]*)\s*$/i.exec(value);
  return m ? m[1] : null;
}

/**
 * Make the function that checks a Firebase ID token.
 *
 * @param {object} options
 * @param {string} options.projectId                 the Firebase project id
 * @param {Parameters<typeof jwtVerify>[1]} [options.keys]   the key set; Google's by default (tests pass a local one)
 * @param {() => number} [options.now]               milliseconds since 1970, for tests
 * @returns {(token: string | null) => Promise<{ uid: string, claims: object }>} rejects with AuthError
 */
export function createTokenVerifier({ projectId, keys = createRemoteJWKSet(new URL(GOOGLE_SECURETOKEN_JWKS)), now = Date.now }) {
  if (!projectId) throw new Error('createTokenVerifier needs a Firebase project id');
  const issuer = `https://securetoken.google.com/${projectId}`;
  return async (token) => {
    if (!token) throw new AuthError('missing', 'You need to be signed in to upload. Sign in, then press Upload.');
    let payload;
    try {
      ({ payload } = await jwtVerify(token, keys, {
        algorithms: ['RS256'],
        audience: projectId,
        issuer,
        requiredClaims: ['exp', 'iat', 'sub'],
        clockTolerance: CLOCK_TOLERANCE_S,
        currentDate: new Date(now()),
      }));
    } catch (error) {
      if (error instanceof errors.JWTExpired) throw new AuthError('expired', 'Your sign-in has run out. Sign in again, then press Upload.');
      // Google's key set could not be loaded (it answered an error, something that is not a key
      // set, or too slowly). jose raises these only while fetching the keys, so a forged token
      // never takes this path; pass them on as an outage (503), not as a refused sign-in (401).
      if (error instanceof errors.JWKSTimeout || error instanceof errors.JWKSInvalid || error?.code === 'ERR_JOSE_GENERIC') {
        throw error;
      }
      if (error instanceof errors.JOSEError) throw new AuthError(error.code ?? 'invalid');
      // Google's keys could not be fetched: not the student's fault, and not a refusal either.
      throw error;
    }
    const nowS = now() / 1000 + CLOCK_TOLERANCE_S;
    if (typeof payload.iat !== 'number' || payload.iat > nowS) throw new AuthError('iat-in-future');
    if (payload.auth_time !== undefined && (typeof payload.auth_time !== 'number' || payload.auth_time > nowS)) {
      throw new AuthError('auth-time-in-future');
    }
    if (typeof payload.sub !== 'string' || payload.sub === '' || payload.sub.length > 128) throw new AuthError('bad-sub');
    return { uid: payload.sub, claims: payload };
  };
}
