import { createHash } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import {
  isValidMagicLinkCode,
  type InternationalTripDoc,
  type RedeemMagicLinkResponse,
} from '../../shared/flight-info.schema';
import { isOwnSignIn, OWN_LINK_CLAIM } from './accessibleResorts';
import { isStayOver } from './activeTrip';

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

    // Uses the trip's current check-out date, so the link still fits if the stay is moved
    const tripSnap = await db.collection('users').doc(uid).collection('trips').doc(legID).get();
    if (!tripSnap.exists || isStayOver(tripSnap.data() as InternationalTripDoc)) {
      return { status: 'invalid_or_expired' };
    }

    // Server-verified caller UID check: ask before replacing someone else's session
    const callerUid = request.auth?.uid ?? null;
    if (callerUid !== null && callerUid !== uid && !confirmSwitch) {
      return { status: 'requires_switch_confirmation' };
    }

    // Anyone can hold a link, even one that an admin made for their own trip, so it only opens guest
    // pages. An owner who is already signed in keeps the pages they have
    const isOwnLink = request.auth?.uid === uid && isOwnSignIn(request.auth);

    return {
      status: 'redeemed',
      customToken: await getAuth().createCustomToken(uid, { [OWN_LINK_CLAIM]: isOwnLink }),
      legID,
    };
  }
);
