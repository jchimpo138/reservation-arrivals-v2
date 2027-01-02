import type { Reservation, ReservationStatus } from './flight-info.schema';

/** An empty string leaves that filter out. */
export interface AdminFilters<Kind extends string> {
  readonly search: string;
  readonly resortName: string;
  /** What the last drop-down list filters by. */
  readonly kind: Kind | '';
}

export const NO_FILTERS = { search: '', resortName: '', kind: '' } as const;

export function isFiltering(filters: AdminFilters<string>): boolean {
  return Object.values(filters).some(Boolean);
}

/** Ignores case and accents, so "joaquin" finds "Joaquín". */
function simplify(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Keeps what passes every filter. Each word of the search has to be in one of the `searchable` texts. */
export function applyFilters<T extends { readonly resortName: string }, Kind extends string>(
  items: readonly T[],
  { search, resortName, kind }: AdminFilters<Kind>,
  searchable: (item: T) => ReadonlyArray<string | number | undefined>,
  isKind: (item: T, kind: Kind) => boolean,
): T[] {
  const words = simplify(search).split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const text = simplify(searchable(item).join(' '));
    return (
      words.every((word) => text.includes(word)) &&
      (!resortName || item.resortName === resortName) &&
      (!kind || isKind(item, kind))
    );
  });
}

/** What reservations can be filtered by besides their resort: a status, or details that got lost. */
export const RESERVATION_KINDS = [
  'needs-info',
  'confirmed',
  'no-pickup',
  'past',
  'unconfirmed',
] as const satisfies ReadonlyArray<ReservationStatus | 'unconfirmed'>;

export type ReservationKind = (typeof RESERVATION_KINDS)[number];

export type ReservationFilters = AdminFilters<ReservationKind>;

/** For the browser and the server, which looks through the trips that the browser hasn't loaded. */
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
