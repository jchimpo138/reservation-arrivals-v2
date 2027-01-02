import { FieldValue, getFirestore, type Timestamp } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import {
  resolveClientLocalDate,
  type EnsureReviewerTripsResponse,
} from '../../shared/flight-info.schema';
import { buildSeedTrips } from '../../shared/trip-fixtures';
import { hashEmail } from './emailHash';
import { isFromLink, requireSession } from './session';
import { SITE_ORIGINS } from './siteOrigins';
import { createVisitorTrip } from './visitorTrip';
import { wakeable } from './wakeable';

interface ReviewerClaimDoc {
  claimedUid: string | null;
  claimedAt: Timestamp | null;
  guestNumber: number;
  seededAt?: Timestamp;
}

/**
 * Creates the demo trips of an account that has none coming up: all six for a reviewer at their
 * first sign-in, none for resort staff, and one for any other visitor. None for a magic link either,
 * as that only opens the trip it was made for.
 */
export const ensureReviewerTrips = onCall(
  { cors: SITE_ORIGINS },
  wakeable(async (request): Promise<EnsureReviewerTripsResponse> => {
    const session = await requireSession(request);
    const { uid, token } = session;
    const rawEmail = token.email;
    const emailVerified = token.email_verified === true;

    if (
      isFromLink(session) ||
      typeof rawEmail !== 'string' ||
      rawEmail.trim().length === 0 ||
      !emailVerified
    ) {
      return { provisioned: false };
    }

    const rawData =
      typeof request.data === 'object' && request.data !== null
        ? (request.data as Record<string, unknown>)
        : {};

    const now = new Date();
    const baseIsoDate = resolveClientLocalDate(rawData['clientLocalDate'], now);
    const emailHash = hashEmail(rawEmail);
    const { name } = token;

    const db = getFirestore();
    const claimRef = db.collection('reviewerClaims').doc(emailHash);
    const staffRef = db.collection('resortStaff').doc(emailHash);
    const userRef = db.collection('users').doc(uid);

    const provisioned = await db.runTransaction<boolean>(async (tx) => {
      const [claimSnap, staffSnap] = await tx.getAll(claimRef, staffRef);
      if (!claimSnap.exists) {
        return staffSnap.exists
          ? false
          : createVisitorTrip(tx, { userRef, emailHash, name, today: baseIsoDate });
      }

      const claim = claimSnap.data() as ReviewerClaimDoc;
      if (claim.claimedUid !== null && claim.claimedUid !== undefined && claim.claimedUid !== uid) {
        return false;
      }

      const userSnap = await tx.get(userRef);
      const existingTripsSnap = await tx.get(userRef.collection('trips').limit(1));

      if (claim.claimedUid !== uid) {
        tx.update(claimRef, {
          claimedUid: uid,
          claimedAt: claim.claimedAt ?? FieldValue.serverTimestamp(),
        });
      }

      if (!userSnap.exists) {
        tx.set(userRef, { seededAt: FieldValue.serverTimestamp() }, { merge: true });
      }

      if (!existingTripsSnap.empty) {
        return false;
      }

      const seedTrips = buildSeedTrips(baseIsoDate, now.getTime(), claim.guestNumber);
      for (const trip of seedTrips) {
        tx.set(userRef.collection('trips').doc(trip.legID), trip);
      }

      return true;
    });

    return { provisioned };
  }),
);
