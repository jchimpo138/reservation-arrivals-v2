import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { buildNextDemoGuestStay, DEMO_GUEST_TRIP_PATHS } from '../../shared/demo-guests';
import type { InternationalTripDoc } from '../../shared/flight-info.schema';

/** Gives every made-up guest whose arrival day is over a new stay. Returns how many there were. */
export async function moveDemoGuests(db: Firestore, now: Date): Promise<number> {
  const snaps = await db.getAll(...DEMO_GUEST_TRIP_PATHS.map((path) => db.doc(path)));
  const batch = db.batch();
  let moved = 0;
  for (const snap of snaps) {
    const next = snap.exists && buildNextDemoGuestStay(snap.data() as InternationalTripDoc, now);
    if (next) {
      batch.update(snap.ref, { ...next });
      moved += 1;
    }
  }
  if (moved > 0) {
    await batch.commit();
  }
  return moved;
}

/** Only for the demo, whose resort pages would run out of made-up guests after ten days. */
export const refreshDemoGuests = onSchedule('every 1 hours', async () => {
  await moveDemoGuests(getFirestore(), new Date());
});
