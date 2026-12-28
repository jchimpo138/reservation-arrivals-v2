import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { validateLegId, type SetPickupDeclinedResponse } from '../../shared/flight-info.schema';
import { isSubmissionRunning, readActiveTrip } from './activeTrip';

/**
 * Records whether a guest is making their own way to the resort. The reservation service has no
 * field for this and only accepts complete flight details, so the choice is saved here alone.
 */
export const setPickupDeclined = onCall(async (request): Promise<SetPickupDeclinedResponse> => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign-in required.');
  }

  const rawData =
    typeof request.data === 'object' && request.data !== null
      ? (request.data as Record<string, unknown>)
      : {};
  const legCheck = validateLegId(rawData['legID']);
  const pickupDeclined = rawData['pickupDeclined'];
  if (!legCheck.valid || typeof pickupDeclined !== 'boolean') {
    throw new HttpsError('invalid-argument', 'Invalid pickup choice.');
  }

  const db = getFirestore();
  const tripRef = db.doc(`users/${request.auth.uid}/trips/${legCheck.legID}`);
  return db.runTransaction<SetPickupDeclinedResponse>(async (tx) => {
    const trip = await readActiveTrip(tx, tripRef);
    if (isSubmissionRunning(trip, Date.now())) {
      return { outcome: 'already_in_progress' };
    }
    tx.update(tripRef, { pickupDeclined });
    return { outcome: 'saved' };
  });
});
