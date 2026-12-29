import { createHash, randomBytes } from 'node:crypto';
import { getFirestore, Timestamp, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import {
  validateLegId,
  type CreateMagicLinkResponse,
  type InternationalTripDoc,
} from '../../shared/flight-info.schema';
import { readAccess } from './accessibleResorts';
import { isStayOver } from './activeTrip';

/**
 * The trip, if the caller may make a link to ask for its flight: an admin for any guest without a
 * confirmed one, and staff for those that their resort is waiting for. Guests are sent their links
 * and can't make any.
 */
async function readLinkableTrip(
  request: CallableRequest,
  legID: string,
): Promise<QueryDocumentSnapshot | null> {
  const { role, resorts } = await readAccess(request);
  if (role === 'guest') {
    return null;
  }
  const { docs } = await getFirestore()
    .collectionGroup('trips')
    .where('legID', '==', legID)
    .limit(2)
    .get();
  // A leg belongs to one guest. If two ever shared one, the link could open the wrong account
  if (docs.length !== 1) {
    return null;
  }
  const trip = docs[0].data() as InternationalTripDoc;
  const mayAsk =
    !trip.flightDetails &&
    !isStayOver(trip) &&
    resorts.some(({ name }) => name === trip.resortName) &&
    (role === 'admin' || !trip.pickupDeclined);
  return mayAsk ? docs[0] : null;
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
  const tripSnap = await readLinkableTrip(request, legID);
  if (!tripSnap) {
    throw new HttpsError('permission-denied', 'No matching trip found.');
  }

  const rawCode = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(rawCode, 'utf8').digest('hex');

  await getFirestore().collection('magicLinks').doc(tokenHash).set({
    uid: tripSnap.ref.parent.parent!.id,
    legID,
    createdBy: request.auth.uid,
    createdAt: Timestamp.now(),
  });

  return { code: rawCode };
});
