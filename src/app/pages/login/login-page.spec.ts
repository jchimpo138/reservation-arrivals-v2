import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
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
    const signInWithPassword = vi.fn<(...login: string[]) => Promise<unknown>>(signInImpl);
    const createPasswordAccount = vi.fn<AuthService['createPasswordAccount']>().mockResolvedValue();
    const resendConfirmationLink = vi
      .fn<AuthService['resendConfirmationLink']>()
      .mockResolvedValue();
    const emailPasswordLink = vi.fn<AuthService['emailPasswordLink']>().mockResolvedValue();
    const status = signal<TripsLoadStatus>('idle');
    const findStaffPage = vi.fn<ResortsService['findStaffPage']>().mockResolvedValue(null);
    const wake = vi.fn<WakeUpService['wake']>();
    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            signInWithGoogle,
            signInWithPassword,
            createPasswordAccount,
            resendConfirmationLink,
            emailPasswordLink,
          },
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
    return {
      fixture,
      signInWithGoogle,
      signInWithPassword,
      createPasswordAccount,
      resendConfirmationLink,
      emailPasswordLink,
      navigateSpy,
      status,
      findStaffPage,
      wake,
    };
  }

  function findPasswordForm(fixture: ComponentFixture<LoginPage>) {
    const details = (fixture.nativeElement as HTMLElement).querySelector('details')!;
    const [email, password] = details.querySelectorAll('input');
    const signIn = details.querySelector<HTMLButtonElement>('[type="submit"]')!;
    const enter = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    const press = async (label: string) => {
      const buttons = Array.from(details.querySelectorAll('button'));
      buttons.find((button) => button.textContent?.trim() === label)!.click();
      await fixture.whenStable();
    };
    const read = (selector: string) => details.querySelector(selector)?.textContent?.trim();
    return { details, email, password, signIn, enter, press, read };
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
      expect(el.querySelector('details')).toBeNull(); // A password doesn't open resort pages

      (el.querySelector('button') as HTMLButtonElement).click();
      await fixture.whenStable();
      expect(navigateSpy).toHaveBeenCalledWith(page);
      TestBed.resetTestingModule();
    }
  });

  it('signs in with email and password, and opens /trips', async () => {
    const { fixture, signInWithPassword, navigateSpy, status } = setup(() =>
      Promise.resolve({ uid: 'u-1' }),
    );
    status.set('ready');
    await fixture.whenStable();
    const { details, email, password, signIn, enter } = findPasswordForm(fixture);
    expect(details.open).toBe(false);

    for (const [field, problem] of [
      [email, 'Please enter your email address.'],
      [email, 'Please enter a full email address'],
      [password, 'Please enter your password.'],
    ] as const) {
      signIn.click();
      await fixture.whenStable();
      expect(details.querySelector('[role="alert"]')?.textContent).toContain(problem);
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(details.querySelectorAll('[aria-invalid]')).toHaveLength(1);
      enter(email, email.value ? 'guest@example.com' : 'guest');
    }
    expect(signInWithPassword).not.toHaveBeenCalled();

    enter(password, 'a good password');
    signIn.click();
    await fixture.whenStable();
    expect(signInWithPassword).toHaveBeenCalledExactlyOnceWith(
      'guest@example.com',
      'a good password',
    );
    expect(details.querySelector('[role="alert"]')).toBeNull();
    expect(navigateSpy).toHaveBeenCalledExactlyOnceWith(['/trips']);
  });

  it('never says which of email and password is wrong', async () => {
    for (const code of ['invalid-credential', 'user-not-found']) {
      const { fixture, navigateSpy } = setup(() => Promise.reject({ code: `auth/${code}` }));
      await fixture.whenStable();
      const { details, email, password, signIn, enter } = findPasswordForm(fixture);
      enter(email, 'guest@example.com');
      enter(password, 'a wrong password');
      signIn.click();
      await fixture.whenStable();
      expect(details.querySelector('[role="alert"]')?.textContent).toContain("don't match");
      expect(signIn.getAttribute('aria-disabled')).toBe('false');
      expect(navigateSpy).not.toHaveBeenCalled();
      TestBed.resetTestingModule();
    }
  });

  it('creates an account, then waits at the sign-in until the address is confirmed', async () => {
    const { fixture, createPasswordAccount, signInWithPassword } = setup(() => Promise.resolve());
    await fixture.whenStable();
    const { details, email, password, enter, press, read } = findPasswordForm(fixture);
    await press('Create an Account');
    expect(read('h3')).toBe('Create your account');
    expect(password.autocomplete).toBe('new-password'); // Has the browser suggest one
    expect(read(`#${password.getAttribute('aria-describedby')}`)).toBe('At least 8 characters.');

    enter(email, 'guest@example.com');
    enter(password, '7 chars');
    await press('Create Account');
    expect(read('[role="alert"]')).toBe('Please choose at least 8 characters.');
    expect(createPasswordAccount).not.toHaveBeenCalled();

    enter(password, 'a good password');
    createPasswordAccount.mockRejectedValueOnce(new Error('network'));
    await press('Create Account');
    expect(read('[role="alert"]')).toContain('Unable to create your account right now.');
    expect(read('h3')).toBe('Create your account');

    await press('Create Account');
    expect(createPasswordAccount).toHaveBeenLastCalledWith('guest@example.com', 'a good password');
    expect(read('[role="status"]')).toContain('We sent a link to guest@example.com.');
    expect(read('[type="submit"]')).toBe('Sign In');
    expect(details.querySelector('h3')).toBeNull();
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it('takes a guest who already has an account to the sign-in, and says so', async () => {
    const { fixture, createPasswordAccount } = setup(() => Promise.resolve());
    await fixture.whenStable();
    const { details, email, password, enter, press, read } = findPasswordForm(fixture);
    await press('Create an Account');
    enter(email, 'guest@example.com');
    enter(password, 'a good password');
    await fixture.whenStable(); // Firebase never answers before the page has caught up
    createPasswordAccount.mockRejectedValueOnce({ code: 'auth/email-already-in-use' });
    await press('Create Account');
    expect(read('[role="alert"]')).toContain('You already have an account');
    expect(read('[type="submit"]')).toBe('Sign In');
    expect(details.querySelector('h3')).toBeNull();
    expect(email.value).toBe('guest@example.com');
    expect(password.value).toBe(''); // Their account has another one, or none
  });

  it('sends the link to confirm the address again to a guest who signs in too soon', async () => {
    const { fixture, resendConfirmationLink, signInWithPassword, navigateSpy } = setup(() =>
      Promise.reject({ code: 'auth/unverified-email' }),
    );
    await fixture.whenStable();
    const { email, password, enter, press, read } = findPasswordForm(fixture);
    enter(email, 'guest@example.com');
    enter(password, 'a good password');
    await press('Sign In');
    expect(read('[role="alert"]')).toContain('Please confirm your email address first.');
    expect(navigateSpy).not.toHaveBeenCalled();

    resendConfirmationLink.mockRejectedValueOnce({ code: 'auth/too-many-requests' });
    await press('Send the Link Again');
    expect(read('[role="alert"]')).toContain('Too many attempts.');

    await press('Send the Link Again'); // Still there
    expect(resendConfirmationLink).toHaveBeenLastCalledWith('guest@example.com', 'a good password');
    expect(read('[role="alert"]')).toBeUndefined();
    expect(read('[role="status"]')).toContain('We sent a link to guest@example.com.');

    signInWithPassword.mockRejectedValue({ code: 'auth/wrong-password' });
    await press('Sign In');
    expect(read('[role="status"]')).toBeUndefined();
    await expect(press('Send the Link Again')).rejects.toThrow(); // Not about that any more
  });

  it('emails a link to choose a new password, for which the email is enough', async () => {
    const { fixture, emailPasswordLink } = setup(() => Promise.resolve(), { with: 'password' });
    await fixture.whenStable();
    const { details, email, password, enter, press, read } = findPasswordForm(fixture);
    expect(details.open).toBe(true); // Where the link leads back to

    enter(password, 'a wrong password');
    await press('Forgot password?');
    expect(details.querySelectorAll('input')).toHaveLength(1);
    await press('Email Me a Link');
    expect(read('[role="alert"]')).toBe('Please enter your email address.');
    enter(email, 'guest@example.com');
    emailPasswordLink.mockRejectedValueOnce({ code: 'auth/too-many-requests' });
    await press('Email Me a Link');
    expect(read('[role="alert"]')).toContain('Too many attempts.');

    await press('Email Me a Link');
    expect(emailPasswordLink).toHaveBeenLastCalledWith('guest@example.com');
    expect(read('[role="status"]')).toContain('If there is an account for guest@example.com');
    expect(findPasswordForm(fixture).password.value).toBe(''); // The old one is of no use
  });

  it('goes back to the sign-in with the email kept, and ignores a double-click', async () => {
    const { fixture } = setup(() => Promise.resolve());
    await fixture.whenStable();
    const { details, email, enter, press, read } = findPasswordForm(fixture);
    enter(email, 'guest@example.com');
    await press('Create an Account');
    for (const selector of ['.text-button', '[type="submit"]']) {
      const secondClick = new MouseEvent('click', { detail: 2, bubbles: true, cancelable: true });
      details.querySelector(selector)!.dispatchEvent(secondClick);
      await fixture.whenStable();
    }
    expect(read('h3')).toBe('Create your account');
    expect(details.querySelector('[role="alert"]')).toBeNull(); // Nor was the form sent

    await press('Back to Sign In');
    expect(details.querySelector('h3')).toBeNull();
    expect(email.value).toBe('guest@example.com');
  });

  it('has a card for the dev team', async () => {
    const { fixture } = setup(() => Promise.resolve());
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.dev-card h2')?.textContent).toBe('Dev team reviewing the app?');
    expect(el.querySelector('.dev-card p')?.textContent?.trim()).toBe(
      'Use your company account with Google sign-in for full admin access.',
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
      expect(text).toContain('Use your reviewers.example account');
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
