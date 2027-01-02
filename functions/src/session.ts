import { getAuth } from 'firebase-admin/auth';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';

type Session = NonNullable<CallableRequest['auth']>;

/** How Firebase Auth says that a login is over. Any other error means that it couldn't tell. */
const ENDED_CODES: ReadonlySet<unknown> = new Set([
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/user-disabled',
  'auth/user-not-found',
]);

/**
 * Whether a login still counts. Its token is good for an hour whatever happens to the account, so this
 * asks Firebase Auth, which knows at once that the account was disabled or deleted, or its logins
 * revoked. Fails if there is no clear answer, so that nobody gets in by mistake.
 */
export async function isSessionActive({ rawToken }: Session): Promise<boolean> {
  try {
    await getAuth().verifyIdToken(rawToken, true);
    return true;
  } catch (error: unknown) {
    if (ENDED_CODES.has((error as { code?: unknown } | null)?.code)) {
      return false;
    }
    throw error;
  }
}

/** The caller's login. Every function that needs one starts with this. */
export async function requireSession({ auth }: CallableRequest): Promise<Session> {
  if (!auth || !(await isSessionActive(auth))) {
    throw new HttpsError('unauthenticated', 'Sign-in required.');
  }
  return auth;
}
