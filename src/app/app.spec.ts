import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { User } from 'firebase/auth';
import { APP_TITLE } from '../../shared/flight-info.schema';
import { App } from './app';
import { AuthService } from './core/auth-service';
import { ResortsService } from './core/resorts-service';
import { WakeUpService } from './core/wake-up-service';

@Component({
  selector: 'app-stub-magic',
  template: `<p id="magic-stub">Magic Link Ready</p>`,
})
class StubMagicComponent {}

@Component({
  selector: 'app-stub-login',
  template: `<p id="login-stub">Login Page</p>`,
})
class StubLoginComponent {}

describe('App', () => {
  const userSignal = signal<User | null>(null);
  const authReadySignal = signal<boolean>(false);
  const signOutFailedSignal = signal<boolean>(false);
  const signOut = vi.fn<() => Promise<void>>();

  function configureWithRoutes(extraRoutes: Parameters<typeof provideRouter>[0] = []) {
    userSignal.set(null);
    authReadySignal.set(false);
    signOutFailedSignal.set(false);
    signOut.mockReset().mockResolvedValue(undefined);
    return TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(extraRoutes),
        {
          provide: AuthService,
          useValue: {
            user: userSignal.asReadonly(),
            authReady: authReadySignal.asReadonly(),
            signOutFailed: signOutFailedSignal.asReadonly(),
            signOut,
          },
        },
        { provide: ResortsService, useValue: { load: async () => null } },
        { provide: WakeUpService, useValue: { wakeFor: () => undefined } },
      ],
    }).compileComponents();
  }

  it('should create the app shell and render title while hiding Sign Out when signed out', async () => {
    await configureWithRoutes();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent?.trim()).toBe(APP_TITLE);
    expect(compiled.querySelector('.sign-out-btn')).toBeNull();
  });

  it('says in the header that the site is a demo, signed in or not', async () => {
    await configureWithRoutes();
    const fixture = TestBed.createComponent(App);
    const stamp = () =>
      (fixture.nativeElement as HTMLElement).querySelector('header .demo-stamp')?.textContent;
    await fixture.whenStable();
    expect(stamp()).toBe('For Demo Use Only');
    userSignal.set({ email: 'traveler@example.com' } as User);
    await fixture.whenStable();
    expect(stamp()).toBe('For Demo Use Only');
  });

  it('offers dark mode in the header, signed in or not', async () => {
    await configureWithRoutes();
    const fixture = TestBed.createComponent(App);
    const label = () =>
      (fixture.nativeElement as HTMLElement)
        .querySelector('header app-theme-toggle button')
        ?.getAttribute('aria-label');
    await fixture.whenStable();
    expect(label()).toBe('Switch to dark mode');
    userSignal.set({ email: 'traveler@example.com' } as User);
    await fixture.whenStable();
    expect(label()).toBe('Switch to dark mode');
  });

  it('should display user email and Sign Out button when authenticated', async () => {
    await configureWithRoutes();
    userSignal.set({ email: 'traveler@example.com' } as User);
    authReadySignal.set(true);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('traveler@example.com');
    expect(compiled.querySelector('.sign-out-btn')?.textContent?.trim()).toBe('Sign Out');
  });

  it('says when signing out failed, and keeps keyboard focus on the button', async () => {
    await configureWithRoutes([{ path: 'login', component: StubLoginComponent }]);
    userSignal.set({ email: 'traveler@example.com' } as User);
    authReadySignal.set(true);
    let settle!: () => void;
    signOut.mockReturnValueOnce(new Promise((resolve) => (settle = resolve)));
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector('.sign-out-btn') as HTMLButtonElement;
    expect(el.querySelector('[role="alert"]')).toBeNull();

    button.focus();
    button.click();
    await fixture.whenStable();
    expect(button.textContent?.trim()).toBe('Signing out…');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click(); // Ignored while the first one is running
    expect(signOut).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(button);

    signOutFailedSignal.set(true);
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      "We couldn't sign you out. Please try again.",
    );
    settle();
    await fixture.whenStable();
  });

  it('does NOT redirect cold-start signed-out visitors opening a slow lazy /magic-link route to /login', async () => {
    await configureWithRoutes([
      { path: 'login', component: StubLoginComponent },
      {
        path: 'magic-link',
        loadComponent: async () => {
          await new Promise((resolve) => setTimeout(resolve, 60));
          return StubMagicComponent;
        },
      },
    ]);

    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    // Start navigating to lazy /magic-link#... while router.url is still '/'
    const navPromise = router.navigateByUrl('/magic-link#coldstart123');
    // Auth finishes resolving as signed-out mid-chunk-load (while router.url is still '/')
    authReadySignal.set(true);
    await fixture.whenStable();

    await navPromise;
    await fixture.whenStable();

    expect(router.url).toBe('/magic-link#coldstart123');
    expect((fixture.nativeElement as HTMLElement).querySelector('#magic-stub')).not.toBeNull();
  });

  it('moves keyboard focus to the new page after navigating, but not on the first load', async () => {
    await configureWithRoutes([
      { path: 'login', title: 'Sign In', component: StubLoginComponent },
      { path: 'magic-link', title: 'Reservation Link', component: StubMagicComponent },
      { path: 'resorts/:resortId', component: StubMagicComponent },
    ]);
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const main = (fixture.nativeElement as HTMLElement).querySelector('main');

    await router.navigateByUrl('/login');
    await fixture.whenStable();
    expect(document.activeElement).toBe(document.body);

    await router.navigateByUrl('/magic-link');
    await fixture.whenStable();
    expect(document.activeElement).toBe(main);
    expect(document.title).toBe('Reservation Link');

    // Also from one resort to the next, where the page itself stays
    await router.navigateByUrl('/resorts/one');
    await fixture.whenStable();
    main?.blur();
    await router.navigateByUrl('/resorts/two');
    await fixture.whenStable();
    expect(document.activeElement).toBe(main);
  });

  it('says when a page could not be loaded, and links to it for a fresh start', async () => {
    await configureWithRoutes([
      { path: 'login', component: StubLoginComponent },
      {
        path: 'admin',
        loadComponent: () => Promise.reject(new TypeError('Failed to fetch the module')),
      },
    ]);
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(App);
    await router.navigateByUrl('/login');
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const alert = () => el.querySelector('[role="alert"]');
    expect(alert()).toBeNull();

    await router.navigateByUrl('/admin').catch(() => undefined);
    await fixture.whenStable();
    expect(alert()?.textContent).toContain("We couldn't open that page.");
    expect(alert()?.querySelector('a')?.getAttribute('href')).toBe('/admin');
    expect(document.activeElement).toBe(alert());
    expect(el.querySelector('#login-stub')).not.toBeNull(); // Nothing on the page is lost

    await router.navigateByUrl('/login?again');
    await fixture.whenStable();
    expect(alert()).toBeNull();
  });

  it('redirects protected routes to /login when another tab signs an active user out, while leaving /magic-link untouched', async () => {
    await configureWithRoutes();
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/trips');

    userSignal.set({ uid: 'u-1', email: 'traveler@example.com' } as User);
    authReadySignal.set(true);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    expect(navigateSpy).not.toHaveBeenCalled();

    // Another browser tab signs out -> onAuthStateChanged sets user to null
    userSignal.set(null);
    await fixture.whenStable();
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], { replaceUrl: true });

    // The same goes after signing out failed here
    navigateSpy.mockClear();
    userSignal.set({ uid: 'u-1' } as User);
    await fixture.whenStable();
    signOut.mockRejectedValueOnce(new Error('storage is blocked'));
    await expect(fixture.componentInstance['signOut']()).rejects.toThrow('storage is blocked');
    await fixture.whenStable();
    expect(navigateSpy).not.toHaveBeenCalled();
    userSignal.set(null);
    await fixture.whenStable();
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], { replaceUrl: true });

    // Confirm /magic-link#... is NOT redirected away on sign-out
    navigateSpy.mockClear();
    vi.spyOn(router, 'url', 'get').mockReturnValue('/magic-link#abc');
    userSignal.set({ uid: 'u-1' } as User);
    await fixture.whenStable();
    userSignal.set(null);
    await fixture.whenStable();
    expect(navigateSpy).not.toHaveBeenCalled();
  });
});
