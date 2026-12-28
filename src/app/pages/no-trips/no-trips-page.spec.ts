import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthService } from '../../core/auth-service';
import { TRIPS_LOAD_ERROR_MESSAGE, type TripsLoadStatus, TripsService } from '../../core/trips-service';
import { NoTripsPage } from './no-trips-page';

describe('NoTripsPage', () => {
  function setup(initialStatus: TripsLoadStatus) {
    const status = signal<TripsLoadStatus>(initialStatus);
    const errorMessage = signal<string | null>(
      initialStatus === 'error' ? TRIPS_LOAD_ERROR_MESSAGE : null
    );
    const retry = vi.fn();
    const signOut = vi.fn().mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      imports: [NoTripsPage],
      providers: [
        provideRouter([]),
        {
          provide: TripsService,
          useValue: {
            status: status.asReadonly(),
            errorMessage: errorMessage.asReadonly(),
            retry,
          },
        },
        {
          provide: AuthService,
          useValue: { signOut },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(NoTripsPage);
    return { fixture, retry, signOut, navigateSpy };
  }

  it('renders exact no-trips message when status is empty', async () => {
    const { fixture } = setup('empty');
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Sorry, you have no upcoming trips.'
    );
  });

  it('renders retryable error banner instead of no-trips copy when status is error', async () => {
    const { fixture } = setup('error');
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain(TRIPS_LOAD_ERROR_MESSAGE);
    expect(text).not.toContain('Sorry, you have no upcoming trips.');
  });

  it('redirects to /trips when user has active trips (status ready)', async () => {
    const { fixture, navigateSpy } = setup('ready');
    await fixture.whenStable();
    expect(navigateSpy).toHaveBeenCalledWith(['/trips'], { replaceUrl: true });
  });
});
