import { Component, computed, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth-service';
import { TripsService } from '../../core/trips-service';
import { TripCard } from './trip-card';

@Component({
  selector: 'app-trips-dashboard-page',
  imports: [TripCard],
  templateUrl: './trips-dashboard-page.html',
  styleUrl: './trips-dashboard-page.css',
})
export class TripsDashboardPage {
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService, { optional: true });
  protected readonly tripsService = inject(TripsService);

  protected readonly customerName = computed(() => {
    const tripName = this.tripsService
      .trips()
      .map((trip) => trip.name.trim())
      .find((name) => name.length > 0);
    if (tripName) {
      return tripName;
    }
    return this.authService?.user()?.displayName?.trim() || null;
  });

  protected readonly totalTrips = computed(() => this.tripsService.trips().length);
  protected readonly actionNeededCount = computed(
    () => this.tripsService.actionNeededTrips().length,
  );

  protected readonly groups = computed(() =>
    [
      {
        id: 'group-action-heading',
        heading: 'Action Needed — Flight Info Required',
        trips: this.tripsService.actionNeededTrips(),
      },
      {
        id: 'group-confirmed-heading',
        heading: 'Confirmed Trips',
        trips: this.tripsService.confirmedTrips(),
      },
      {
        id: 'group-no-pickup-heading',
        heading: 'No Pickup Needed',
        trips: this.tripsService.noPickupTrips(),
      },
    ].filter((group) => group.trips.length > 0),
  );

  constructor() {
    effect(() => {
      if (this.tripsService.status() === 'empty') {
        void this.router.navigate(['/no-trips'], { replaceUrl: true });
      }
    });
  }
}
