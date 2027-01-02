import {
  addDaysToIsoDate,
  PENDING_LOCK_STALE_MS,
  type InternationalTripDoc,
} from '../../../shared/flight-info.schema';

export type BadgeTone = 'action' | 'pending' | 'warning' | 'danger' | 'confirmed';

export interface StatusChip {
  readonly label: string;
  readonly tone: BadgeTone;
}

export interface TripCardStatusView {
  readonly primaryBadge: StatusChip;
  readonly secondaryChip: StatusChip | null;
  readonly showUrgencyChip: boolean;
  readonly showPersistentUncertaintyPill: boolean;
  readonly isStalePending: boolean;
}

export const PERSISTENT_UNCERTAINTY_MESSAGE =
  "We couldn't confirm that the resort received your latest flight details. Please send them again.";

export function isPendingLockStale(trip: InternationalTripDoc, nowMs: number): boolean {
  if (trip.submissionStatus !== 'pending') {
    return false;
  }
  const startedMs =
    typeof trip.pendingStartedAt === 'string' ? Date.parse(trip.pendingStartedAt) : Number.NaN;
  if (!Number.isFinite(startedMs)) {
    return true;
  }
  return nowMs - startedMs >= PENDING_LOCK_STALE_MS;
}

/** Whether a submission for the trip is being sent right now, from this tab or any other. */
export function isSubmissionRunning(trip: InternationalTripDoc, nowMs: number): boolean {
  return trip.submissionStatus === 'pending' && !isPendingLockStale(trip, nowMs);
}

export function getTripCardStatusView(
  trip: InternationalTripDoc,
  nowMs: number,
  localToday: string,
): TripCardStatusView {
  const stalePending = isPendingLockStale(trip, nowMs);
  const urgencyCutoff = addDaysToIsoDate(localToday, 7);
  const showUrgencyChip =
    !trip.arrivalConfirmed && trip.arrivalDate >= localToday && trip.arrivalDate <= urgencyCutoff;
  // Asks the guest to send again, so not while that is happening
  const showPersistentUncertaintyPill =
    (trip.hasUncertainPriorAttempt === true || stalePending) && !isSubmissionRunning(trip, nowMs);

  if (trip.pickupDeclined) {
    return {
      primaryBadge: { label: 'No Pickup Needed', tone: 'confirmed' },
      secondaryChip: null,
      showUrgencyChip: false,
      showPersistentUncertaintyPill: false,
      isStalePending: stalePending,
    };
  }

  // Group 2: Confirmed trips always retain their green "Flight Confirmed" primary badge
  // and keep the confirmed flightDetails summary visible even while an edit is pending/failed/uncertain.
  if (trip.arrivalConfirmed) {
    let secondaryChip: StatusChip | null = null;
    if (trip.submissionStatus === 'pending') {
      secondaryChip = stalePending
        ? { label: 'Change Sent but Not Confirmed', tone: 'warning' }
        : { label: 'Sending Change…', tone: 'pending' };
    } else if (trip.submissionStatus === 'uncertain_timeout') {
      secondaryChip = { label: 'Change Sent but Not Confirmed', tone: 'warning' };
    } else if (trip.lastAttemptedFlightDetails !== null) {
      secondaryChip = { label: 'Change Not Confirmed', tone: 'warning' };
    }

    return {
      primaryBadge: { label: 'Flight Confirmed', tone: 'confirmed' },
      secondaryChip,
      showUrgencyChip: false,
      showPersistentUncertaintyPill,
      isStalePending: stalePending,
    };
  }

  // Group 1: Trips not yet confirmed
  let primaryBadge: StatusChip;
  switch (trip.submissionStatus) {
    case 'not_submitted':
      primaryBadge = { label: 'Action Needed — Flight Info Required', tone: 'action' };
      break;
    case 'pending':
      primaryBadge = stalePending
        ? { label: 'Sent but Not Confirmed', tone: 'warning' }
        : { label: 'Submitting…', tone: 'pending' };
      break;
    case 'uncertain_timeout':
      primaryBadge = { label: 'Sent but Not Confirmed', tone: 'warning' };
      break;
    case 'failed':
      primaryBadge = { label: 'Submission Failed — Action Needed', tone: 'danger' };
      break;
    case 'submitted':
      primaryBadge = { label: 'Flight Confirmed', tone: 'confirmed' };
      break;
  }

  return {
    primaryBadge,
    secondaryChip: null,
    showUrgencyChip,
    showPersistentUncertaintyPill,
    isStalePending: stalePending,
  };
}
