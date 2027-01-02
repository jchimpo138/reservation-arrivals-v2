import { getFirestore, type DocumentReference } from 'firebase-admin/firestore';
import type { InternationalTripDoc } from '../../shared/flight-info.schema';

interface FoundTrip {
  readonly ref: DocumentReference;
  readonly trip: InternationalTripDoc;
  /** Whose trip it is. */
  readonly uid: string;
}

/** A leg belongs to one guest. If two ever shared one, this could be the wrong account, so it's `null`. */
export async function findTrip(legID: string): Promise<FoundTrip | null> {
  const { docs } = await getFirestore()
    .collectionGroup('trips')
    .where('legID', '==', legID)
    .limit(2)
    .get();
  if (docs.length !== 1) {
    return null;
  }
  const [{ ref }] = docs;
  return { ref, trip: docs[0].data() as InternationalTripDoc, uid: ref.parent.parent!.id };
}
