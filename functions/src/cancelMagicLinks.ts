import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  validateLegId,
  type CancelMagicLinksResponse,
  type InternationalTripDoc,
} from '../../shared/flight-info.schema';
import { requireReviewer } from './accessibleResorts';
import { newActivity } from './activity';
import { SITE_ORIGINS } from './siteOrigins';
import { wakeable } from './wakeable';

/**
 * Deletes every link that was made for a trip, which also ends the logins that they gave. Unlike for
 * making one, the flight can be confirmed already or the stay be over, as those logins last longer.
 */
export const cancelMagicLinks = onCall(
  { cors: SITE_ORIGINS },
  wakeable(async (request): Promise<CancelMagicLinksResponse> => {
    await requireReviewer(request);
    const legCheck = validateLegId((request.data as { legID?: unknown } | null)?.legID);
    if (!legCheck.valid) {
      throw new HttpsError('invalid-argument', legCheck.error);
    }

    const { legID } = legCheck;
    const db = getFirestore();
    const { docs: links } = await db.collection('magicLinks').where('legID', '==', legID).get();
    if (links.length === 0) {
      return { cancelled: 0 };
    }

    const batch = db.batch();
    for (const { ref } of links) {
      batch.delete(ref);
    }
    const { uid } = links[0].data() as { uid: string };
    const tripSnap = await db.doc(`users/${uid}/trips/${legID}`).get();
    if (tripSnap.exists) {
      const trip = tripSnap.data() as InternationalTripDoc;
      batch.set(...newActivity(db, trip, { type: 'links_cancelled', atMs: Date.now() }));
    }
    await batch.commit();
    return { cancelled: links.length };
  }),
);
