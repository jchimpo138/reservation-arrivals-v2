import { Component, computed, effect, inject, linkedSignal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import type { InternationalTripDoc } from '../../../../shared/flight-info.schema';
import { AuthService } from '../../core/auth-service';
import { TripsService } from '../../core/trips-service';
import { FlightForm } from './flight-form';
import {
  EMPTY_FLIGHT_FORM,
  fromTrip,
  matchesTrip,
  type FlightFormValue,
} from './flight-form-value';
import { PickupChoice } from './pickup-choice';
import { TripSummary } from './trip-summary';
import { UnsentFlightsService } from './unsent-flights-service';

interface FormSource {
  readonly key: string;
  readonly trip: InternationalTripDoc | undefined;
}

@Component({
  selector: 'app-trip-detail-page',
  imports: [FlightForm, PickupChoice, RouterLink, TripSummary],
  templateUrl: './trip-detail-page.html',
  styleUrl: './trip-detail-page.css',
})
export class TripDetailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  private readonly unsentFlights = inject(UnsentFlightsService);
  protected readonly tripsService = inject(TripsService);

  private readonly legID = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('legID') ?? '')),
    { initialValue: '' },
  );
  protected readonly trip = computed(() => this.tripsService.findTrip(this.legID()));

  /** The account and trip the form belongs to. */
  protected readonly formKey = computed(
    () => `${this.authService.user()?.uid ?? ''}/${this.legID()}`,
  );
  /**
   * Filled in once: with what the guest left unsent earlier, or else from the trip. After that it is
   * the guest's own: live updates and reloading the trips leave it alone, and only another account or
   * trip starts it over.
   */
  protected readonly formValue = linkedSignal<FormSource, FlightFormValue>({
    source: () => ({ key: this.formKey(), trip: this.trip() }),
    computation: ({ key, trip }, previous) => {
      if (previous?.source.key === key && previous.value !== EMPTY_FLIGHT_FORM) {
        return previous.value;
      }
      if (!trip) {
        return EMPTY_FLIGHT_FORM;
      }
      return (
        this.unsentFlights.get(key) ?? fromTrip(trip, untracked(this.tripsService.localToday))
      );
    },
  });

  constructor() {
    effect(() => {
      const status = this.tripsService.status();
      if (status === 'empty') {
        void this.router.navigate(['/no-trips'], { replaceUrl: true });
      } else if (status === 'ready' && !this.trip()) {
        void this.router.navigate(['/trips'], { replaceUrl: true });
      }
    });
    effect(() => {
      const trip = this.trip();
      if (trip && matchesTrip(this.formValue(), trip, this.tripsService.localToday())) {
        this.unsentFlights.forget(this.formKey());
      }
    });
  }

  /** Only runs for changes made in the form, so an untouched form never counts as unsent. */
  protected changeForm(value: FlightFormValue): void {
    this.formValue.set(value);
    this.unsentFlights.keep(this.formKey(), value);
  }
}
