import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';

type Session = NonNullable<CallableRequest['auth']>;

/** Names the magic link that gave a login, by its document. firestore.rules reads it as well. */
export const LINK_CLAIM = 'link';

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
 * revoked. One that came from a magic link ends with that link. Fails if there is no clear answer, so
 * that nobody gets in by mistake.
 */
export async function isSessionActive({ rawToken, token }: Session): Promise<boolean> {
  const answers = await Promise.all([isAccountActive(rawToken), isLinkActive(token[LINK_CLAIM])]);
  return answers.every(Boolean);
}

async function isLinkActive(linkId: unknown): Promise<boolean> {
  return (
    typeof linkId !== 'string' ||
    (await getFirestore().collection('magicLinks').doc(linkId).get()).exists
  );
}

async function isAccountActive(rawToken: string): Promise<boolean> {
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
