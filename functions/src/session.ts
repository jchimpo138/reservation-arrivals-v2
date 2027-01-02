import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type DocumentReference } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { LINK_CLAIM, type LinkClaim } from '../../shared/flight-info.schema';

type Session = NonNullable<CallableRequest['auth']>;

/** Marks the login token of a magic link that its owner opened while they were already signed in. */
export const OWN_LINK_CLAIM = 'ownLink';

function readLinkClaim({ token }: Session): LinkClaim | undefined {
  return token[LINK_CLAIM] as LinkClaim | undefined;
}

/** Whether a magic link gave this login, and not the account's owner by signing in. */
export function isFromLink(session: Session): boolean {
  return readLinkClaim(session) !== undefined;
}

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
export async function isSessionActive(session: Session): Promise<boolean> {
  if (!(await isTokenActive(session.rawToken))) {
    return false;
  }
  const claim = readLinkClaim(session);
  if (!claim && session.token[OWN_LINK_CLAIM] === false) {
    return false; // From before each link was tied to its trip. Opening the link again helps
  }
  const db = getFirestore();
  const [disabled, link] = await db.getAll(
    disabledAccountRef(session.uid),
    ...(claim ? [db.collection('magicLinks').doc(claim.id)] : []),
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

/** One of the caller's own trips. A login from a magic link only has the one that the link is for. */
export function ownTripRef(session: Session, legID: string): DocumentReference {
  const claim = readLinkClaim(session);
  if (claim && claim.legID !== legID) {
    throw new HttpsError('permission-denied', 'No matching active international trip.');
  }
  return getFirestore().doc(`users/${session.uid}/trips/${legID}`);
}

/** The caller's login. Every function that needs one starts with this. */
export async function requireSession({ auth }: CallableRequest): Promise<Session> {
  if (!auth || !(await isSessionActive(auth))) {
    throw new HttpsError('unauthenticated', 'Sign-in required.');
  }
  return auth;
}
