import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth-service';
import { ResortsService } from '../../core/resorts-service';
import { type TripsLoadStatus, TripsService } from '../../core/trips-service';
import { WakeUpService } from '../../core/wake-up-service';
import { LoginPage } from './login-page';

describe('LoginPage', () => {
  function setup(signInImpl: () => Promise<unknown>, queryParams = {}) {
    const signInWithGoogle = vi.fn(signInImpl);
    const status = signal<TripsLoadStatus>('idle');
    const findStaffPage = vi.fn<ResortsService['findStaffPage']>().mockResolvedValue(null);
    const wake = vi.fn<WakeUpService['wake']>();
    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { signInWithGoogle },
        },
        { provide: TripsService, useValue: { status } },
        { provide: ResortsService, useValue: { findStaffPage } },
        { provide: WakeUpService, useValue: { wake } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(queryParams) } },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(LoginPage);
    return { fixture, signInWithGoogle, navigateSpy, status, findStaffPage, wake };
  }

  it('wakes what signing in needs first, while the visitor picks an account', () => {
    const { wake, signInWithGoogle } = setup(() => Promise.resolve({ uid: 'u-1' }));
    expect(wake).toHaveBeenCalledExactlyOnceWith('getResorts', 'ensureReviewerTrips');
    expect(signInWithGoogle).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    const staff = setup(() => Promise.resolve({ uid: 'staff-1' }), { for: 'resort' });
    expect(staff.wake).toHaveBeenCalledExactlyOnceWith(
      'getResorts',
      'ensureReviewerTrips',
      'getResortArrivals',
    );
  });

  it('waits for the trips after Google sign-in, then opens /trips', async () => {
    const { fixture, signInWithGoogle, navigateSpy, status } = setup(() =>
      Promise.resolve({ uid: 'u-1' }),
    );
    await fixture.whenStable();

    const btn = (fixture.nativeElement as HTMLElement).querySelector('button') as HTMLButtonElement;
    btn.click();
    await fixture.whenStable();

    expect(signInWithGoogle).toHaveBeenCalledOnce();
    status.set('loading');
    await fixture.whenStable();
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(btn.textContent).toContain('Signing in…');

    status.set('ready');
    await fixture.whenStable();
    expect(navigateSpy).toHaveBeenCalledWith(['/trips']);
  });

  it('skips the trips page for an account without trips, but not when loading them failed', async () => {
    for (const [loaded, page] of [
      ['empty', '/no-trips'],
      ['error', '/trips'],
    ] as const) {
      const { fixture, navigateSpy, status } = setup(() => Promise.resolve({ uid: 'u-1' }));
      await fixture.whenStable();
      (fixture.nativeElement as HTMLElement).querySelector('button')?.click();
      status.set(loaded);
      await fixture.whenStable();
      expect(navigateSpy).toHaveBeenCalledWith([page]);
      TestBed.resetTestingModule();
    }
  });

  it('takes resort staff straight to their own resort, whatever they asked for', async () => {
    for (const queryParams of [{}, { for: 'resort', resortId: 'another' }]) {
      const { fixture, navigateSpy, status, findStaffPage } = setup(
        () => Promise.resolve({ uid: 'staff-1' }),
        queryParams,
      );
      findStaffPage.mockResolvedValue(['/resorts', 'beach']);
      status.set('ready'); // Even if they have trips of their own
      await fixture.whenStable();
      (fixture.nativeElement as HTMLElement).querySelector('button')?.click();
      await fixture.whenStable();
      expect(findStaffPage).toHaveBeenCalledWith('staff-1');
      expect(navigateSpy).toHaveBeenCalledExactlyOnceWith(['/resorts', 'beach']);
      TestBed.resetTestingModule();
    }
  });

  it('speaks to resort staff and returns them to the resort page they asked for', async () => {
    for (const [queryParams, page] of [
      [{ for: 'resort' }, ['/resorts']],
      [{ for: 'resort', resortId: 'beach' }, ['/resorts', 'beach']],
    ] as const) {
      const { fixture, navigateSpy } = setup(() => Promise.resolve({ uid: 'u-1' }), queryParams);
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('h2')?.textContent).toContain("your resort's arrivals");
      expect(el.querySelector('.dev-card')).toBeNull();

      (el.querySelector('button') as HTMLButtonElement).click();
      await fixture.whenStable();
      expect(navigateSpy).toHaveBeenCalledWith(page);
      TestBed.resetTestingModule();
    }
  });

  it('has a card for the dev team', async () => {
    const { fixture } = setup(() => Promise.resolve());
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.dev-card h2')?.textContent).toBe('Dev team reviewing the app?');
    expect(el.querySelector('.dev-card p')?.textContent?.trim()).toBe(
      'Use your company Google account for full admin access.',
    );
  });

  it("names the dev team's email domain when the private settings have it", async () => {
    const settings = environment as { reviewerDomain?: string };
    const original = settings.reviewerDomain;
    settings.reviewerDomain = 'reviewers.example';
    try {
      const { fixture } = setup(() => Promise.resolve());
      await fixture.whenStable();
      const text = (fixture.nativeElement as HTMLElement).querySelector('.dev-card p')?.textContent;
      expect(text?.trim()).toBe('Use your reviewers.example account for full admin access.');
    } finally {
      settings.reviewerDomain = original;
    }
  });

  it('displays cancellation message when Google popup is closed by user', async () => {
    const { fixture, navigateSpy } = setup(() =>
      Promise.reject({ code: 'auth/popup-closed-by-user' }),
    );
    await fixture.whenStable();

    ((fixture.nativeElement as HTMLElement).querySelector('button') as HTMLButtonElement).click();
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Sign-in was cancelled.');
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('says so when the account is disabled, as trying again would not help', async () => {
    const { fixture, navigateSpy } = setup(() => Promise.reject({ code: 'auth/user-disabled' }));
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector('button')!.click();
    await fixture.whenStable();

    expect(el.textContent).toContain('This account is disabled.');
    expect(el.textContent).not.toContain('Please try again');
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('displays generic sign-in error and re-enables button on failure', async () => {
    const { fixture } = setup(() => Promise.reject(new Error('network')));
    await fixture.whenStable();

    const btn = (fixture.nativeElement as HTMLElement).querySelector('button') as HTMLButtonElement;
    btn.click();
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Unable to complete Google sign-in right now.',
    );
    expect(btn.disabled).toBe(false);
  });
});
