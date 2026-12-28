import type { Reservation, ReservationStatus } from '../../../../shared/flight-info.schema';

/** In the order they are sorted by: whoever still has to do something comes first. */
export const STATUS_LABELS: Record<ReservationStatus, string> = {
  'needs-info': 'Needs Info',
  confirmed: 'Flight Confirmed',
  'no-pickup': 'No Pickup Needed',
  past: 'Past Stay',
};
const STATUS_ORDER = Object.keys(STATUS_LABELS);

/** An empty string leaves that filter out. */
export interface ReservationFilters {
  readonly search: string;
  readonly resortName: string;
  readonly status: ReservationStatus | 'unconfirmed' | '';
}

export const NO_FILTERS: ReservationFilters = { search: '', resortName: '', status: '' };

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

/** Ignores case and accents, so "joaquin" finds "Joaquín". */
function simplify(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Keeps what passes every filter. Each word of the search has to be in the name or a number. */
export function filterReservations(
  reservations: readonly Reservation[],
  { search, resortName, status }: ReservationFilters,
): Reservation[] {
  const words = simplify(search).split(/\s+/).filter(Boolean);
  return reservations.filter((reservation) => {
    const { name, resID, legID, confirmationNumber } = reservation;
    const text = simplify([name, resID, legID, confirmationNumber].join(' '));
    const hasStatus =
      status === 'unconfirmed' ? reservation.hasUnconfirmedDetails : reservation.status === status;
    return (
      words.every((word) => text.includes(word)) &&
      (!resortName || reservation.resortName === resortName) &&
      (!status || hasStatus)
    );
  });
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
