import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { RESORTS } from '../../shared/resorts';
import { hashEmail } from './emailHash';

interface Access {
  readonly isReviewer: boolean;
  /** The resort the caller works for, if any. */
  readonly staffResortName: string | null;
}

/**
 * What the caller may see besides their own trips. Staff need Google sign-in, because a guest's magic
 * link must never open other guests' arrivals. A reviewer's own link does, so that they never lose
 * any pages.
 */
async function readAccess({ auth }: CallableRequest): Promise<Access> {
  if (!auth) {
    throw new HttpsError('unauthenticated', 'Sign-in required.');
  }
  const { email, email_verified: emailVerified, firebase } = auth.token;
  if (!email || emailVerified !== true) {
    return { isReviewer: false, staffResortName: null };
  }

  const db = getFirestore();
  const id = hashEmail(email);
  const [reviewer, staff] = await db.getAll(
    db.collection('reviewerClaims').doc(id),
    db.collection('resortStaff').doc(id)
  );
  return {
    isReviewer: reviewer.exists,
    staffResortName:
      firebase.sign_in_provider === 'google.com' ? (staff.data()?.['resortName'] ?? null) : null,
  };
}

/**
 * The resorts whose arrivals the caller may see: all of them for a reviewer, who is trying out the
 * demo, and their own for resort staff.
 */
export async function readAccessibleResorts(
  request: CallableRequest
): Promise<ReadonlyArray<(typeof RESORTS)[number]>> {
  const { isReviewer, staffResortName } = await readAccess(request);
  return isReviewer ? RESORTS : RESORTS.filter(({ name }) => name === staffResortName);
}

/** Refuses everyone but reviewers, the only ones who may see all reservations. */
export async function requireReviewer(request: CallableRequest): Promise<void> {
  if (!(await readAccess(request)).isReviewer) {
    throw new HttpsError('permission-denied', 'This account has no access to all reservations.');
  }
}
