import { Component, computed, inject, resource, signal, untracked } from '@angular/core';
import type { Reservation } from '../../../../shared/flight-info.schema';
import { AuthService } from '../../core/auth-service';
import { LocalTimePipe } from '../../core/local-time-pipe';
import { MagicLinkDialog } from '../../core/magic-link-dialog';
import { ReservationsService } from '../../core/reservations-service';
import { ReservationFilterBar } from './reservation-filter-bar';
import {
  DEFAULT_SORT,
  filterReservations,
  NO_FILTERS,
  sortReservations,
  type ReservationFilters,
  type ReservationSort,
} from './reservation-list';
import { ReservationsTable } from './reservations-table';

interface LoadedList {
  readonly kind: 'ready';
  readonly reservations: readonly Reservation[];
  /** On the viewer's own clock, as 24-hour `HH:mm`. */
  readonly updatedAt: string;
  readonly refreshFailed: boolean;
}

type Reply = LoadedList | { readonly kind: 'denied' | 'error' };

/** Every reservation at every resort, to search, filter and sort. */
@Component({
  selector: 'app-admin-page',
  imports: [LocalTimePipe, MagicLinkDialog, ReservationFilterBar, ReservationsTable],
  templateUrl: './admin-page.html',
  styleUrl: './admin-page.css',
})
export class AdminPage {
  private readonly authService = inject(AuthService);
  private readonly service = inject(ReservationsService);

  /** Another account starts over with an empty list. */
  private readonly reply = resource<Reply, string | undefined>({
    params: () => this.authService.user()?.uid,
    loader: () => this.load(),
  });
  protected readonly refreshing = this.reply.isLoading;
  protected readonly list = computed(() => {
    const reply = this.reply.value();
    return reply?.kind === 'ready' ? reply : null;
  });
  protected readonly status = computed(() => {
    const reply = this.reply.value();
    if (reply?.kind === 'ready') {
      return 'ready';
    }
    return !reply || this.refreshing() ? 'loading' : reply.kind;
  });

  protected readonly filters = signal<ReservationFilters>(NO_FILTERS);
  protected readonly sort = signal<ReservationSort>(DEFAULT_SORT);
  protected readonly shown = computed(() =>
    sortReservations(
      filterReservations(this.list()?.reservations ?? [], this.filters()),
      this.sort(),
    ),
  );

  /** Whose magic link is being shown. */
  protected readonly linkFor = signal<Reservation | null>(null);

  protected refresh(): void {
    this.reply.reload();
  }

  /** A failed refresh keeps the list that is on the page. */
  private async load(): Promise<Reply> {
    const current = untracked(this.list);
    const result = await this.service.load();
    if (result.kind === 'ready') {
      const updatedAt = new Date().toTimeString().slice(0, 5);
      return { ...result, updatedAt, refreshFailed: false };
    }
    return result.kind === 'error' && current ? { ...current, refreshFailed: true } : result;
  }
}
