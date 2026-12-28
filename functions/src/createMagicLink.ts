import { createHash, randomBytes } from 'node:crypto';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  validateLegId,
  type CreateMagicLinkResponse,
} from '../../shared/flight-info.schema';

export const MAGIC_LINK_TTL_MS = 15 * 60 * 1000;

export const createMagicLink = onCall(
  async (request): Promise<CreateMagicLinkResponse> => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign-in required.');
    }

    const uid = request.auth.uid;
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

    const legID = legCheck.legID;
    const db = getFirestore();
    const tripSnap = await db
      .collection('users')
      .doc(uid)
      .collection('trips')
      .doc(legID)
      .get();

    if (!tripSnap.exists) {
      throw new HttpsError('permission-denied', 'No matching trip found.');
    }

    const rawCode = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawCode, 'utf8').digest('hex');

    const nowMs = Date.now();
    const expiresAtMs = nowMs + MAGIC_LINK_TTL_MS;

    await db.collection('magicLinks').doc(tokenHash).set({
      uid,
      legID,
      createdAt: Timestamp.fromMillis(nowMs),
      expiresAt: Timestamp.fromMillis(expiresAtMs),
      used: false,
    });

    return {
      code: rawCode,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }
);
