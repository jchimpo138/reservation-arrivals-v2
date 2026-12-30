import type { Reservation, ReservationStatus } from '../../../../shared/flight-info.schema';
import { applyFilters, type AdminFilters } from './admin-filters';

/** In the order they are sorted by: whoever still has to do something comes first. */
export const STATUS_LABELS: Record<ReservationStatus, string> = {
  'needs-info': 'Needs Info',
  confirmed: 'Flight Confirmed',
  'no-pickup': 'No Pickup Needed',
  past: 'Past Stay',
};
const STATUS_ORDER = Object.keys(STATUS_LABELS);

type StatusChoice = ReservationStatus | 'unconfirmed';

export const STATUS_CHOICES: ReadonlyArray<{
  readonly value: StatusChoice;
  readonly label: string;
}> = [
  ...Object.entries(STATUS_LABELS).map(([value, label]) => ({
    value: value as ReservationStatus,
    label,
  })),
  { value: 'unconfirmed', label: 'Sent but Not Confirmed' },
];

export type ReservationFilters = AdminFilters<StatusChoice>;

export type SortColumn =
  | 'name'
  | 'resID'
  | 'legID'
  | 'resortName'
  | 'checkInDate'
  | 'numOfGuests'
  | 'status'
  | 'flight';

export interface ReservationSort {
  readonly column: SortColumn;
  readonly descending: boolean;
}

export const DEFAULT_SORT: ReservationSort = { column: 'status', descending: false };

export function filterReservations(
  reservations: readonly Reservation[],
  filters: ReservationFilters,
): Reservation[] {
  return applyFilters(
    reservations,
    filters,
    ({ name, resID, legID, confirmationNumber }) => [name, resID, legID, confirmationNumber],
    ({ hasUnconfirmedDetails, status }, kind) =>
      kind === 'unconfirmed' ? hasUnconfirmedDetails : status === kind,
  );
}

function sortValue(reservation: Reservation, column: SortColumn): string | number | null {
  switch (column) {
    case 'status':
      return STATUS_ORDER.indexOf(reservation.status);
    case 'flight': {
      const { flight } = reservation;
      return flight && `${flight.arrivalDate}T${flight.arrivalTime}`;
    }
    default:
      return reservation[column];
  }
}

function compare(a: string | number, b: string | number): number {
  return typeof a === 'number' && typeof b === 'number'
    ? a - b
    : String(a).localeCompare(String(b));
}

/** Equal ones go by check-in day, then name. Those without a flight always go below the others. */
export function sortReservations(
  reservations: readonly Reservation[],
  { column, descending }: ReservationSort,
): Reservation[] {
  return [...reservations].sort((a, b) => {
    const [first, second] = [sortValue(a, column), sortValue(b, column)];
    const order =
      first === null || second === null
        ? Number(first === null) - Number(second === null)
        : compare(first, second) * (descending ? -1 : 1);
    return (
      order ||
      compare(a.checkInDate, b.checkInDate) ||
      compare(a.name, b.name) ||
      compare(a.legID, b.legID)
    );
  });
}
