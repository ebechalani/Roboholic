/**
 * The token the compile service wants (docs/ARDUINO_LAB.md §9): the signed-in
 * student's Firebase ID token. In demo mode (no Firebase keys), and for a
 * local compile server started with --no-auth, there is none.
 */
import { auth, isFirebaseConfigured } from '@/lib/firebase/client';

/** The current user's ID token, or undefined when nobody is signed in or the token cannot be fetched. Never throws. */
export async function compileToken(): Promise<string | undefined> {
  if (!isFirebaseConfigured) return undefined;
  const user = auth?.currentUser;
  if (!user) return undefined;
  try {
    return await user.getIdToken();
  } catch {
    // The service will answer 401 and the student will be told to sign in again.
    return undefined;
  }
}
