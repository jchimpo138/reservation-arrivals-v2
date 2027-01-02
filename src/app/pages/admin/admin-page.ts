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
import { MagicLinkService } from '../../core/magic-link-service';
import { AdminFilterBar } from './admin-filter-bar';
import { AdminFrame } from './admin-frame';
import { createAdminList } from './admin-list';
import { ConfirmDialog, type Confirmation } from './confirm-dialog';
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
  imports: [AdminFilterBar, AdminFrame, ConfirmDialog, MagicLinkDialog, ReservationsTable],
  templateUrl: './admin-page.html',
  styleUrl: './admin-page.css',
})
export class AdminPage {
  private readonly service = inject(AdminService);
  private readonly magicLinkService = inject(MagicLinkService);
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
  /** What is about to be done for whom, once it is confirmed. */
  protected readonly toConfirm = signal<{
    readonly reservation: Reservation;
    readonly confirmation: Confirmation;
  } | null>(null);

  private readonly cancelLinks: Confirmation = {
    heading: 'Cancel Magic Links for',
    question:
      'Every link that was made for this trip stops working, and whoever signed in with one is ' +
      'signed out. The guest can still sign in with Google.',
    confirm: 'Cancel Links',
    busy: 'Cancelling…',
    keep: 'Keep Links',
    done: 'The links are cancelled.',
    failed: "Couldn't cancel the links, so they may still work. Please try again.",
    action: async (legID) => {
      await this.magicLinkService.cancelMagicLinks(legID);
      this.pages.update([legID], { hasMagicLink: false });
    },
  };
  private readonly disableAccount: Confirmation = {
    heading: 'Disable Account of',
    question:
      "The guest is signed out and can't sign in again, with Google or a magic link, until an admin " +
      'enables the account. This covers every trip of the account. The trips and their pickups stay ' +
      'as they are.',
    confirm: 'Disable Account',
    busy: 'Disabling…',
    keep: 'Go Back',
    done: 'The account is disabled.',
    failed: "Couldn't disable the account, so it may still work. Please try again.",
    action: async (legID) =>
      this.pages.update(await this.service.setAccountDisabled(legID, true), {
        account: 'disabled',
      }),
  };
  private readonly enableAccount: Confirmation = {
    heading: 'Enable Account of',
    question:
      "The guest can sign in again, with Google or with a magic link that wasn't cancelled.",
    confirm: 'Enable Account',
    busy: 'Enabling…',
    keep: 'Go Back',
    done: 'The account is enabled.',
    failed: "Couldn't enable the account. Please try again.",
    action: async (legID) =>
      this.pages.update(await this.service.setAccountDisabled(legID, false), {
        account: 'active',
      }),
  };

  /** The link may be there even if the dialog was closed before it arrived, so it can be cancelled. */
  protected closeLink({ legID }: Reservation): void {
    this.linkFor.set(null);
    this.pages.update([legID], { hasMagicLink: true });
  }

  protected askToCancelLinks(reservation: Reservation): void {
    this.toConfirm.set({ reservation, confirmation: this.cancelLinks });
  }

  protected askAboutAccount(reservation: Reservation): void {
    const isDisabled = reservation.account === 'disabled';
    const confirmation = isDisabled ? this.enableAccount : this.disableAccount;
    this.toConfirm.set({ reservation, confirmation });
  }

  protected closeConfirm(): void {
    this.toConfirm.set(null);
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
