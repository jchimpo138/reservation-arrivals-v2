import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { AuthService } from '../../core/auth-service';
import { type TripsLoadStatus, TripsService } from '../../core/trips-service';
import { LoginPage } from './login-page';

describe('LoginPage', () => {
  function setup(signInImpl: () => Promise<unknown>, queryParams = {}) {
    const signInWithGoogle = vi.fn(signInImpl);
    const status = signal<TripsLoadStatus>('idle');
    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { signInWithGoogle },
        },
        { provide: TripsService, useValue: { status } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(queryParams) } },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(LoginPage);
    return { fixture, signInWithGoogle, navigateSpy, status };
  }

  it('waits for the trips after Google sign-in, then opens /trips', async () => {
    const { fixture, signInWithGoogle, navigateSpy, status } = setup(() =>
      Promise.resolve({ uid: 'u-1' })
    );
    await fixture.whenStable();

    const btn = (fixture.nativeElement as HTMLElement).querySelector(
      'button'
    ) as HTMLButtonElement;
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

  it('speaks to resort staff and returns them to the resort page they asked for', async () => {
    for (const [queryParams, page] of [
      [{ for: 'resort' }, ['/resorts']],
      [{ for: 'resort', resortId: 'beach' }, ['/resorts', 'beach']],
    ] as const) {
      const { fixture, navigateSpy } = setup(() => Promise.resolve({ uid: 'u-1' }), queryParams);
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('h2')?.textContent).toContain("your resort's arrivals");

      (el.querySelector('button') as HTMLButtonElement).click();
      await fixture.whenStable();
      expect(navigateSpy).toHaveBeenCalledWith(page);
      TestBed.resetTestingModule();
    }
  });

  it('tells guests before they sign in that testers will see their name', async () => {
    const { fixture } = setup(() => Promise.resolve());
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Any Google account gets a sample trip');
    expect(text).toContain('can see your name and what you enter');
  });

  it('says how long a reservation link works', async () => {
    const { fixture } = setup(() => Promise.resolve());
    await fixture.whenStable();
    const note = (fixture.nativeElement as HTMLElement).querySelector('.auth-footnote');
    const text = note?.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('through your check-out day in case of flight delay.');
    expect(text).not.toContain('anytime');
  });

  it('displays cancellation message when Google popup is closed by user', async () => {
    const { fixture, navigateSpy } = setup(() =>
      Promise.reject({ code: 'auth/popup-closed-by-user' })
    );
    await fixture.whenStable();

    ((fixture.nativeElement as HTMLElement).querySelector('button') as HTMLButtonElement).click();
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Sign-in was cancelled.');
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('displays generic sign-in error and re-enables button on failure', async () => {
    const { fixture } = setup(() => Promise.reject(new Error('network')));
    await fixture.whenStable();

    const btn = (fixture.nativeElement as HTMLElement).querySelector(
      'button'
    ) as HTMLButtonElement;
    btn.click();
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Unable to complete Google sign-in right now.'
    );
    expect(btn.disabled).toBe(false);
  });
});
