import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type { AccountRole } from '../../shared/flight-info.schema';
import { RESORTS } from '../../shared/resorts';
import { hashEmail } from './emailHash';
import { requireSession } from './session';

export interface Access {
  readonly uid: string;
  readonly role: AccountRole;
  /** Whose arrivals the caller may see: all for an admin, their own for staff, none for a guest. */
  readonly resorts: ReadonlyArray<(typeof RESORTS)[number]>;
}

/** Marks the login token of a magic link that its owner opened while they were already signed in. */
export const OWN_LINK_CLAIM = 'ownLink';

/**
 * Whether the account's owner signed in: with Google, or through a magic link that they opened while
 * signed in that way. Any other link may be in someone else's hands, so it only opens guest pages.
 */
export function isOwnSignIn({ token }: NonNullable<CallableRequest['auth']>): boolean {
  return token.firebase.sign_in_provider === 'google.com' || token[OWN_LINK_CLAIM] === true;
}

/**
 * What the caller may see besides their own trips. Everyone is a guest unless their email is on the
 * list of reviewers, who are the admins of this demo, or of a resort's staff. Staff need Google
 * sign-in, because a guest's magic link must never open other guests' arrivals. A reviewer who opens
 * a link to their own trip while signed in keeps every page.
 */
export async function readAccess(request: CallableRequest): Promise<Access> {
  const auth = await requireSession(request);
  const { uid } = auth;
  const { email, email_verified: emailVerified, firebase } = auth.token;
  const guest: Access = { uid, role: 'guest', resorts: [] };
  if (!email || emailVerified !== true) {
    return guest;
  }

  const db = getFirestore();
  const id = hashEmail(email);
  const [reviewer, staff] = await db.getAll(
    db.collection('reviewerClaims').doc(id),
    db.collection('resortStaff').doc(id),
  );
  if (reviewer.exists && isOwnSignIn(auth)) {
    return { uid, role: 'admin', resorts: RESORTS };
  }
  const resort = RESORTS.find(({ name }) => name === staff.data()?.['resortName']);
  return resort && firebase.sign_in_provider === 'google.com'
    ? { uid, role: 'resort', resorts: [resort] }
    : guest;
}

/** Refuses everyone but reviewers, the only ones who may see all reservations. */
export async function requireReviewer(request: CallableRequest): Promise<Access> {
  const access = await readAccess(request);
  if (access.role !== 'admin') {
    throw new HttpsError('permission-denied', 'This account has no access to all reservations.');
  }
  return access;
}
