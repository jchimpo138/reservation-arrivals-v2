import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type { AccountRole } from '../../shared/flight-info.schema';
import { RESORTS } from '../../shared/resorts';
import { hashEmail } from './emailHash';

interface Access {
  readonly role: AccountRole;
  /** Whose arrivals the caller may see: all for an admin, their own for staff, none for a guest. */
  readonly resorts: ReadonlyArray<(typeof RESORTS)[number]>;
}

const GUEST: Access = { role: 'guest', resorts: [] };

/** Marks the login token of a magic link that was opened by the person whose trip it is. */
export const OWN_LINK_CLAIM = 'ownLink';

/**
 * Whether the account's owner signed in: with Google, or through a magic link that they made for
 * themselves. Any other link may be in the hands of whoever made it, so it only opens guest pages.
 */
export function isOwnSignIn({ token }: NonNullable<CallableRequest['auth']>): boolean {
  return token.firebase.sign_in_provider === 'google.com' || token[OWN_LINK_CLAIM] === true;
}

/**
 * What the caller may see besides their own trips. Everyone is a guest unless their email is on the
 * list of reviewers, who are the admins of this demo, or of a resort's staff. Staff need Google
 * sign-in, because a guest's magic link must never open other guests' arrivals. A reviewer's own link
 * does, so that they never lose any pages.
 */
export async function readAccess({ auth }: CallableRequest): Promise<Access> {
  if (!auth) {
    throw new HttpsError('unauthenticated', 'Sign-in required.');
  }
  const { email, email_verified: emailVerified, firebase } = auth.token;
  if (!email || emailVerified !== true) {
    return GUEST;
  }

  const db = getFirestore();
  const id = hashEmail(email);
  const [reviewer, staff] = await db.getAll(
    db.collection('reviewerClaims').doc(id),
    db.collection('resortStaff').doc(id)
  );
  if (reviewer.exists && isOwnSignIn(auth)) {
    return { role: 'admin', resorts: RESORTS };
  }
  const resort = RESORTS.find(({ name }) => name === staff.data()?.['resortName']);
  return resort && firebase.sign_in_provider === 'google.com'
    ? { role: 'resort', resorts: [resort] }
    : GUEST;
}

/** Refuses everyone but reviewers, the only ones who may see all reservations. */
export async function requireReviewer(request: CallableRequest): Promise<void> {
  if ((await readAccess(request)).role !== 'admin') {
    throw new HttpsError('permission-denied', 'This account has no access to all reservations.');
  }
}
