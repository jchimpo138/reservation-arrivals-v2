import { applyFilters, type AdminFilters } from '../../../../shared/admin-filters';
import {
  MAX_SENDS_PER_HOUR,
  type ActivityEntry,
  type ActivityType,
} from '../../../../shared/flight-info.schema';

interface ActivityLook {
  readonly label: string;
  readonly badge: 'badge-confirmed' | 'badge-danger' | 'badge-warning' | 'badge-pending';
}

export const ACTIVITY_LOOKS: Record<ActivityType, ActivityLook> = {
  flight_confirmed: { label: 'Flight Confirmed', badge: 'badge-confirmed' },
  flight_changed: { label: 'Flight Changed', badge: 'badge-confirmed' },
  flight_unconfirmed: { label: 'Flight Not Confirmed', badge: 'badge-warning' },
  flight_failed: { label: 'Submission Failed', badge: 'badge-danger' },
  limit_reached: { label: 'Hourly Limit Reached', badge: 'badge-warning' },
  pickup_declined: { label: 'No Pickup Needed', badge: 'badge-pending' },
  pickup_requested: { label: 'Pickup Wanted Again', badge: 'badge-pending' },
  link_created: { label: 'Magic Link Created', badge: 'badge-pending' },
  link_opened: { label: 'Magic Link Opened', badge: 'badge-pending' },
  links_cancelled: { label: 'Magic Links Cancelled', badge: 'badge-pending' },
  account_disabled: { label: 'Account Disabled', badge: 'badge-danger' },
  account_enabled: { label: 'Account Enabled', badge: 'badge-confirmed' },
};

export const ACTIVITY_CHOICES = Object.entries(ACTIVITY_LOOKS).map(([value, { label }]) => ({
  value: value as ActivityType,
  label,
}));

export type ActivityFilters = AdminFilters<ActivityType>;

export function filterActivity(
  entries: readonly ActivityEntry[],
  filters: ActivityFilters,
): ActivityEntry[] {
  return applyFilters(
    entries,
    filters,
    ({ name, legID, confirmationNumber, flightNumber, flightConfirmationNumber }) => [
      name,
      legID,
      confirmationNumber,
      flightNumber,
      flightConfirmationNumber,
    ],
    ({ type }, kind) => type === kind,
  );
}

/** The rest of what is known about an entry, or an empty string if its label says it all. */
export function describeEntry(entry: ActivityEntry): string {
  switch (entry.type) {
    case 'limit_reached':
      return `Sent ${MAX_SENDS_PER_HOUR} times within an hour`;
    case 'link_created':
      return entry.createdBy === 'admin' ? 'By an admin' : 'By resort staff';
    default:
      return [
        entry.flightNumber,
        entry.flightConfirmationNumber,
        entry.reason?.replace(/^Upstream /, 'Reservation service: '),
      ]
        .filter(Boolean)
        .join(' · ');
  }
}
