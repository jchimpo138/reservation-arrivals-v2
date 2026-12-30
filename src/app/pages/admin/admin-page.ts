import { Component, computed, inject, signal } from '@angular/core';
import type { Reservation } from '../../../../shared/flight-info.schema';
import { AdminService } from '../../core/admin-service';
import { MagicLinkDialog } from '../../core/magic-link-dialog';
import { AdminFilterBar } from './admin-filter-bar';
import { NO_FILTERS } from './admin-filters';
import { AdminFrame } from './admin-frame';
import { createAdminList } from './admin-list';
import {
  DEFAULT_SORT,
  filterReservations,
  sortReservations,
  STATUS_CHOICES,
  type ReservationFilters,
  type ReservationSort,
} from './reservation-list';
import { ReservationsTable } from './reservations-table';

/** Every reservation at every resort, to search, filter and sort. */
@Component({
  selector: 'app-admin-page',
  imports: [AdminFilterBar, AdminFrame, MagicLinkDialog, ReservationsTable],
  templateUrl: './admin-page.html',
})
export class AdminPage {
  private readonly service = inject(AdminService);

  protected readonly list = createAdminList(() => this.service.loadReservations());
  protected readonly statuses = STATUS_CHOICES;
  protected readonly filters = signal<ReservationFilters>(NO_FILTERS);
  protected readonly sort = signal<ReservationSort>(DEFAULT_SORT);
  protected readonly shown = computed(() =>
    sortReservations(
      filterReservations(this.list.loaded()?.items ?? [], this.filters()),
      this.sort(),
    ),
  );

  /** Whose magic link is being shown. */
  protected readonly linkFor = signal<Reservation | null>(null);
}
