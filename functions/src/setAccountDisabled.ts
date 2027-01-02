import { getAuth, type UserRecord } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { validateLegId, type SetAccountDisabledResponse } from '../../shared/flight-info.schema';
import { requireReviewer } from './accessibleResorts';
import { newActivity } from './activity';
import { hashEmail } from './emailHash';
import { findTrip } from './findTrip';
import { disabledAccountRef } from './session';
import { SITE_ORIGINS } from './siteOrigins';
import { wakeable } from './wakeable';

/** `null` for a guest who never signed in, such as most of the made-up ones. */
async function findUser(uid: string): Promise<UserRecord | null> {
  try {
    return await getAuth().getUser(uid);
  } catch (error: unknown) {
    if ((error as { code?: unknown } | null)?.code === 'auth/user-not-found') {
      return null;
    }
    throw error;
  }
}

/** By their trips, and by their email if they were put on the list of reviewers only after that. */
async function isReviewer(uid: string, email: string | undefined): Promise<boolean> {
  const reviewers = getFirestore().collection('reviewerClaims');
  const [claimed, listed] = await Promise.all([
    reviewers.where('claimedUid', '==', uid).limit(1).get(),
    email ? reviewers.doc(hashEmail(email)).get() : null,
  ]);
  return !claimed.empty || listed?.exists === true;
}

/**
 * Shuts the account that has a trip out of the site, or lets it back in. Its trips stay as they are.
 * Only for admins, and never for the account of one, as they could lock out each other or themselves.
 */
export const setAccountDisabled = onCall(
  { cors: SITE_ORIGINS },
  wakeable(async (request): Promise<SetAccountDisabledResponse> => {
    const { uid: disabledBy } = await requireReviewer(request);
    const data = request.data as { legID?: unknown; disabled?: unknown } | null;
    const legCheck = validateLegId(data?.legID);
    const disabled = data?.disabled;
    if (!legCheck.valid || typeof disabled !== 'boolean') {
      throw new HttpsError('invalid-argument', 'Invalid account choice.');
    }

    const found = await findTrip(legCheck.legID);
    if (!found) {
      throw new HttpsError('permission-denied', 'No matching trip found.');
    }
    const { trip, uid } = found;
    const user = await findUser(uid);
    if (disabled && (await isReviewer(uid, user?.email))) {
      throw new HttpsError('failed-precondition', "An admin's account can't be disabled here.");
    }

    const db = getFirestore();
    const record = disabledAccountRef(uid);
    const save = () =>
      db.runTransaction(async (tx) => {
        if ((await tx.get(record)).exists === disabled) {
          return;
        }
        if (disabled) {
          tx.set(record, { disabledBy, disabledAt: Timestamp.now() });
        } else {
          tx.delete(record);
        }
        const type = disabled ? 'account_disabled' : 'account_enabled';
        tx.set(...newActivity(db, trip, { type, atMs: Date.now() }));
      });

    // In this order, the account stays shut out if the second step fails, and can be tried again
    if (disabled) {
      await save();
      if (user) {
        await getAuth().updateUser(uid, { disabled });
        await getAuth().revokeRefreshTokens(uid); // Or old logins would work again once enabled
      }
    } else {
      if (user) {
        await getAuth().updateUser(uid, { disabled });
      }
      await save();
    }

    const trips = await db.collection(`users/${uid}/trips`).select().get();
    return { legIDs: trips.docs.map(({ id }) => id) };
  }),
);
