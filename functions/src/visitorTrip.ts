import { FieldValue, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import type { InternationalTripDoc } from '../../shared/flight-info.schema';
import { buildVisitorTrip } from '../../shared/trip-fixtures';

const NAME_MAX_LENGTH = 100;

interface Visitor {
  readonly userRef: DocumentReference;
  readonly emailHash: string;
  /** From their Google account. */
  readonly name: unknown;
  readonly today: string;
}

/**
 * Gives someone who is on no list a trip of their own, so that anyone can try the demo as a guest.
 * They get another one once that stay is over. Returns whether a trip was created.
 */
export async function createVisitorTrip(
  tx: Transaction,
  { userRef, emailHash, name, today }: Visitor,
): Promise<boolean> {
  const tripsRef = userRef.collection('trips');
  const counterRef = userRef.firestore.doc('counters/visitorTrips');
  const [userSnap, counterSnap] = await tx.getAll(userRef, counterRef);
  const [lastTrip] = (await tx.get(tripsRef.orderBy('departureDate', 'desc').limit(1))).docs;

  if (lastTrip) {
    if ((lastTrip.data() as InternationalTripDoc).departureDate >= today) {
      return false;
    }
  } else if (userSnap.exists) {
    return false; // Set up without trips on purpose, to show the page for that
  }

  const visitorNumber = ((counterSnap.data()?.['last'] as number | undefined) ?? 0) + 1;
  const googleName = typeof name === 'string' ? name.trim().slice(0, NAME_MAX_LENGTH) : '';
  const trip = buildVisitorTrip(today, googleName || 'Demo Guest', visitorNumber);

  tx.set(counterRef, { last: visitorNumber });
  tx.set(userRef, { seededAt: FieldValue.serverTimestamp(), emailHash });
  tx.set(tripsRef.doc(trip.legID), trip);
  return true;
}
