import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { User } from 'firebase/auth';
import type { InternationalTripDoc } from '../../../../shared/flight-info.schema';
import { buildSeedTrips } from '../../../../shared/trip-fixtures';
import { AuthService } from '../../core/auth-service';
import { OPEN_FLIGHT_FORM } from '../../core/open-flight-form';
import { PERSISTENT_UNCERTAINTY_MESSAGE } from '../../core/trip-status';
import {
  TRIPS_LOAD_ERROR_MESSAGE,
  type TripsLoadStatus,
  TripsService,
} from '../../core/trips-service';
import { TripsDashboardPage } from './trips-dashboard-page';

describe('TripsDashboardPage', () => {
  const localToday = '2026-12-27';

  function setup(
    initialStatus: TripsLoadStatus,
    initialTrips: InternationalTripDoc[],
    displayName: string | null = null,
    linkedLegID: string | null = null,
  ) {
    const status = signal<TripsLoadStatus>(initialStatus);
    const trips = signal<InternationalTripDoc[]>(initialTrips);
    const errorMessage = signal<string | null>(
      initialStatus === 'error' ? TRIPS_LOAD_ERROR_MESSAGE : null,
    );
    const nowMs = signal<number>(Date.parse('2026-12-27T18:00:00.000Z'));
    const retry = vi.fn();

    TestBed.configureTestingModule({
      imports: [TripsDashboardPage],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            user: signal({ displayName } as User),
            readLinkedLegID: async () => linkedLegID,
          },
        },
        {
          provide: TripsService,
          useValue: {
            status: status.asReadonly(),
            trips: trips.asReadonly(),
            errorMessage: errorMessage.asReadonly(),
            nowMs: nowMs.asReadonly(),
            localToday: computed(() => localToday),
            actionNeededTrips: computed(() =>
              trips().filter((t) => !t.arrivalConfirmed && !t.pickupDeclined),
            ),
            confirmedTrips: computed(() =>
              trips().filter((t) => t.arrivalConfirmed && !t.pickupDeclined),
            ),
            noPickupTrips: computed(() => trips().filter((t) => t.pickupDeclined)),
            retry,
          },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(TripsDashboardPage);
    return { fixture, retry, navigateSpy };
  }

  it('says why a magic link only shows one trip, and nothing of the sort after Google sign-in', async () => {
    const [trip] = buildSeedTrips(localToday);
    for (const linkedLegID of [trip.legID, null]) {
      const { fixture } = setup('ready', [trip], null, linkedLegID);
      await fixture.whenStable();
      const hint = (fixture.nativeElement as HTMLElement).querySelector('.banner-info');
      expect(hint?.textContent?.includes('only shows the trip it was made for') ?? false).toBe(
        linkedLegID !== null,
      );
      TestBed.resetTestingModule();
    }
  });

  it('renders Group 1 above Group 2, preserves confirmed summary on draft edits, and displays sticky uncertainty pill', async () => {
    const [trip1, trip2, trip3] = buildSeedTrips(localToday);
    const trip2FailedAfterTimeout: InternationalTripDoc = {
      ...trip2,
      submissionStatus: 'failed',
      hasUncertainPriorAttempt: true,
    };
    const trip3WithDraft: InternationalTripDoc = {
      ...trip3,
      lastAttemptedFlightDetails: {
        airline: 'United Airlines',
        flightNumber: 'ZZ422',
        arrivalDate: trip3.arrivalDate,
        arrivalTime: '18:00',
        numOfGuests: 4,
      },
    };

    const { fixture } = setup('ready', [trip1, trip2FailedAfterTimeout, trip3WithDraft]);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="trips-greeting"]')?.textContent).toContain(
      `Welcome, ${trip1.name}`,
    );

    const cards = Array.from(el.querySelectorAll('article.trip-card'));
    expect(cards.map((c) => c.getAttribute('data-leg-id'))).toEqual(['904218', '904295', '905104']);

    // Dates & reservation number stay visible on the card while extra details start collapsed
    const highlights = cards[0].querySelector('.trip-highlights')?.textContent ?? '';
    expect(highlights).toContain('Jan 3, 2027 – Jan 7, 2027');
    expect(highlights).toContain(`Res #${trip1.resID}`);
    expect(highlights).toContain(trip1.confirmationNumber);

    const detailsRegion = cards[0].querySelector<HTMLElement>('.details-collapse')!;
    const detailsToggle = cards[0].querySelector<HTMLButtonElement>('.details-toggle')!;
    expect(detailsRegion.classList.contains('open')).toBe(false);
    expect(detailsRegion.getAttribute('aria-hidden')).toBe('true');
    expect(detailsToggle.getAttribute('aria-expanded')).toBe('false');
    expect(cards[0].querySelector('.btn-primary')).not.toBeNull();

    detailsToggle.click();
    await fixture.whenStable();
    expect(detailsRegion.classList.contains('open')).toBe(true);
    expect(detailsRegion.getAttribute('aria-hidden')).toBe('false');
    expect(detailsToggle.getAttribute('aria-expanded')).toBe('true');

    expect(cards[0].textContent).toContain('Check-in within 7 days');
    expect(cards[0].textContent).toContain(trip1.name);
    expect(cards[0].textContent).toContain('Los Cabos International Airport (SJD)');
    expect(cards[2].textContent).toContain('Cancún International Airport (CUN)');
    expect(cards[1].textContent).toContain('Submission Failed — Action Needed');
    expect(cards[1].textContent).toContain(PERSISTENT_UNCERTAINTY_MESSAGE);

    // Group 2 keeps Flight Confirmed + original DL1482 summary + draft chip
    expect(cards[2].textContent).toContain('Flight Confirmed');
    expect(cards[2].textContent).toContain('DL1482');
    expect(el.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(cards[2].textContent).toContain('Change Not Confirmed');

    // The resort's own emails bring guests their link, so only Admin shows how one is made
    expect(el.textContent).not.toMatch(/magic link/i);
  });

  it('only says that all flights are set once every change is confirmed too', async () => {
    const [trip1, , trip3] = buildSeedTrips(localToday);
    const changed: InternationalTripDoc = {
      ...trip3,
      submissionStatus: 'uncertain_timeout',
      hasUncertainPriorAttempt: true,
      lastAttemptedFlightDetails: { ...trip3.flightDetails!, arrivalTime: '20:10' },
    };
    const greet = async (trips: InternationalTripDoc[]) => {
      TestBed.resetTestingModule();
      const { fixture } = setup('ready', trips);
      await fixture.whenStable();
      const greeting = (fixture.nativeElement as HTMLElement).querySelector('.greeting-stats');
      return greeting?.textContent?.replace(/\s+/g, ' ').trim();
    };
    const declined = { ...trip1, pickupDeclined: true };

    expect(await greet([trip3, declined])).toMatch(/All flights set$/);
    expect(await greet([changed, declined])).toMatch(/1 Change not confirmed$/);
    expect(await greet([changed, { ...changed, legID: 'other' }])).toMatch(
      /2 Changes not confirmed$/,
    );
    expect(await greet([changed, trip1])).toMatch(/Need flight info$/);
  });

  it('takes the guest straight to the form from "Edit Flight Info"', async () => {
    const [trip1, , trip3] = buildSeedTrips(localToday);
    const { fixture } = setup('ready', [trip3, { ...trip1, pickupDeclined: true }]);
    await fixture.whenStable();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const follow = (legID: string) => {
      const card = (fixture.nativeElement as HTMLElement).querySelector(`[data-leg-id="${legID}"]`);
      card?.querySelector<HTMLAnchorElement>('a.btn-primary')?.click();
      return navigate.mock.lastCall;
    };

    expect(follow('905104')?.[0].toString()).toBe('/trips/905104');
    expect(navigate.mock.lastCall?.[1]?.info).toBe(OPEN_FLIGHT_FORM);
    follow(trip1.legID);
    expect(navigate.mock.lastCall?.[1]?.info).toBeUndefined();
  });

  it('greets the person signed in, and says so if the trips are under another name', async () => {
    const [trip1, trip2] = buildSeedTrips(localToday).map((trip) => ({
      ...trip,
      name: 'Ana Test',
    }));
    const greet = async (trips: InternationalTripDoc[], displayName: string | null) => {
      TestBed.resetTestingModule();
      const { fixture } = setup('ready', trips, displayName);
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      return Array.from(el.querySelectorAll('.greeting-title, .booked-under'), (line) =>
        line.textContent?.replace(/\s+/g, ' ').trim(),
      );
    };

    const underAna = 'Reservations booked under Ana Test';
    expect(await greet([trip1, trip2], ' Ben Test ')).toEqual(['Welcome, Ben Test', underAna]);
    expect(await greet([trip1], 'Ben Test')).toEqual([
      'Welcome, Ben Test',
      'Reservation booked under Ana Test',
    ]);
    for (const ownName of ['Ana Test', 'ana test', null]) {
      expect(await greet([trip1, trip2], ownName)).toEqual([`Welcome, ${ownName ?? 'Ana Test'}`]);
    }
    // Never guesses between the guests on the trips
    expect(await greet([trip1, { ...trip2, name: 'Cy Test' }], null)).toEqual([
      'Welcome back',
      'Reservations booked under Ana Test and Cy Test',
    ]);
  });

  it('keeps trips that need no pickup in a group of their own', async () => {
    const [trip1, , trip3] = buildSeedTrips(localToday);
    const { fixture } = setup('ready', [trip1, { ...trip3, pickupDeclined: true }]);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const headings = Array.from(el.querySelectorAll('h2'), (h) => h.textContent?.trim());
    expect(headings).toEqual(['Action Needed — Flight Info Required (1)', 'No Pickup Needed (1)']);
    const card = el.querySelector('[data-leg-id="905104"]') as HTMLElement;
    expect(card.querySelector('.btn-primary')?.textContent?.trim()).toBe('Change Pickup Choice');
    expect(card.textContent).not.toContain('DL1482');
  });

  it('renders retryable error banner on error state without showing no-trips message', async () => {
    const { fixture, retry, navigateSpy } = setup('error', []);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain(TRIPS_LOAD_ERROR_MESSAGE);
    expect(el.textContent).not.toContain('Sorry, you have no upcoming trips.');
    expect(navigateSpy).not.toHaveBeenCalled();

    (el.querySelector('button') as HTMLButtonElement).click();
    expect(retry).toHaveBeenCalledOnce();
  });

  it('redirects to /no-trips only when status is empty', async () => {
    const { fixture, navigateSpy } = setup('empty', []);
    await fixture.whenStable();
    expect(navigateSpy).toHaveBeenCalledWith(['/no-trips'], { replaceUrl: true });
  });
});
