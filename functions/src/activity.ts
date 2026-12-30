import {
  Timestamp,
  type DocumentData,
  type DocumentReference,
  type Firestore,
} from 'firebase-admin/firestore';
import {
  ACTIVITY_DAYS,
  type ActivityEntry,
  type InternationalTripDoc,
} from '../../shared/flight-info.schema';

export const ACTIVITY_KEPT_MS = ACTIVITY_DAYS * 24 * 60 * 60 * 1000;

/** What happened, without the trip it happened to. */
type ActivityEvent = Omit<
  ActivityEntry,
  'id' | 'createdAtMs' | 'updatedAtMs' | 'name' | 'legID' | 'confirmationNumber' | 'resortName'
>;

function readTimes(
  trip: InternationalTripDoc,
  { type, atMs }: ActivityEvent,
): Pick<ActivityEntry, 'createdAtMs' | 'updatedAtMs'> {
  switch (type) {
    case 'flight_changed':
      return { createdAtMs: trip.flightFirstConfirmedAtMs ?? null, updatedAtMs: atMs };
    case 'pickup_requested':
      return { createdAtMs: trip.pickupDeclinedAtMs ?? null, updatedAtMs: atMs };
    default:
      return { createdAtMs: atMs, updatedAtMs: null };
  }
}

/**
 * Leaves out comments, account IDs and everything else that the Activity Log doesn't show. Takes the
 * trip as it was before.
 */
export function buildActivityEntry(
  trip: InternationalTripDoc,
  event: ActivityEvent,
): ActivityEntry {
  const { name, legID, confirmationNumber, resortName } = trip;
  const id = `${legID}_${event.atMs}_${event.type}`;
  return { id, name, legID, confirmationNumber, resortName, ...event, ...readTimes(trip, event) };
}

/**
 * The document to write along with whatever happened, in the same transaction or batch, so that
 * neither is ever saved without the other.
 */
export function newActivity(
  db: Firestore,
  trip: InternationalTripDoc,
  event: ActivityEvent,
): [DocumentReference, DocumentData] {
  const { id, ...entry } = buildActivityEntry(trip, event);
  // Firestore deletes the entry after this time, which firestore.indexes.json turns on
  const expiresAt = Timestamp.fromMillis(event.atMs + ACTIVITY_KEPT_MS);
  return [db.collection('activity').doc(id), { ...entry, expiresAt }];
}
