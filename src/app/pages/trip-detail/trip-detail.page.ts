import { Component, computed, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import {
  getTripCardStatusView,
  PERSISTENT_UNCERTAINTY_MESSAGE,
} from '../../core/trip-status';
import { TripsService } from '../../core/trips.service';

@Component({
  selector: 'app-trip-detail-page',
  imports: [RouterLink],
  template: `
    <p class="back-nav">
      <a routerLink="/trips">← Back to All Trips</a>
    </p>

    @switch (tripsService.status()) {
      @case ('loading') {
        <section class="card">
          <p role="status">Loading reservation details…</p>
        </section>
      }
      @case ('idle') {
        <section class="card">
          <p role="status">Loading reservation details…</p>
        </section>
      }
      @case ('error') {
        <section class="card">
          <h2>Unable to load reservation</h2>
          <div class="banner banner-danger" role="alert">
            {{ tripsService.errorMessage() }}
          </div>
          <button type="button" class="btn btn-primary" (click)="tripsService.retry()">
            Try Again
          </button>
        </section>
      }
      @case ('ready') {
        @if (trip(); as currentTrip) {
          @let statusView = statusViewForTrip();
          <article class="card">
            <div class="header-row">
              <div>
                <h2>{{ currentTrip.resortName }}</h2>
                <p class="sub">{{ currentTrip.destination }} · Confirmation {{ currentTrip.confirmationNumber }}</p>
              </div>
              @if (statusView) {
                <span [class]="'badge badge-' + statusView.primaryBadge.tone">
                  {{ statusView.primaryBadge.label }}
                </span>
              }
            </div>

            @if (statusView?.showPersistentUncertaintyPill) {
              <div class="banner banner-warning" role="status">
                {{ uncertaintyMessage }}
              </div>
            }

            <p>
              <strong>Stay:</strong> {{ currentTrip.arrivalDate }} to {{ currentTrip.departureDate }}
              ({{ currentTrip.numOfNights }} nights) · <strong>Party:</strong> {{ currentTrip.numInParty }} guests
            </p>
            <p><strong>Resort Pickup Address:</strong> {{ currentTrip.resortAddress }}</p>

            @if (currentTrip.flightDetails; as confirmed) {
              <div class="banner banner-success">
                Confirmed flight: <strong>{{ confirmed.airline }} {{ confirmed.flightNumber }}</strong>
                arriving {{ confirmed.arrivalDate }} at {{ confirmed.arrivalTime }} (Destination Local Time)
                for {{ confirmed.numOfGuests }} guest(s).
              </div>
            }

            <p class="phase-note">
              Flight Details submission &amp; edit form will be completed in Phase 6.
            </p>
          </article>
        }
      }
      @default {
        <p role="status">Redirecting…</p>
      }
    }
  `,
  styles: `
    .back-nav {
      margin: 0 0 1rem;
    }
    .header-row {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 0.75rem;
    }
    .header-row h2 {
      margin: 0;
    }
    .sub {
      margin: 0.25rem 0 1rem;
      color: #4b5563;
    }
    .phase-note {
      color: #4b5563;
      font-style: italic;
    }
  `,
})
export class TripDetailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly tripsService = inject(TripsService);
  protected readonly uncertaintyMessage = PERSISTENT_UNCERTAINTY_MESSAGE;

  private readonly legId = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('legID') ?? '')),
    { initialValue: this.route.snapshot.paramMap.get('legID') ?? '' }
  );

  protected readonly trip = computed(() => {
    const id = this.legId();
    return id ? this.tripsService.findTrip(id) : undefined;
  });

  protected readonly statusViewForTrip = computed(() => {
    const current = this.trip();
    if (!current) {
      return null;
    }
    return getTripCardStatusView(
      current,
      this.tripsService.nowMs(),
      this.tripsService.localToday()
    );
  });

  constructor() {
    effect(() => {
      const status = this.tripsService.status();
      if (status === 'empty') {
        void this.router.navigate(['/no-trips'], { replaceUrl: true });
        return;
      }
      if (status === 'ready' && !this.trip()) {
        void this.router.navigate(['/trips'], { replaceUrl: true });
      }
    });
  }
}
