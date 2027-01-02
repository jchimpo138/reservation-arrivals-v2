import {
  afterNextRender,
  Component,
  computed,
  DOCUMENT,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import {
  filterReservations,
  NO_FILTERS,
  type ReservationFilters,
} from '../../../../shared/admin-filters';
import type { Reservation } from '../../../../shared/flight-info.schema';
import { AdminService } from '../../core/admin-service';
import { isFocusLost } from '../../core/focus';
import { MagicLinkDialog } from '../../core/magic-link-dialog';
import { AdminFilterBar } from './admin-filter-bar';
import { AdminFrame } from './admin-frame';
import { createAdminList } from './admin-list';
import { CancelLinksDialog } from './cancel-links-dialog';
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
  imports: [AdminFilterBar, AdminFrame, CancelLinksDialog, MagicLinkDialog, ReservationsTable],
  templateUrl: './admin-page.html',
  styleUrl: './admin-page.css',
})
export class AdminPage {
  private readonly service = inject(AdminService);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly table = viewChild(ReservationsTable);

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
  /** Whose magic links are about to be cancelled. */
  protected readonly cancelFor = signal<Reservation | null>(null);

  /** The link may be there even if the dialog was closed before it arrived, so it can be cancelled. */
  protected closeLink({ legID }: Reservation): void {
    this.linkFor.set(null);
    this.pages.update(legID, { hasMagicLink: true });
  }

  protected closeCancel(): void {
    this.cancelFor.set(null);
    // Once the links are cancelled, the button that opened the dialog is gone
    afterNextRender(
      () => {
        if (isFocusLost(this.document)) {
          this.table()?.focus();
        }
      },
      { injector: this.injector },
    );
  }
}
