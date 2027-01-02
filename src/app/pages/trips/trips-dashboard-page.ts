import { Component, computed, effect, inject, resource } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth-service';
import { TripsService } from '../../core/trips-service';
import { TripCard } from './trip-card';

const NAME_LIST = new Intl.ListFormat('en-US');

@Component({
  selector: 'app-trips-dashboard-page',
  imports: [TripCard],
  templateUrl: './trips-dashboard-page.html',
  styleUrl: './trips-dashboard-page.css',
})
export class TripsDashboardPage {
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  protected readonly tripsService = inject(TripsService);

  private readonly tripNames = computed(() => [
    ...new Set(this.tripsService.trips().map(({ name }) => name.trim())),
  ]);

  /** The person signed in. An account without a name gets its trips' name, if they all agree. */
  protected readonly customerName = computed(() => {
    const accountName = this.authService.user()?.displayName?.trim();
    if (accountName) {
      return accountName;
    }
    const [tripName, ...others] = this.tripNames();
    return others.length === 0 && tripName ? tripName : null;
  });

  /** The names on the trips, unless they are only the one that the page greets. */
  protected readonly bookedUnder = computed(() => {
    const greeted = this.customerName()?.toLowerCase();
    const names = this.tripNames();
    return names.some((name) => name.toLowerCase() !== greeted) ? NAME_LIST.format(names) : null;
  });

  /** Set if a magic link gave this login, which then has no other trip. */
  protected readonly linkedLegID = resource({
    params: () => this.authService.user() ?? undefined,
    loader: () => this.authService.readLinkedLegID(),
  });

  protected readonly totalTrips = computed(() => this.tripsService.trips().length);
  protected readonly actionNeededCount = computed(
    () => this.tripsService.actionNeededTrips().length,
  );
  protected readonly unconfirmedChangeCount = computed(
    () =>
      this.tripsService.confirmedTrips().filter((trip) => trip.lastAttemptedFlightDetails !== null)
        .length,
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
