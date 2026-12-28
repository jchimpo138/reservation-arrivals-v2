import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import type { InternationalTripDoc } from '../../../../shared/flight-info.schema';
import { buildSeedTrips } from '../../../../shared/trip-fixtures';
import {
  TRIPS_LOAD_ERROR_MESSAGE,
  type TripsLoadStatus,
  TripsService,
} from '../../core/trips.service';
import { TripDetailPage } from './trip-detail.page';

describe('TripDetailPage', () => {
  const localToday = '2026-12-27';
  const seedTrips = buildSeedTrips(localToday, '2026-12-27T12:00:00.000Z');

  function setup(options: {
    legID: string;
    status: TripsLoadStatus;
    trips?: InternationalTripDoc[];
  }) {
    const status = signal<TripsLoadStatus>(options.status);
    const trips = signal<InternationalTripDoc[]>(options.trips ?? seedTrips);
    const errorMessage = signal<string | null>(
      options.status === 'error' ? TRIPS_LOAD_ERROR_MESSAGE : null
    );
    const nowMs = signal<number>(Date.parse('2026-12-27T18:00:00.000Z'));
    const retry = vi.fn();

    TestBed.configureTestingModule({
      imports: [TripDetailPage],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of(convertToParamMap({ legID: options.legID })),
            snapshot: {
              paramMap: convertToParamMap({ legID: options.legID }),
            },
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
            findTrip: (id: string) => trips().find((t) => t.legID === id),
            retry,
          },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(TripDetailPage);
    return { fixture, retry, navigateSpy };
  }

  it('renders resort context and confirmed flight summary for a valid owned legID', async () => {
    const { fixture, navigateSpy } = setup({ legID: '905104', status: 'ready' });
    await fixture.whenStable();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Wyndham Grand Cancun');
    expect(text).toContain('DL1482');
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('redirects to /trips when legID does not match any active user trip', async () => {
    const { fixture, navigateSpy } = setup({ legID: 'nonexistent-leg', status: 'ready' });
    await fixture.whenStable();
    expect(navigateSpy).toHaveBeenCalledWith(['/trips'], { replaceUrl: true });
  });

  it('redirects to /no-trips when status is empty and renders retry banner on error', async () => {
    const emptyCase = setup({ legID: '904218', status: 'empty', trips: [] });
    await emptyCase.fixture.whenStable();
    expect(emptyCase.navigateSpy).toHaveBeenCalledWith(['/no-trips'], { replaceUrl: true });

    TestBed.resetTestingModule();
    const errorCase = setup({ legID: '904218', status: 'error', trips: [] });
    await errorCase.fixture.whenStable();
    const el = errorCase.fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain(TRIPS_LOAD_ERROR_MESSAGE);
    (el.querySelector('button') as HTMLButtonElement).click();
    expect(errorCase.retry).toHaveBeenCalledOnce();
  });
});
