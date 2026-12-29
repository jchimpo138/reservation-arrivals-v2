import { createHash, randomBytes } from 'node:crypto';
import { getFirestore, Timestamp, type DocumentSnapshot } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { DEMO_GUEST_TRIP_PATHS } from '../../shared/demo-guests';
import {
  validateLegId,
  type CreateMagicLinkResponse,
  type InternationalTripDoc,
} from '../../shared/flight-info.schema';
import { requireReviewer } from './accessibleResorts';
import { isStayOver } from './activeTrip';

/**
 * The caller's own trip or, for a reviewer on the Admin page, a made-up guest's. Never another
 * reviewer's, because a link opens the whole account, with that person's real name and email.
 */
async function readLinkableTrip(
  request: CallableRequest,
  uid: string,
  legID: string,
): Promise<DocumentSnapshot> {
  const db = getFirestore();
  const ownTrip = await db.doc(`users/${uid}/trips/${legID}`).get();
  const demoGuestPath = DEMO_GUEST_TRIP_PATHS.find((path) => path.endsWith(`/trips/${legID}`));
  if (ownTrip.exists || !demoGuestPath) {
    return ownTrip;
  }
  await requireReviewer(request);
  return db.doc(demoGuestPath).get();
}

export const createMagicLink = onCall(async (request): Promise<CreateMagicLinkResponse> => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign-in required.');
  }

  const rawData =
    typeof request.data === 'object' && request.data !== null
      ? (request.data as Record<string, unknown>)
      : {};

  const legCheck = validateLegId(rawData['legID']);
  if (!legCheck.valid) {
    throw new HttpsError('invalid-argument', 'Invalid trip identifier.', {
      fieldErrors: { legID: legCheck.error },
    });
  }

  const { legID } = legCheck;
  const tripSnap = await readLinkableTrip(request, request.auth.uid, legID);
  if (!tripSnap.exists || isStayOver(tripSnap.data() as InternationalTripDoc)) {
    throw new HttpsError('permission-denied', 'No matching trip found.');
  }

  const rawCode = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(rawCode, 'utf8').digest('hex');

  await getFirestore().collection('magicLinks').doc(tokenHash).set({
    uid: tripSnap.ref.parent.parent!.id,
    legID,
    createdAt: Timestamp.now(),
  });

  return { code: rawCode };
});
