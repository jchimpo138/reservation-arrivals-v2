import { getFirestore } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import type {
  ActivityEntry,
  GetActivityResponse,
  InternationalTripDoc,
} from '../../shared/flight-info.schema';
import { requireReviewer } from './accessibleResorts';
import { ACTIVITY_KEPT_MS, buildActivityEntry } from './activity';
import { wakeable } from './wakeable';

export const MAX_ACTIVITY_ENTRIES = 200;

/** When a flight was first confirmed and last changed, going by the trip. */
function readFlight(trip: InternationalTripDoc): ActivityEntry[] {
  const {
    flightDetails,
    flightConfirmationNumber,
    flightFirstConfirmedAtMs: firstMs,
    flightLastUpdatedAtMs: lastMs,
  } = trip;
  if (!flightDetails || !firstMs || !lastMs) {
    return [];
  }
  const current = {
    atMs: lastMs,
    flightNumber: flightDetails.flightNumber,
    ...(flightConfirmationNumber ? { flightConfirmationNumber } : {}),
  };
  return firstMs === lastMs
    ? [buildActivityEntry(trip, { type: 'flight_confirmed', ...current })]
    : [
        buildActivityEntry(trip, { type: 'flight_confirmed', atMs: firstMs }),
        buildActivityEntry(trip, { type: 'flight_changed', ...current }),
      ];
}

/**
 * What a trip itself says about its flight and pickup. Covers what happened before there was a log,
 * and the made-up guests. Otherwise these are the same entries, with the same IDs.
 */
function readFromTrip(trip: InternationalTripDoc): ActivityEntry[] {
  const { pickupDeclined, pickupDeclinedAtMs } = trip;
  return pickupDeclined && pickupDeclinedAtMs
    ? [
        ...readFlight(trip),
        buildActivityEntry(trip, { type: 'pickup_declined', atMs: pickupDeclinedAtMs }),
      ]
    : readFlight(trip);
}

/** Newest first. Logged entries replace those from a trip, because they can say more. */
export function mergeActivity(
  logged: readonly ActivityEntry[],
  trips: readonly InternationalTripDoc[],
  sinceMs: number,
): ActivityEntry[] {
  const entries = new Map(
    [...trips.flatMap(readFromTrip), ...logged].map((entry) => [entry.id, entry]),
  );
  return [...entries.values()]
    .filter(({ atMs }) => atMs > sinceMs)
    .sort((a, b) => b.atMs - a.atMs)
    .slice(0, MAX_ACTIVITY_ENTRIES);
}

/** What happened lately to every guest's trips, for the Admin page. */
export const getActivity = onCall(
  wakeable(async (request): Promise<GetActivityResponse> => {
    await requireReviewer(request);

    const db = getFirestore();
    const sinceMs = Date.now() - ACTIVITY_KEPT_MS;
    const [activitySnap, tripsSnap] = await Promise.all([
      db
        .collection('activity')
        .where('atMs', '>', sinceMs)
        .orderBy('atMs', 'desc')
        .limit(MAX_ACTIVITY_ENTRIES)
        .get(),
      db.collectionGroup('trips').get(),
    ]);
    const logged = activitySnap.docs.map((doc) => {
      const { expiresAt, ...entry } = doc.data();
      return { id: doc.id, ...entry } as ActivityEntry;
    });
    const trips = tripsSnap.docs.map((doc) => doc.data() as InternationalTripDoc);
    return { entries: mergeActivity(logged, trips, sinceMs) };
  }),
);
