import { Component, computed, inject, signal } from '@angular/core';
import {
  filterReservations,
  NO_FILTERS,
  type ReservationFilters,
} from '../../../../shared/admin-filters';
import type { Reservation } from '../../../../shared/flight-info.schema';
import { AdminService } from '../../core/admin-service';
import { MagicLinkDialog } from '../../core/magic-link-dialog';
import { AdminFilterBar } from './admin-filter-bar';
import { AdminFrame } from './admin-frame';
import { createAdminList } from './admin-list';
import {
  DEFAULT_SORT,
  sortReservations,
  STATUS_CHOICES,
  type ReservationSort,
} from './reservation-list';
import { createReservationPages } from './reservation-pages';
import { ReservationsTable } from './reservations-table';

/** The reservations at every resort, to search, filter and sort. Long lists are loaded in parts. */
@Component({
  selector: 'app-admin-page',
  imports: [AdminFilterBar, AdminFrame, MagicLinkDialog, ReservationsTable],
  templateUrl: './admin-page.html',
  styleUrl: './admin-page.css',
})
export class AdminPage {
  private readonly service = inject(AdminService);

  protected readonly list = createAdminList(() => this.service.loadReservations());
  protected readonly statuses = STATUS_CHOICES;
  protected readonly filters = signal<ReservationFilters>(NO_FILTERS);
  protected readonly sort = signal<ReservationSort>(DEFAULT_SORT);
  protected readonly pages = createReservationPages(this.list, this.filters);
  protected readonly shown = computed(() =>
    sortReservations(filterReservations(this.pages.trips(), this.filters()), this.sort()),
  );

  /** Whose magic link is being shown. */
  protected readonly linkFor = signal<Reservation | null>(null);
}
