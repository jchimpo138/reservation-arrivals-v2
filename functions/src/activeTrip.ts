import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import {
  getUtcMinus12hToday,
  PENDING_LOCK_STALE_MS,
  type InternationalTripDoc,
} from '../../shared/flight-info.schema';

/** Whether check-out day has passed everywhere, so that no guest is cut off early. */
export function isStayOver({ departureDate }: InternationalTripDoc): boolean {
  return departureDate < getUtcMinus12hToday();
}

/** Reads a trip that its guest may still change, and refuses one that is missing or over. */
export async function readActiveTrip(
  tx: Transaction,
  tripRef: DocumentReference,
): Promise<InternationalTripDoc> {
  const trip = (await tx.get(tripRef)).data() as InternationalTripDoc | undefined;
  if (
    !trip ||
    trip.category !== 'international' ||
    trip.reservationStatus !== 'Confirmed' ||
    typeof trip.departureDate !== 'string' ||
    isStayOver(trip)
  ) {
    throw new HttpsError('permission-denied', 'No matching active international trip.');
  }
  return trip;
}

/** Whether flight details are being sent right now. A lock older than 45 seconds no longer counts. */
export function isSubmissionRunning(trip: InternationalTripDoc, nowMs: number): boolean {
  const startedMs =
    typeof trip.pendingStartedAt === 'string' ? Date.parse(trip.pendingStartedAt) : Number.NaN;
  return (
    trip.submissionStatus === 'pending' &&
    Number.isFinite(startedMs) &&
    nowMs - startedMs < PENDING_LOCK_STALE_MS
  );
}
