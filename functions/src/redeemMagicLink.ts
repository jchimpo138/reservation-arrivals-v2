import { createHash } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import {
  isValidMagicLinkCode,
  LINK_CLAIM,
  type InternationalTripDoc,
  type LinkClaim,
  type RedeemMagicLinkResponse,
} from '../../shared/flight-info.schema';
import { isGoogleSignIn } from './accessibleResorts';
import { isStayOver } from './activeTrip';
import { newActivity } from './activity';
import { disabledAccountRef, isFromLink, isSessionActive, OWN_LINK_CLAIM } from './session';
import { SITE_ORIGINS } from './siteOrigins';

interface MagicLinkDoc {
  uid: string;
  legID: string;
}

export const redeemMagicLink = onCall(
  { cors: SITE_ORIGINS },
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
    const [tripSnap, disabledSnap] = await db.getAll(
      db.collection('users').doc(uid).collection('trips').doc(legID),
      disabledAccountRef(uid),
    );
    const trip = tripSnap.data() as InternationalTripDoc | undefined;
    if (!trip || isStayOver(trip) || disabledSnap.exists) {
      return { status: 'invalid_or_expired' };
    }

    // Server-verified caller UID check: ask before replacing someone else's session
    const callerUid = request.auth?.uid ?? null;
    if (callerUid !== null && callerUid !== uid && !confirmSwitch) {
      return { status: 'requires_switch_confirmation' };
    }

    // Anyone can hold a link, even one that an admin made for their own trip, so it only opens that
    // trip. An owner who is already signed in keeps everything they have
    const { auth } = request;
    const isOwner = auth?.uid === uid && !isFromLink(auth) && (await isSessionActive(auth));
    const ownerClaims = isOwner && isGoogleSignIn(auth) ? { [OWN_LINK_CLAIM]: true } : {};

    // Cancelling the link also ends the logins it gave, but not one that the owner had already
    const claim: LinkClaim = { id: tokenHash, legID };
    const customToken = await getAuth().createCustomToken(
      uid,
      isOwner ? ownerClaims : { [LINK_CLAIM]: claim },
    );

    // The guest gets in even if this can't be logged
    const [entryRef, entry] = newActivity(db, trip, { type: 'link_opened', atMs: Date.now() });
    await entryRef.set(entry).catch(() => undefined);

    return { status: 'redeemed', customToken, legID };
  },
);
