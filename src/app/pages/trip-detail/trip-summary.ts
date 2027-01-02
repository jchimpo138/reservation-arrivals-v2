import { DatePipe, NgOptimizedImage } from '@angular/common';
import {
  afterRenderEffect,
  Component,
  computed,
  DOCUMENT,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type {
  FlightInfoPayload,
  InternationalTripDoc,
} from '../../../../shared/flight-info.schema';
import { isFocusLost } from '../../core/focus';
import { LocalTimePipe } from '../../core/local-time-pipe';
import { getResortPhotoByName } from '../../core/resort-photo';
import { TripBadges } from '../../core/trip-badges';
import { getTripCardStatusView, PERSISTENT_UNCERTAINTY_MESSAGE } from '../../core/trip-status';
import { TripsService } from '../../core/trips-service';
import { Confetti } from './confetti';
import { ConfirmationSeal } from './confirmation-seal';
import { TransferRoute } from './transfer-route';

/** The reservation, with the flight the resort has for it. The page puts in what can be done. */
@Component({
  selector: 'app-trip-summary',
  imports: [
    Confetti,
    ConfirmationSeal,
    DatePipe,
    LocalTimePipe,
    NgOptimizedImage,
    TransferRoute,
    TripBadges,
  ],
  templateUrl: './trip-summary.html',
  styleUrl: './trip-summary.css',
})
export class TripSummary {
  private readonly tripsService = inject(TripsService);

  private readonly document = inject(DOCUMENT);
  private readonly confirmation = viewChild<ElementRef<HTMLElement>>('confirmation');

  readonly trip = input.required<InternationalTripDoc>();
  /** What the resort has, unless the form shows the same. */
  readonly flight = input<FlightInfoPayload | null>(null);
  readonly flightConfirmationNumber = input<string | null>(null);
  readonly isFormOpen = input(false);
  readonly wasJustSent = input(false);

  protected readonly uncertaintyMessage = PERSISTENT_UNCERTAINTY_MESSAGE;
  protected readonly photoUrl = computed(() =>
    getResortPhotoByName(this.trip().resortName, 'hero'),
  );
  protected readonly detailsOpen = signal(false);
  protected readonly status = computed(() =>
    getTripCardStatusView(this.trip(), this.tripsService.nowMs(), this.tripsService.localToday()),
  );

  constructor() {
    // The form that had keyboard focus is gone once its details are confirmed
    afterRenderEffect(() => {
      const confirmation = this.confirmation();
      if (confirmation && isFocusLost(this.document)) {
        confirmation.nativeElement.focus();
      }
    });
  }

  /** The print styles leave only the reservation and its flight on the page. */
  protected print(): void {
    this.document.defaultView?.print();
  }
}
