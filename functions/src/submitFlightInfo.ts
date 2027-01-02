import { randomUUID } from 'node:crypto';
import { getFirestore } from 'firebase-admin/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { createFlightConfirmationNumber } from '../../shared/flight-confirmation-number';
import {
  formatDisplayDate,
  formatRoomCapacityError,
  getRoomCapacity,
  getUtcMinus12hToday,
  MAX_SENDS_PER_HOUR,
  validateFlightInfoInput,
  validateLegId,
  type FlightInfoFieldErrors,
  type FlightInfoPayload,
  type InternationalTripDoc,
  type SubmissionMode,
  type SubmitFlightInfoResponse,
} from '../../shared/flight-info.schema';
import { isSubmissionRunning, readActiveTrip } from './activeTrip';
import { newActivity } from './activity';
import { logFailedSave } from './logFailedSave';
import { logSend } from './logSend';
import { checkSendLimit } from './sendLimit';
import { sendWithRetry } from './sendWithRetry';
import { requireSession } from './session';
import { SITE_ORIGINS } from './siteOrigins';
import { postFlightInfoUpstream, shouldUseDryRun, simulateDryRunUpstream } from './upstreamClient';
import { wakeable } from './wakeable';

export const flightInfoToken = defineSecret('FLIGHT_INFO_TOKEN');
export const candidateName = defineString('CANDIDATE_NAME', { default: 'test candidate' });
/** The address of the reservation service. Empty in the emulator, which only simulates sending by default. */
export const flightInfoUrl = defineString('FLIGHT_INFO_URL', { default: '' });

type LockOutcome =
  | { readonly acquired: true }
  | { readonly acquired: false; readonly response: SubmitFlightInfoResponse };

export const submitFlightInfo = onCall(
  {
    cors: SITE_ORIGINS,
    secrets: [flightInfoToken],
    timeoutSeconds: 60,
  },
  wakeable(async (request): Promise<SubmitFlightInfoResponse> => {
    const { uid } = await requireSession(request);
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
    // room capacity, 45s lock state, and the hourly limit
    const lockResult = await db.runTransaction<LockOutcome>(async (tx) => {
      const trip = await readActiveTrip(tx, tripRef);
      const roomCapacity = getRoomCapacity(trip.roomType);
      const tripFieldErrors: FlightInfoFieldErrors = {
        ...(cleanPayload.arrivalDate > trip.departureDate
          ? {
              arrivalDate: `Arrival date must be on or before your resort check-out date (${formatDisplayDate(trip.departureDate)}).`,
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
      if (isSubmissionRunning(trip, nowMs)) {
        return { acquired: false, response: { outcome: 'already_in_progress' } };
      }

      const sendLimit = checkSendLimit(trip.recentSendsMs, nowMs);
      if (!sendLimit.allowed) {
        return {
          acquired: false,
          response: { outcome: 'too_many_sends', retryAtMs: sendLimit.retryAtMs },
        };
      }

      // Still pending after its lock ran out: that attempt may have reached the service
      const nextUncertain =
        Boolean(trip.hasUncertainPriorAttempt) || trip.submissionStatus === 'pending';

      tx.update(tripRef, {
        submissionStatus: 'pending',
        pendingStartedAt: new Date(nowMs).toISOString(),
        lastSubmissionId: submissionId,
        recentSendsMs: sendLimit.recentSendsMs,
        lastAttemptedFlightDetails: cleanPayload,
        pickupDeclined: false, // Sending a flight means they do want a pickup
        pickupDeclinedAtMs: null,
        ...(nextUncertain ? { hasUncertainPriorAttempt: true } : {}),
      });
      if (trip.pickupDeclined) {
        tx.set(...newActivity(db, trip, { type: 'pickup_requested', atMs: nowMs }));
      }
      if (sendLimit.recentSendsMs.length === MAX_SENDS_PER_HOUR) {
        // Not for every attempt that is refused after this one, as those could fill the log
        tx.set(...newActivity(db, trip, { type: 'limit_reached', atMs: nowMs }));
      }

      return { acquired: true };
    });

    if (!lockResult.acquired) {
      return lockResult.response;
    }

    // 2. Upstream HTTP POST (or deterministic emulator dry-run simulation), at most twice
    const upstreamResult = await sendWithRetry((attempt) =>
      logSend(attempt, () =>
        isDryRun
          ? simulateDryRunUpstream(cleanPayload.flightNumber, attempt)
          : postFlightInfoUpstream(cleanPayload, {
              token,
              candidate,
              endpointUrl: flightInfoUrl.value(),
            }),
      ),
    );

    // 3. Fenced Final Write Transaction: abort mutation if a newer retry superseded `lastSubmissionId`
    const save = db.runTransaction<SubmitFlightInfoResponse>(async (tx) => {
      const snap = await tx.get(tripRef);
      if (!snap.exists) {
        return { outcome: 'superseded', mode };
      }

      const current = snap.data() as InternationalTripDoc;
      if (current.lastSubmissionId !== submissionId) {
        return { outcome: 'superseded', mode };
      }

      const wasConfirmed = current.arrivalConfirmed === true;
      const { flightNumber } = cleanPayload;

      switch (upstreamResult.outcome) {
        case 'submitted': {
          const flightConfirmationNumber = createFlightConfirmationNumber();
          const confirmedAtMs = Date.now();
          tx.update(tripRef, {
            flightDetails: cleanPayload,
            lastAttemptedFlightDetails: null,
            pendingStartedAt: null,
            arrivalConfirmed: true,
            submissionStatus: 'submitted',
            hasUncertainPriorAttempt: false,
            flightConfirmationNumber,
            flightFirstConfirmedAtMs: current.flightFirstConfirmedAtMs ?? confirmedAtMs,
            flightLastUpdatedAtMs: confirmedAtMs,
            editCount: wasConfirmed ? (current.editCount ?? 0) + 1 : 0,
            lastError: null,
            lastMode: mode,
          });
          tx.set(
            ...newActivity(db, current, {
              type: wasConfirmed ? 'flight_changed' : 'flight_confirmed',
              atMs: confirmedAtMs,
              flightNumber,
              flightConfirmationNumber,
            }),
          );
          return { outcome: 'submitted', mode, flightConfirmationNumber };
        }

        case 'upstream_auth_error':
        case 'upstream_error': {
          const reason = upstreamResult.lastError ?? 'Upstream rejected submission';
          tx.update(tripRef, {
            pendingStartedAt: null,
            submissionStatus: wasConfirmed ? 'submitted' : 'failed',
            lastError: reason,
            lastMode: mode,
          });
          tx.set(
            ...newActivity(db, current, {
              type: 'flight_failed',
              atMs: Date.now(),
              flightNumber,
              reason,
            }),
          );
          return { outcome: upstreamResult.outcome, mode };
        }

        case 'uncertain_timeout': {
          const reason = upstreamResult.lastError ?? 'Upstream confirmation timed out';
          tx.update(tripRef, {
            pendingStartedAt: null,
            submissionStatus: 'uncertain_timeout',
            hasUncertainPriorAttempt: true,
            lastError: reason,
            lastMode: mode,
          });
          tx.set(
            ...newActivity(db, current, {
              type: 'flight_unconfirmed',
              atMs: Date.now(),
              flightNumber,
              reason,
            }),
          );
          return { outcome: 'uncertain_timeout', mode };
        }
      }
    });

    // The details are out by now, so a failed save must not look as if the connection was lost. The
    // trip stays locked until its 45 seconds are over, and then asks the guest to send them again
    return save.catch((error: unknown): SubmitFlightInfoResponse => {
      logFailedSave(error);
      const { outcome } = upstreamResult;
      return { outcome: outcome === 'submitted' ? 'submitted_not_recorded' : outcome, mode };
    });
  }),
);
