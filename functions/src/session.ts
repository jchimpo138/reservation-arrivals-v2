import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type DocumentReference } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';

type Session = NonNullable<CallableRequest['auth']>;

/** Names the magic link that gave a login, by its document. firestore.rules reads it as well. */
export const LINK_CLAIM = 'link';

/**
 * Exists while an account is disabled. Firebase Auth knows that as well, but firestore.rules can only
 * look in the database.
 */
export function disabledAccountRef(uid: string): DocumentReference {
  return getFirestore().collection('disabledAccounts').doc(uid);
}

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
export async function isSessionActive({ uid, rawToken, token }: Session): Promise<boolean> {
  if (!(await isTokenActive(rawToken))) {
    return false;
  }
  const db = getFirestore();
  const linkId: unknown = token[LINK_CLAIM];
  const [disabled, link] = await db.getAll(
    disabledAccountRef(uid),
    ...(typeof linkId === 'string' ? [db.collection('magicLinks').doc(linkId)] : []),
  );
  return !disabled.exists && link?.exists !== false;
}

async function isTokenActive(rawToken: string): Promise<boolean> {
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
