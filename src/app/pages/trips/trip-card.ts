import { DatePipe, NgOptimizedImage } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { InternationalTripDoc } from '../../../../shared/flight-info.schema';
import { ConfirmedFlight } from '../../core/confirmed-flight';
import { OPEN_FLIGHT_FORM } from '../../core/open-flight-form';
import { getResortPhotoByName } from '../../core/resort-photo';
import { TripBadges } from '../../core/trip-badges';
import { getTripCardStatusView, PERSISTENT_UNCERTAINTY_MESSAGE } from '../../core/trip-status';
import { TripsService } from '../../core/trips-service';
import { CopyMagicLink } from './copy-magic-link';

/** One trip on the dashboard. */
@Component({
  selector: 'app-trip-card',
  imports: [ConfirmedFlight, CopyMagicLink, DatePipe, NgOptimizedImage, RouterLink, TripBadges],
  templateUrl: './trip-card.html',
  styleUrl: './trip-card.css',
})
export class TripCard {
  private readonly tripsService = inject(TripsService);

  readonly trip = input.required<InternationalTripDoc>();

  protected readonly openFlightForm = OPEN_FLIGHT_FORM;
  protected readonly uncertaintyMessage = PERSISTENT_UNCERTAINTY_MESSAGE;
  protected readonly detailsOpen = signal(false);
  protected readonly detailsId = computed(() => `trip-details-${this.trip().legID}`);
  protected readonly photoUrl = computed(() =>
    getResortPhotoByName(this.trip().resortName, 'card'),
  );
  protected readonly status = computed(() =>
    getTripCardStatusView(this.trip(), this.tripsService.nowMs(), this.tripsService.localToday()),
  );
  protected readonly actionLabel = computed(() => {
    const { arrivalConfirmed, pickupDeclined } = this.trip();
    if (pickupDeclined) {
      return 'Change Pickup Choice';
    }
    return arrivalConfirmed ? 'Edit Flight Info' : 'Submit Flight Details';
  });
}
