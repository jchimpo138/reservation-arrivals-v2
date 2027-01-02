import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { validateLegId, type SetPickupDeclinedResponse } from '../../shared/flight-info.schema';
import { isSubmissionRunning, readActiveTrip } from './activeTrip';
import { newActivity } from './activity';
import { ownTripRef, requireSession } from './session';
import { SITE_ORIGINS } from './siteOrigins';
import { wakeable } from './wakeable';

/**
 * Records whether a guest is making their own way to the resort. The reservation service has no
 * field for this and only accepts complete flight details, so the choice is saved here alone.
 */
export const setPickupDeclined = onCall(
  { cors: SITE_ORIGINS },
  wakeable(async (request): Promise<SetPickupDeclinedResponse> => {
    const session = await requireSession(request);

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
    const tripRef = ownTripRef(session, legCheck.legID);
    return db.runTransaction<SetPickupDeclinedResponse>(async (tx) => {
      const trip = await readActiveTrip(tx, tripRef);
      const nowMs = Date.now();
      if (isSubmissionRunning(trip, nowMs)) {
        return { outcome: 'already_in_progress' };
      }
      if (pickupDeclined !== trip.pickupDeclined) {
        const type = pickupDeclined ? 'pickup_declined' : 'pickup_requested';
        tx.update(tripRef, { pickupDeclined, pickupDeclinedAtMs: pickupDeclined ? nowMs : null });
        tx.set(...newActivity(db, trip, { type, atMs: nowMs }));
      }
      return { outcome: 'saved' };
    });
  }),
);
