import { createHash, randomBytes } from 'node:crypto';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  validateLegId,
  type CreateMagicLinkResponse,
  type InternationalTripDoc,
} from '../../shared/flight-info.schema';
import { readAccess, type Access } from './accessibleResorts';
import { isStayOver } from './activeTrip';
import { newActivity } from './activity';
import { findTrip } from './findTrip';
import { disabledAccountRef } from './session';
import { SITE_ORIGINS } from './siteOrigins';
import { wakeable } from './wakeable';

interface LinkableTrip {
  readonly uid: string;
  readonly trip: InternationalTripDoc;
  readonly createdBy: 'admin' | 'resort';
}

/**
 * The trip, if the caller may make a link to ask for its flight: an admin for any guest without a
 * confirmed one, and staff for those that their resort is waiting for. Guests are sent their links
 * and can't make any. A disabled account couldn't open it.
 */
async function readLinkableTrip(
  { role, resorts }: Access,
  legID: string,
): Promise<LinkableTrip | null> {
  if (role === 'guest') {
    return null;
  }
  const found = await findTrip(legID);
  if (!found || (await disabledAccountRef(found.uid).get()).exists) {
    return null;
  }
  const { trip, uid } = found;
  const mayAsk =
    !trip.flightDetails &&
    !isStayOver(trip) &&
    resorts.some(({ name }) => name === trip.resortName) &&
    (role === 'admin' || !trip.pickupDeclined);
  return mayAsk ? { uid, trip, createdBy: role } : null;
}

export const createMagicLink = onCall(
  { cors: SITE_ORIGINS },
  wakeable(async (request): Promise<CreateMagicLinkResponse> => {
    const access = await readAccess(request);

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
    const linkable = await readLinkableTrip(access, legID);
    if (!linkable) {
      throw new HttpsError('permission-denied', 'No matching trip found.');
    }

    const rawCode = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawCode, 'utf8').digest('hex');

    const { uid, trip, createdBy } = linkable;
    const db = getFirestore();
    const createdAt = Timestamp.now();
    await db
      .batch()
      .set(db.collection('magicLinks').doc(tokenHash), {
        uid,
        legID,
        createdBy: access.uid,
        createdAt,
      })
      .set(
        ...newActivity(db, trip, { type: 'link_created', atMs: createdAt.toMillis(), createdBy }),
      )
      .commit();

    return { code: rawCode };
  }),
);
