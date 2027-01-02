import { computed, inject, linkedSignal, resource, untracked, type Signal } from '@angular/core';
import { isFiltering, type ReservationFilters } from '../../../../shared/admin-filters';
import type {
  GetReservationsRequest,
  Reservation,
  ReservationCursor,
} from '../../../../shared/flight-info.schema';
import { AdminService, type ReservationsPage } from '../../core/admin-service';
import type { AdminList } from './admin-list';

/** Keeps the server from being asked about every letter that is typed. */
const SEARCH_DELAY_MS = 300;

interface Known {
  readonly trips: ReadonlyMap<string, Reservation>;
  /** Where the whole list goes on. */
  readonly next: ReservationCursor | null;
}

export interface ReservationPages {
  /** Every trip that was loaded so far, whether or not it matches the filters. */
  readonly trips: Signal<readonly Reservation[]>;
  /** Whether the server has more trips to look through for these filters. */
  readonly status: Signal<'loading' | 'failed' | 'more' | 'complete'>;
  /** Loads the next page, or tries again if that failed. */
  loadMore(): void;
  /** Shows what this page itself changed, without loading the list again. */
  update(legIDs: readonly string[], changes: Partial<Reservation>): void;
}

/**
 * Adds to the first page of a long list: the next one on request, and what the server finds for the
 * filters, which the page may have only some of. Asks nothing if the first page is the whole list.
 * Starts over when the list is refreshed. Only works where `inject()` does.
 */
export function createReservationPages(
  list: AdminList<ReservationsPage>,
  filters: Signal<ReservationFilters>,
): ReservationPages {
  const service = inject(AdminService);

  const firstPage = computed(() => list.loaded()?.items); // Stays the same if a refresh fails
  const known = linkedSignal<readonly Reservation[] | undefined, Known>({
    source: firstPage,
    computation: (items) => ({
      trips: addTrips(new Map(), items ?? []),
      next: untracked(list.loaded)?.next ?? null,
    }),
  });
  const search = computed(() => (known().next && isFiltering(filters()) ? filters() : undefined));
  const request = linkedSignal<object, GetReservationsRequest | undefined>({
    source: () => ({ firstPage: firstPage(), search: search() }),
    computation: () => {
      const searched = untracked(search);
      return searched && { filters: searched };
    },
  });

  const reply = resource({
    params: request,
    loader: async ({ params, abortSignal }) => {
      if (!params.after) {
        await new Promise((done) => setTimeout(done, SEARCH_DELAY_MS));
      }
      const result = abortSignal.aborted ? null : await service.loadReservations(params);
      if (abortSignal.aborted || result?.kind !== 'ready') {
        return 'failed';
      }
      known.update(({ trips, next }) => ({
        trips: addTrips(trips, result.items),
        next: params.filters ? next : result.next,
      }));
      return { next: result.next };
    },
  });
  const next = computed(() => {
    const value = reply.value();
    return search() ? typeof value === 'object' && value.next : known().next;
  });
  const status = computed(() => {
    if (reply.isLoading()) {
      return 'loading';
    }
    if (reply.value() === 'failed') {
      return 'failed';
    }
    return next() ? 'more' : 'complete';
  });

  return {
    trips: computed(() => [...known().trips.values()]),
    status,
    loadMore: () => {
      const after = next();
      if (status() === 'failed') {
        reply.reload();
      } else if (status() === 'more' && after) {
        request.set({ filters: search(), after });
      }
    },
    update: (legIDs, changes) => {
      known.update(({ trips, next }) => {
        const changed = [...trips.values()].filter(({ legID }) => legIDs.includes(legID));
        return {
          trips: addTrips(
            trips,
            changed.map((trip) => ({ ...trip, ...changes })),
          ),
          next,
        };
      });
    },
  };
}

/** A trip that was loaded before is replaced, as it may have changed. */
function addTrips(
  trips: ReadonlyMap<string, Reservation>,
  items: readonly Reservation[],
): ReadonlyMap<string, Reservation> {
  return new Map([...trips, ...items.map((trip) => [trip.legID, trip] as const)]);
}
