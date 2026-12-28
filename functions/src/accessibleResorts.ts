import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { RESORTS } from '../../shared/resorts';
import { hashEmail } from './emailHash';

/**
 * The resorts whose arrivals the caller may see: all of them for a reviewer, who is trying out the
 * demo, and their own for resort staff. Staff need Google sign-in, because a guest's magic link must
 * never open other guests' arrivals. A reviewer's own link does, so that they never lose any pages.
 */
export async function readAccessibleResorts({
  auth,
}: CallableRequest): Promise<ReadonlyArray<(typeof RESORTS)[number]>> {
  if (!auth) {
    throw new HttpsError('unauthenticated', 'Sign-in required.');
  }
  const { email, email_verified: emailVerified, firebase } = auth.token;
  if (!email || emailVerified !== true) {
    return [];
  }

  const db = getFirestore();
  const id = hashEmail(email);
  const [reviewer, staff] = await db.getAll(
    db.collection('reviewerClaims').doc(id),
    db.collection('resortStaff').doc(id)
  );
  if (reviewer.exists) {
    return RESORTS;
  }
  return firebase.sign_in_provider === 'google.com'
    ? RESORTS.filter(({ name }) => name === staff.data()?.['resortName'])
    : [];
}
