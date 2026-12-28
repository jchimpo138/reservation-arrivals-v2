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
  'Note: An earlier submission attempt timed out or lost connection and may have already arrived.';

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
  localToday: string
): TripCardStatusView {
  const stalePending = isPendingLockStale(trip, nowMs);
  const urgencyCutoff = addDaysToIsoDate(localToday, 7);
  const showUrgencyChip = !trip.arrivalConfirmed && trip.arrivalDate <= urgencyCutoff;
  const showPersistentUncertaintyPill = trip.hasUncertainPriorAttempt === true;

  if (trip.pickupDeclined) {
    return {
      primaryBadge: { label: 'No Pickup Needed', tone: 'confirmed' },
      secondaryChip: null,
      showUrgencyChip: false,
      showPersistentUncertaintyPill,
      isStalePending: stalePending,
    };
  }

  // Group 2: Confirmed trips always retain their green "Flight Confirmed" primary badge
  // and keep the confirmed flightDetails summary visible even while an edit is pending/failed/uncertain.
  if (trip.arrivalConfirmed) {
    let secondaryChip: StatusChip | null = null;
    if (trip.submissionStatus === 'pending') {
      secondaryChip = stalePending
        ? { label: 'Edit delivery uncertain — draft saved', tone: 'warning' }
        : { label: 'Edit in progress…', tone: 'pending' };
    } else if (trip.submissionStatus === 'uncertain_timeout') {
      secondaryChip = { label: 'Edit delivery uncertain — draft saved', tone: 'warning' };
    } else if (trip.lastAttemptedFlightDetails !== null) {
      secondaryChip = { label: 'Draft edit saved — not yet confirmed', tone: 'warning' };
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
        ? { label: 'Delivery Uncertain', tone: 'warning' }
        : { label: 'Submitting…', tone: 'pending' };
      break;
    case 'uncertain_timeout':
      primaryBadge = { label: 'Delivery Uncertain', tone: 'warning' };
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
