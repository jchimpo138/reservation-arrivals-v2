import { Component, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { InternationalTripDoc } from '../../../../shared/flight-info.schema';
import { LocalTimePipe } from '../../core/local-time.pipe';
import { MagicLinkService } from '../../core/magic-link.service';
import {
  getTripCardStatusView,
  PERSISTENT_UNCERTAINTY_MESSAGE,
  type TripCardStatusView,
} from '../../core/trip-status';
import { TripsService } from '../../core/trips.service';

interface MagicLinkCopyState {
  readonly status: 'generating' | 'ready' | 'error';
  readonly url?: string;
  readonly copied?: boolean;
  readonly message?: string;
}

@Component({
  selector: 'app-trips-dashboard-page',
  imports: [LocalTimePipe, RouterLink],
  template: `
    @switch (tripsService.status()) {
      @case ('loading') {
        <section class="card" aria-live="polite">
          <p role="status">Loading your upcoming international trips…</p>
        </section>
      }
      @case ('idle') {
        <section class="card" aria-live="polite">
          <p role="status">Loading your upcoming international trips…</p>
        </section>
      }
      @case ('error') {
        <section class="card" aria-labelledby="trips-error-heading">
          <h2 id="trips-error-heading">Unable to load reservations</h2>
          <div class="banner banner-danger" role="alert">
            {{ tripsService.errorMessage() }}
          </div>
          <button type="button" class="btn btn-primary" (click)="tripsService.retry()">
            Try Again
          </button>
        </section>
      }
      @case ('ready') {
        <div class="dashboard">
          @if (tripsService.actionNeededTrips().length > 0) {
            <section class="trip-group" aria-labelledby="group-action-heading">
              <h2 id="group-action-heading">
                Action Needed — Flight Info Required ({{ tripsService.actionNeededTrips().length }})
              </h2>
              <div class="trip-list">
                @for (trip of tripsService.actionNeededTrips(); track trip.legID) {
                  @let statusView = statusViewFor(trip);
                  <article class="card trip-card" [attr.data-leg-id]="trip.legID">
                    <div class="trip-card-header">
                      <div>
                        <h3 class="resort-name">{{ trip.resortName }}</h3>
                        <p class="destination">{{ trip.destination }} · {{ trip.developer }}</p>
                      </div>
                      <div class="badge-row">
                        <span [class]="badgeClass(statusView.primaryBadge.tone)">
                          {{ statusView.primaryBadge.label }}
                        </span>
                        @if (statusView.showUrgencyChip) {
                          <span class="badge badge-urgency">Check-in within 7 days</span>
                        }
                      </div>
                    </div>

                    @if (statusView.showPersistentUncertaintyPill) {
                      <div class="banner banner-warning" role="status">
                        {{ uncertaintyMessage }}
                      </div>
                    }

                    <dl class="trip-meta">
                      <div>
                        <dt>Confirmation #</dt>
                        <dd>{{ trip.confirmationNumber }} (Res #{{ trip.resID }} · Leg {{ trip.legID }})</dd>
                      </div>
                      <div>
                        <dt>Stay Dates</dt>
                        <dd>{{ trip.arrivalDate }} to {{ trip.departureDate }} ({{ trip.numOfNights }} nights)</dd>
                      </div>
                      <div>
                        <dt>Party &amp; Room</dt>
                        <dd>
                          {{ trip.numInParty }} guests ({{ trip.numOfAdults }} adults, {{ trip.numOfChildren }} children) · {{ trip.roomType }}
                        </dd>
                      </div>
                      <div>
                        <dt>Resort Address</dt>
                        <dd>{{ trip.resortAddress }}</dd>
                      </div>
                      <div>
                        <dt>Arrival Airport</dt>
                        <dd>{{ trip.arrivalAirport }}</dd>
                      </div>
                    </dl>

                    <div class="card-actions">
                      <a [routerLink]="['/trips', trip.legID]" class="btn btn-primary">
                        Submit Flight Details
                      </a>
                      <button
                        type="button"
                        class="btn btn-secondary"
                        [disabled]="magicLinkStateFor(trip.legID)?.status === 'generating'"
                        (click)="onCopyMagicLink(trip.legID)"
                      >
                        {{
                          magicLinkStateFor(trip.legID)?.status === 'generating'
                            ? 'Generating Link…'
                            : 'Copy Customer Magic Link'
                        }}
                      </button>
                    </div>

                    @if (magicLinkStateFor(trip.legID); as mlState) {
                      @if (mlState.status === 'ready' && mlState.url) {
                        <div class="magic-link-output banner banner-info" role="status">
                          <p class="magic-link-msg">{{ mlState.message }}</p>
                          <label class="sr-only" [attr.for]="'ml-url-' + trip.legID">
                            Customer magic link URL
                          </label>
                          <input
                            [id]="'ml-url-' + trip.legID"
                            type="text"
                            readonly
                            class="magic-link-input"
                            [value]="mlState.url"
                          />
                        </div>
                      } @else if (mlState.status === 'error') {
                        <div class="magic-link-output banner banner-danger" role="alert">
                          {{ mlState.message }}
                        </div>
                      }
                    }
                  </article>
                }
              </div>
            </section>
          }

          @if (tripsService.confirmedTrips().length > 0) {
            <section class="trip-group" aria-labelledby="group-confirmed-heading">
              <h2 id="group-confirmed-heading">
                Confirmed Trips ({{ tripsService.confirmedTrips().length }})
              </h2>
              <div class="trip-list">
                @for (trip of tripsService.confirmedTrips(); track trip.legID) {
                  @let statusView = statusViewFor(trip);
                  <article class="card trip-card" [attr.data-leg-id]="trip.legID">
                    <div class="trip-card-header">
                      <div>
                        <h3 class="resort-name">{{ trip.resortName }}</h3>
                        <p class="destination">{{ trip.destination }} · {{ trip.developer }}</p>
                      </div>
                      <div class="badge-row">
                        <span [class]="badgeClass(statusView.primaryBadge.tone)">
                          {{ statusView.primaryBadge.label }}
                        </span>
                        @if (statusView.secondaryChip; as secondary) {
                          <span [class]="badgeClass(secondary.tone)">
                            {{ secondary.label }}
                          </span>
                        }
                      </div>
                    </div>

                    @if (statusView.showPersistentUncertaintyPill) {
                      <div class="banner banner-warning" role="status">
                        {{ uncertaintyMessage }}
                      </div>
                    }

                    <dl class="trip-meta">
                      <div>
                        <dt>Confirmation #</dt>
                        <dd>{{ trip.confirmationNumber }} (Res #{{ trip.resID }} · Leg {{ trip.legID }})</dd>
                      </div>
                      <div>
                        <dt>Stay Dates</dt>
                        <dd>{{ trip.arrivalDate }} to {{ trip.departureDate }} ({{ trip.numOfNights }} nights)</dd>
                      </div>
                      <div>
                        <dt>Party &amp; Room</dt>
                        <dd>
                          {{ trip.numInParty }} guests ({{ trip.numOfAdults }} adults, {{ trip.numOfChildren }} children) · {{ trip.roomType }}
                        </dd>
                      </div>
                      <div>
                        <dt>Resort Address</dt>
                        <dd>{{ trip.resortAddress }}</dd>
                      </div>
                      <div>
                        <dt>Arrival Airport</dt>
                        <dd>{{ trip.arrivalAirport }}</dd>
                      </div>
                    </dl>

                    @if (trip.flightDetails; as confirmed) {
                      <section class="confirmed-summary" aria-label="Confirmed flight details">
                        <h4>Confirmed Flight Details</h4>
                        <p>
                          <strong>{{ confirmed.airline }}</strong> ·
                          Flight <strong>{{ confirmed.flightNumber }}</strong> ·
                          Arriving <strong>{{ confirmed.arrivalDate }}</strong> at
                          <strong>{{ confirmed.arrivalTime | localTime }}</strong> (Destination Local Time) ·
                          <strong>{{ confirmed.numOfGuests }}</strong> guest(s)
                        </p>
                        @if (confirmed.comments) {
                          <p class="confirmed-comments">Notes: {{ confirmed.comments }}</p>
                        }
                      </section>
                    }

                    <div class="card-actions">
                      <a [routerLink]="['/trips', trip.legID]" class="btn btn-primary">
                        Edit Flight Info
                      </a>
                      <button
                        type="button"
                        class="btn btn-secondary"
                        [disabled]="magicLinkStateFor(trip.legID)?.status === 'generating'"
                        (click)="onCopyMagicLink(trip.legID)"
                      >
                        {{
                          magicLinkStateFor(trip.legID)?.status === 'generating'
                            ? 'Generating Link…'
                            : 'Copy Customer Magic Link'
                        }}
                      </button>
                    </div>

                    @if (magicLinkStateFor(trip.legID); as mlState) {
                      @if (mlState.status === 'ready' && mlState.url) {
                        <div class="magic-link-output banner banner-info" role="status">
                          <p class="magic-link-msg">{{ mlState.message }}</p>
                          <label class="sr-only" [attr.for]="'ml-url-' + trip.legID">
                            Customer magic link URL
                          </label>
                          <input
                            [id]="'ml-url-' + trip.legID"
                            type="text"
                            readonly
                            class="magic-link-input"
                            [value]="mlState.url"
                          />
                        </div>
                      } @else if (mlState.status === 'error') {
                        <div class="magic-link-output banner banner-danger" role="alert">
                          {{ mlState.message }}
                        </div>
                      }
                    }
                  </article>
                }
              </div>
            </section>
          }
        </div>
      }
      @default {
        <p role="status">Checking your upcoming trips…</p>
      }
    }
  `,
  styles: `
    .dashboard {
      display: flex;
      flex-direction: column;
      gap: 2rem;
    }
    .trip-group h2 {
      margin: 0 0 0.85rem;
      font-size: 1.2rem;
    }
    .trip-list {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .trip-card-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 0.75rem;
      margin-bottom: 0.85rem;
    }
    .resort-name {
      margin: 0;
      font-size: 1.1rem;
    }
    .destination {
      margin: 0.2rem 0 0;
      color: #4b5563;
      font-size: 0.95rem;
    }
    .badge-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
    .trip-meta {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 0.65rem 1.25rem;
      margin: 0 0 1rem;
    }
    .trip-meta dt {
      font-size: 0.8rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: #4b5563;
    }
    .trip-meta dd {
      margin: 0.15rem 0 0;
      font-size: 0.95rem;
    }
    .confirmed-summary {
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      border-radius: 5px;
      padding: 0.75rem 0.9rem;
      margin-bottom: 1rem;
    }
    .confirmed-summary h4 {
      margin: 0 0 0.3rem;
      font-size: 0.9rem;
      color: #166534;
    }
    .confirmed-summary p {
      margin: 0.2rem 0;
    }
    .confirmed-comments {
      color: #374151;
      font-size: 0.9rem;
    }
    .card-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .magic-link-output {
      margin-top: 0.85rem;
      margin-bottom: 0;
    }
    .magic-link-msg {
      margin: 0 0 0.45rem;
      font-size: 0.9rem;
    }
    .magic-link-input {
      width: 100%;
      padding: 0.4rem 0.55rem;
      border: 1px solid #93c5fd;
      border-radius: 4px;
      background: #ffffff;
      font-size: 0.85rem;
    }
  `,
})
export class TripsDashboardPage {
  private readonly router = inject(Router);
  private readonly magicLinkService = inject(MagicLinkService);
  protected readonly tripsService = inject(TripsService);

  protected readonly uncertaintyMessage = PERSISTENT_UNCERTAINTY_MESSAGE;
  private readonly magicLinkStates = signal<Record<string, MagicLinkCopyState>>({});

  constructor() {
    effect(() => {
      if (this.tripsService.status() === 'empty') {
        void this.router.navigate(['/no-trips'], { replaceUrl: true });
      }
    });
  }

  protected statusViewFor(trip: InternationalTripDoc): TripCardStatusView {
    return getTripCardStatusView(
      trip,
      this.tripsService.nowMs(),
      this.tripsService.localToday()
    );
  }

  protected badgeClass(tone: string): string {
    return `badge badge-${tone}`;
  }

  protected magicLinkStateFor(legID: string): MagicLinkCopyState | undefined {
    return this.magicLinkStates()[legID];
  }

  protected async onCopyMagicLink(legID: string): Promise<void> {
    this.setMagicLinkState(legID, { status: 'generating' });
    try {
      const created = await this.magicLinkService.createMagicLink(legID);
      let copied = false;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(created.url);
          copied = true;
        } catch {
          copied = false;
        }
      }

      this.setMagicLinkState(legID, {
        status: 'ready',
        url: created.url,
        copied,
        message: copied
          ? 'Single-use customer magic link copied to clipboard (expires in 15 minutes):'
          : 'Single-use customer magic link generated (expires in 15 minutes — copy below):',
      });
    } catch {
      this.setMagicLinkState(legID, {
        status: 'error',
        message: 'Could not generate a customer magic link right now. Please try again.',
      });
    }
  }

  private setMagicLinkState(legID: string, state: MagicLinkCopyState): void {
    this.magicLinkStates.update((current) => ({
      ...current,
      [legID]: state,
    }));
  }
}
