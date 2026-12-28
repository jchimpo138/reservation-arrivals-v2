import { createHash } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import {
  addDaysToIsoDate,
  getUtcMinus12hToday,
  isValidMagicLinkCode,
  MAGIC_LINK_DAYS_AFTER_CHECK_IN,
  type InternationalTripDoc,
  type RedeemMagicLinkResponse,
} from '../../shared/flight-info.schema';

interface MagicLinkDoc {
  uid: string;
  legID: string;
}

export const redeemMagicLink = onCall(
  async (request): Promise<RedeemMagicLinkResponse> => {
    const rawData =
      typeof request.data === 'object' && request.data !== null
        ? (request.data as Record<string, unknown>)
        : {};

    const code = rawData['code'];
    const confirmSwitch = rawData['confirmSwitch'] === true;

    if (!isValidMagicLinkCode(code)) {
      return { status: 'invalid_or_expired' };
    }

    const tokenHash = createHash('sha256').update(code, 'utf8').digest('hex');
    const db = getFirestore();
    const linkSnap = await db.collection('magicLinks').doc(tokenHash).get();
    if (!linkSnap.exists) {
      return { status: 'invalid_or_expired' };
    }
    const { uid, legID } = linkSnap.data() as MagicLinkDoc;

    // Uses the trip's current check-in date, so the link still fits if the stay is moved
    const tripSnap = await db.collection('users').doc(uid).collection('trips').doc(legID).get();
    if (!tripSnap.exists) {
      return { status: 'invalid_or_expired' };
    }
    const { arrivalDate } = tripSnap.data() as InternationalTripDoc;
    if (getUtcMinus12hToday() > addDaysToIsoDate(arrivalDate, MAGIC_LINK_DAYS_AFTER_CHECK_IN)) {
      return { status: 'invalid_or_expired' };
    }

    // Server-verified caller UID check: ask before replacing someone else's session
    const callerUid = request.auth?.uid ?? null;
    if (callerUid !== null && callerUid !== uid && !confirmSwitch) {
      return { status: 'requires_switch_confirmation' };
    }

    return {
      status: 'redeemed',
      customToken: await getAuth().createCustomToken(uid),
      legID,
    };
  }
);
