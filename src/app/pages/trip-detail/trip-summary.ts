import { Component, computed, inject, input } from '@angular/core';
import type { InternationalTripDoc } from '../../../../shared/flight-info.schema';
import { ConfirmedFlight } from '../../core/confirmed-flight';
import { TripBadges } from '../../core/trip-badges';
import { getTripCardStatusView, PERSISTENT_UNCERTAINTY_MESSAGE } from '../../core/trip-status';
import { TripsService } from '../../core/trips-service';

/** The reservation the flight form belongs to. */
@Component({
  selector: 'app-trip-summary',
  imports: [ConfirmedFlight, TripBadges],
  templateUrl: './trip-summary.html',
  styleUrl: './trip-summary.css',
})
export class TripSummary {
  private readonly tripsService = inject(TripsService);

  readonly trip = input.required<InternationalTripDoc>();

  protected readonly uncertaintyMessage = PERSISTENT_UNCERTAINTY_MESSAGE;
  protected readonly status = computed(() =>
    getTripCardStatusView(this.trip(), this.tripsService.nowMs(), this.tripsService.localToday()),
  );
}
