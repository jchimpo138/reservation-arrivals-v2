import { createHash } from 'node:crypto';
import { FieldValue, getFirestore, type Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  resolveReviewerSeedBaseDate,
  type EnsureReviewerTripsResponse,
} from '../../shared/flight-info.schema';
import { buildSeedTrips } from '../../shared/trip-fixtures';

interface ReviewerClaimDoc {
  claimedUid: string | null;
  claimedAt: Timestamp | null;
  seededAt?: Timestamp;
}

export const ensureReviewerTrips = onCall(
  async (request): Promise<EnsureReviewerTripsResponse> => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign-in required.');
    }

    const uid = request.auth.uid;
    const rawEmail = request.auth.token.email;
    const emailVerified = request.auth.token.email_verified === true;

    if (typeof rawEmail !== 'string' || rawEmail.trim().length === 0 || !emailVerified) {
      return { provisioned: false };
    }

    const rawData =
      typeof request.data === 'object' && request.data !== null
        ? (request.data as Record<string, unknown>)
        : {};

    const normalizedEmail = rawEmail.trim().toLowerCase();
    const emailHash = createHash('sha256').update(normalizedEmail, 'utf8').digest('hex');

    const db = getFirestore();
    const claimRef = db.collection('reviewerClaims').doc(emailHash);
    const userRef = db.collection('users').doc(uid);

    const provisioned = await db.runTransaction<boolean>(async (tx) => {
      const claimSnap = await tx.get(claimRef);
      if (!claimSnap.exists) {
        return false;
      }

      const claim = claimSnap.data() as ReviewerClaimDoc;
      if (
        claim.claimedUid !== null &&
        claim.claimedUid !== undefined &&
        claim.claimedUid !== uid
      ) {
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

      const now = new Date();
      const baseIsoDate = resolveReviewerSeedBaseDate(rawData['clientLocalDate'], now);
      const seedTrips = buildSeedTrips(baseIsoDate, now.toISOString());
      for (const trip of seedTrips) {
        tx.set(userRef.collection('trips').doc(trip.legID), trip);
      }

      return true;
    });

    return { provisioned };
  }
);
