import { DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import {
  addDaysToIsoDate,
  formatLocalIsoDate,
  type ResortArrivals,
  type ResortPickup,
} from '../../../../shared/flight-info.schema';
import { AuthService } from '../../core/auth.service';
import { LocalTimePipe } from '../../core/local-time.pipe';
import { ResortArrivalsService } from '../../core/resort-arrivals.service';

export const REFRESH_INTERVAL_MS = 60_000;

interface PickupDay {
  readonly date: string;
  readonly label: string;
  readonly guests: number;
  readonly pickups: ResortPickup[];
}

@Component({
  selector: 'app-resort-arrivals-page',
  imports: [DatePipe, LocalTimePipe],
  host: { '(document:visibilitychange)': 'refreshIfVisible()' },
  template: `
    @switch (status()) {
      @case ('loading') {
        <section class="card">
          <p role="status">Loading upcoming arrivals…</p>
        </section>
      }
      @case ('denied') {
        <section class="card" aria-labelledby="denied-heading">
          <h2 id="denied-heading">No resort access</h2>
          <p>
            This page is for resort staff, and this account isn't set up for a resort. If you have a
            work account, sign out and sign in with that one.
          </p>
        </section>
      }
      @case ('error') {
        <section class="card" aria-labelledby="error-heading">
          <h2 id="error-heading">Unable to load arrivals</h2>
          <div class="banner banner-danger" role="alert">
            Couldn't load upcoming arrivals. Please try again.
          </div>
          <button type="button" class="btn btn-primary" (click)="retry()">Try Again</button>
        </section>
      }
      @case ('ready') {
        @if (arrivals(); as data) {
          <div class="page-header">
            <div>
              <h2>{{ data.resortName }}</h2>
              <p class="sub">
                Upcoming arrivals
                @if (data.arrivalAirport) {
                  · {{ data.arrivalAirport }}
                }
              </p>
            </div>
            <div class="refresh">
              <span class="sub">Updated {{ updatedAt() | localTime }}</span>
              <button type="button" class="btn btn-secondary" (click)="refresh()">
                {{ refreshing() ? 'Refreshing…' : 'Refresh' }}
              </button>
            </div>
          </div>

          @if (refreshFailed()) {
            <div class="banner banner-warning" role="status">
              Couldn't refresh the list. It may be out of date.
            </div>
          }

          <section aria-labelledby="pickups-heading">
            <h3 id="pickups-heading">Upcoming Pickups ({{ data.pickups.length }})</h3>
            @for (day of days(); track day.date) {
              <h4>
                {{ day.label }}{{ day.date | date: 'EEEE, MMMM d' }}
                <span class="sub">
                  · {{ day.pickups.length }} {{ day.pickups.length === 1 ? 'pickup' : 'pickups' }},
                  {{ day.guests }} {{ day.guests === 1 ? 'guest' : 'guests' }}
                </span>
              </h4>
              <ul class="arrival-list">
                @for (pickup of day.pickups; track $index) {
                  <li class="card arrival">
                    <p class="when">{{ pickup.flight.arrivalTime | localTime }}</p>
                    <p>
                      <strong>{{ pickup.flight.flightNumber }}</strong>
                      <br />{{ pickup.flight.airline }}
                    </p>
                    <p>
                      <strong>
                        {{ pickup.flight.numOfGuests }}
                        {{ pickup.flight.numOfGuests === 1 ? 'guest' : 'guests' }}
                      </strong>
                    </p>
                    <p>
                      {{ pickup.confirmationNumber }}
                      <br />Check-in {{ pickup.checkInDate | date: 'MMM d' }}
                    </p>
                    @if (pickup.flight.comments) {
                      <p class="notes">Notes: {{ pickup.flight.comments }}</p>
                    }
                    @if (pickup.hasUnconfirmedDetails) {
                      <p class="notes">
                        <span class="badge badge-warning">
                          Guest is changing this flight. New details not confirmed.
                        </span>
                      </p>
                    }
                  </li>
                }
              </ul>
            } @empty {
              <p>No confirmed flights yet.</p>
            }
          </section>

          <section aria-labelledby="awaiting-heading">
            <h3 id="awaiting-heading">
              Waiting for Flight Details ({{ data.awaitingDetails.length }})
            </h3>
            @if (data.awaitingDetails.length > 0) {
              <ul class="arrival-list">
                @for (booking of data.awaitingDetails; track $index) {
                  <li class="card arrival">
                    <p class="when">{{ booking.checkInDate | date: 'MMM d' }}</p>
                    <p>Check-in</p>
                    <p>
                      <strong>
                        {{ booking.numInParty }}
                        {{ booking.numInParty === 1 ? 'guest' : 'guests' }}
                      </strong>
                    </p>
                    <p>{{ booking.confirmationNumber }}</p>
                    @if (booking.hasUnconfirmedDetails) {
                      <p class="notes">
                        <span class="badge badge-warning">
                          Guest has entered a flight. Details not confirmed.
                        </span>
                      </p>
                    }
                  </li>
                }
              </ul>
            } @else {
              <p>Nobody is missing flight details.</p>
            }
          </section>
        }
      }
    }
  `,
  styles: `
    h2,
    .arrival p {
      margin: 0;
    }
    h3 {
      margin: 1.75rem 0 0.5rem;
      font-size: 1.15rem;
    }
    h4 {
      margin: 1.1rem 0 0.5rem;
      font-size: 1rem;
    }
    .sub {
      margin: 0.2rem 0 0;
      color: #4b5563;
      font-size: 0.95rem;
      font-weight: 400;
    }
    .page-header,
    .refresh {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
    }
    .page-header {
      margin-bottom: 1rem;
    }
    .arrival-list {
      display: grid;
      gap: 0.6rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .arrival {
      display: grid;
      grid-template-columns: 6.5rem 1.4fr 1fr 1.4fr;
      gap: 0.4rem 1rem;
      padding: 0.85rem 1.1rem;
      overflow-wrap: anywhere;
    }
    .when {
      font-size: 1.15rem;
      font-weight: 700;
    }
    .arrival .notes {
      grid-column: 2 / -1;
      white-space: pre-line;
    }
    @media (max-width: 600px) {
      .arrival {
        grid-template-columns: 1fr 1fr;
      }
      .arrival .notes {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class ResortArrivalsPage {
  private readonly service = inject(ResortArrivalsService);
  private readonly authService = inject(AuthService);

  protected readonly status = signal<'loading' | 'ready' | 'denied' | 'error'>('loading');
  protected readonly arrivals = signal<ResortArrivals | null>(null);
  protected readonly updatedAt = signal('');
  protected readonly refreshing = signal(false);
  protected readonly refreshFailed = signal(false);
  private readonly today = signal(formatLocalIsoDate());

  protected readonly days = computed<PickupDay[]>(() => {
    const today = this.today();
    const labels: Record<string, string> = {
      [today]: 'Today, ',
      [addDaysToIsoDate(today, 1)]: 'Tomorrow, ',
    };
    const byDate = new Map<string, ResortPickup[]>();
    for (const pickup of this.arrivals()?.pickups ?? []) {
      const { arrivalDate } = pickup.flight;
      byDate.set(arrivalDate, [...(byDate.get(arrivalDate) ?? []), pickup]);
    }
    return [...byDate].map(([date, pickups]) => ({
      date,
      label: labels[date] ?? '',
      guests: pickups.reduce((sum, { flight }) => sum + flight.numOfGuests, 0),
      pickups,
    }));
  });

  /** Identifies the newest request, so a slow reply for an earlier account is dropped. */
  private latestRequest = 0;

  constructor() {
    const uid = computed(() => this.authService.user()?.uid ?? null);
    effect(() => {
      const signedIn = uid() !== null;
      untracked(() => {
        this.latestRequest += 1;
        this.arrivals.set(null);
        this.status.set('loading');
        if (signedIn) {
          void this.load();
        }
      });
    });

    const timer = setInterval(() => this.refreshIfVisible(), REFRESH_INTERVAL_MS);
    inject(DestroyRef).onDestroy(() => {
      this.latestRequest += 1;
      clearInterval(timer);
    });
  }

  protected retry(): void {
    this.status.set('loading');
    void this.load();
  }

  protected refresh(): void {
    if (!this.refreshing()) {
      void this.load();
    }
  }

  protected refreshIfVisible(): void {
    if (document.visibilityState === 'visible' && this.status() === 'ready') {
      this.refresh();
    }
  }

  private async load(): Promise<void> {
    const request = ++this.latestRequest;
    const today = formatLocalIsoDate();
    this.refreshing.set(true);
    const result = await this.service.load(today);
    if (request !== this.latestRequest) {
      return;
    }

    this.refreshing.set(false);
    this.refreshFailed.set(result.kind === 'error');
    if (result.kind === 'ready') {
      this.today.set(today);
      this.arrivals.set(result.arrivals);
      this.updatedAt.set(new Date().toTimeString().slice(0, 5));
      this.status.set('ready');
    } else if (result.kind === 'denied') {
      this.arrivals.set(null);
      this.status.set('denied');
    } else if (this.arrivals() === null) {
      this.status.set('error');
    }
  }
}
