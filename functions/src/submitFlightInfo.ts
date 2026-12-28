import { randomUUID } from 'node:crypto';
import { getFirestore } from 'firebase-admin/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  formatRoomCapacityError,
  getRoomCapacity,
  getUtcMinus12hToday,
  PENDING_LOCK_STALE_MS,
  validateFlightInfoInput,
  validateLegId,
  type FlightInfoFieldErrors,
  type FlightInfoPayload,
  type InternationalTripDoc,
  type SubmissionMode,
  type SubmitFlightInfoResponse,
} from '../../shared/flight-info.schema';
import {
  postFlightInfoUpstream,
  shouldUseDryRun,
  simulateDryRunUpstream,
} from './upstreamClient';

export const flightInfoToken = defineSecret('FLIGHT_INFO_TOKEN');
export const candidateName = defineString('CANDIDATE_NAME', { default: 'test candidate' });

type LockOutcome =
  | { readonly acquired: true }
  | { readonly acquired: false; readonly outcome: 'already_in_progress' };

export const submitFlightInfo = onCall(
  {
    secrets: [flightInfoToken],
    timeoutSeconds: 60,
  },
  async (request): Promise<SubmitFlightInfoResponse> => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign-in required.');
    }

    const uid = request.auth.uid;
    const rawData =
      typeof request.data === 'object' && request.data !== null
        ? (request.data as Record<string, unknown>)
        : {};

    const serverMinDate = getUtcMinus12hToday();
    const legCheck = validateLegId(rawData['legID']);
    const flightCheck = validateFlightInfoInput(rawData['flightDetails'], {
      minDate: serverMinDate,
    });

    if (!legCheck.valid || !flightCheck.valid) {
      const fieldErrors: FlightInfoFieldErrors = {
        ...(!legCheck.valid ? { legID: legCheck.error } : {}),
        ...(!flightCheck.valid ? flightCheck.fieldErrors : {}),
      };
      throw new HttpsError('invalid-argument', 'Validation failed', { fieldErrors });
    }

    const legID = legCheck.legID;
    const cleanPayload: FlightInfoPayload = flightCheck.payload;

    const token = flightInfoToken.value().trim();
    const candidate = candidateName.value().trim();
    const isDryRun = shouldUseDryRun(process.env, token);
    const mode: SubmissionMode = isDryRun ? 'dry_run' : 'live';

    const db = getFirestore();
    const tripRef = db.collection('users').doc(uid).collection('trips').doc(legID);
    const submissionId = randomUUID();

    // 1. Lock Transaction: verify ownership, active trip eligibility, check-out upper date bound,
    // room capacity, and 45s lock state
    const lockResult = await db.runTransaction<LockOutcome>(async (tx) => {
      const snap = await tx.get(tripRef);
      if (!snap.exists) {
        throw new HttpsError('permission-denied', 'No matching active international trip.');
      }

      const trip = snap.data() as InternationalTripDoc;
      if (
        trip.category !== 'international' ||
        trip.reservationStatus !== 'Confirmed' ||
        typeof trip.departureDate !== 'string' ||
        trip.departureDate < serverMinDate
      ) {
        throw new HttpsError('permission-denied', 'No matching active international trip.');
      }

      const roomCapacity = getRoomCapacity(trip.roomType);
      const tripFieldErrors: FlightInfoFieldErrors = {
        ...(cleanPayload.arrivalDate > trip.departureDate
          ? {
              arrivalDate: `Arrival date must be on or before your resort check-out date (${trip.departureDate}).`,
            }
          : {}),
        ...(roomCapacity !== null && cleanPayload.numOfGuests > roomCapacity
          ? { numOfGuests: formatRoomCapacityError(roomCapacity) }
          : {}),
      };
      if (Object.keys(tripFieldErrors).length > 0) {
        throw new HttpsError('invalid-argument', 'Details do not fit this reservation.', {
          fieldErrors: tripFieldErrors,
        });
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      let isStaleLockTakeover = false;
      if (trip.submissionStatus === 'pending') {
        const pendingStartedMs =
          typeof trip.pendingStartedAt === 'string'
            ? Date.parse(trip.pendingStartedAt)
            : Number.NaN;
        const isActiveLock =
          Number.isFinite(pendingStartedMs) && nowMs - pendingStartedMs < PENDING_LOCK_STALE_MS;

        if (isActiveLock) {
          return { acquired: false, outcome: 'already_in_progress' };
        }
        isStaleLockTakeover = true;
      }

      const nextUncertain =
        Boolean(trip.hasUncertainPriorAttempt) || isStaleLockTakeover;

      tx.update(tripRef, {
        submissionStatus: 'pending',
        pendingStartedAt: nowIso,
        lastSubmissionId: submissionId,
        lastAttemptedFlightDetails: cleanPayload,
        ...(nextUncertain ? { hasUncertainPriorAttempt: true } : {}),
      });

      return { acquired: true };
    });

    if (!lockResult.acquired) {
      return { outcome: lockResult.outcome };
    }

    // 2. Upstream HTTP POST (or deterministic emulator dry-run simulation)
    const upstreamResult = isDryRun
      ? await simulateDryRunUpstream(cleanPayload.flightNumber)
      : await postFlightInfoUpstream(cleanPayload, {
          token,
          candidate,
        });

    // 3. Fenced Final Write Transaction: abort mutation if a newer retry superseded `lastSubmissionId`
    const finalOutcome = await db.runTransaction<SubmitFlightInfoResponse>(async (tx) => {
      const snap = await tx.get(tripRef);
      if (!snap.exists) {
        return { outcome: 'superseded', mode };
      }

      const current = snap.data() as InternationalTripDoc;
      if (current.lastSubmissionId !== submissionId) {
        return { outcome: 'superseded', mode };
      }

      const finalNowIso = new Date().toISOString();
      const wasConfirmed = current.arrivalConfirmed === true;

      switch (upstreamResult.outcome) {
        case 'submitted':
          tx.update(tripRef, {
            flightDetails: cleanPayload,
            lastAttemptedFlightDetails: null,
            pendingStartedAt: null,
            arrivalConfirmed: true,
            submissionStatus: 'submitted',
            hasUncertainPriorAttempt: false,
            submittedAt: current.submittedAt ?? finalNowIso,
            updatedAt: finalNowIso,
            editCount: wasConfirmed ? (current.editCount ?? 0) + 1 : 0,
            lastError: null,
            lastMode: mode,
          });
          return { outcome: 'submitted', mode };

        case 'upstream_auth_error':
          tx.update(tripRef, {
            pendingStartedAt: null,
            submissionStatus: wasConfirmed ? 'submitted' : 'failed',
            lastError: 'Upstream authentication failed (401)',
            lastMode: mode,
          });
          return { outcome: 'upstream_auth_error', mode };

        case 'upstream_error':
          tx.update(tripRef, {
            pendingStartedAt: null,
            submissionStatus: wasConfirmed ? 'submitted' : 'failed',
            lastError: upstreamResult.lastError ?? 'Upstream rejected submission',
            lastMode: mode,
          });
          return { outcome: 'upstream_error', mode };

        case 'uncertain_timeout':
          tx.update(tripRef, {
            pendingStartedAt: null,
            submissionStatus: 'uncertain_timeout',
            hasUncertainPriorAttempt: true,
            lastError: upstreamResult.lastError ?? 'Upstream confirmation timed out',
            lastMode: mode,
          });
          return { outcome: 'uncertain_timeout', mode };
      }
    });

    return finalOutcome;
  }
);
