import { createHash } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import {
  isValidMagicLinkCode,
  type RedeemMagicLinkResponse,
} from '../../shared/flight-info.schema';

interface MagicLinkDoc {
  uid: string;
  legID: string;
  createdAt: Timestamp | string | number;
  expiresAt: Timestamp | string | number;
  used: boolean;
  usedAt?: Timestamp;
}

function toEpochMillis(value: unknown): number {
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    return Date.parse(value);
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toMillis' in value &&
    typeof (value as { toMillis: unknown }).toMillis === 'function'
  ) {
    return (value as Timestamp).toMillis();
  }
  return Number.NaN;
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
    const linkRef = db.collection('magicLinks').doc(tokenHash);

    const preSnap = await linkRef.get();
    if (!preSnap.exists) {
      return { status: 'invalid_or_expired' };
    }

    const preDoc = preSnap.data() as MagicLinkDoc;
    const nowMs = Date.now();
    const expiresAtMs = toEpochMillis(preDoc.expiresAt);

    if (
      typeof preDoc.uid !== 'string' ||
      preDoc.uid.length === 0 ||
      typeof preDoc.legID !== 'string' ||
      preDoc.legID.length === 0 ||
      !Number.isFinite(expiresAtMs) ||
      expiresAtMs <= nowMs
    ) {
      return { status: 'invalid_or_expired' };
    }

    if (preDoc.used === true) {
      return { status: 'already_used' };
    }

    // Server-verified caller UID check: never consume the link if caller needs switch confirmation
    const callerUid = request.auth?.uid ?? null;
    if (callerUid !== null && callerUid !== preDoc.uid && !confirmSwitch) {
      return { status: 'requires_switch_confirmation' };
    }

    // Mint custom token BEFORE marking used so IAM/signing errors never burn a single-use link
    const customToken = await getAuth().createCustomToken(preDoc.uid);

    return db.runTransaction<RedeemMagicLinkResponse>(async (tx) => {
      const freshSnap = await tx.get(linkRef);
      if (!freshSnap.exists) {
        return { status: 'invalid_or_expired' };
      }

      const freshDoc = freshSnap.data() as MagicLinkDoc;
      const txNowMs = Date.now();
      const freshExpiresMs = toEpochMillis(freshDoc.expiresAt);

      if (!Number.isFinite(freshExpiresMs) || freshExpiresMs <= txNowMs) {
        return { status: 'invalid_or_expired' };
      }

      if (freshDoc.used === true) {
        return { status: 'already_used' };
      }

      tx.update(linkRef, {
        used: true,
        usedAt: Timestamp.fromMillis(txNowMs),
      });

      return {
        status: 'redeemed',
        customToken,
        legID: freshDoc.legID,
      };
    });
  }
);
