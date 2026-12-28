import { TestBed } from '@angular/core/testing';
import {
  provideRouter,
  Router,
  UrlTree,
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
} from '@angular/router';
import type { User } from 'firebase/auth';
import { AuthService } from './auth-service';
import { authGuard, guestOnlyGuard, noTripsGuard, resortGuard } from './guards';
import { ResortsService } from './resorts-service';

describe('route guards', () => {
  const routeStub = { params: {} } as ActivatedRouteSnapshot;
  const stateStub = {} as RouterStateSnapshot;

  const load = vi.fn<ResortsService['load']>();

  function configureWithUser(user: User | null): Router {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            waitUntilReady: vi.fn().mockResolvedValue(user),
          },
        },
        { provide: ResortsService, useValue: { load } },
      ],
    });
    return TestBed.inject(Router);
  }

  it('authGuard redirects unauthenticated users to /login and allows authenticated users', async () => {
    const router1 = configureWithUser(null);
    const denied = await TestBed.runInInjectionContext(() => authGuard(routeStub, stateStub));
    expect(denied instanceof UrlTree).toBe(true);
    expect(router1.serializeUrl(denied as UrlTree)).toBe('/login');

    TestBed.resetTestingModule();
    configureWithUser({ uid: 'u-1' } as User);
    const allowed = await TestBed.runInInjectionContext(() => authGuard(routeStub, stateStub));
    expect(allowed).toBe(true);
  });

  it('resortGuard sends signed-out staff to a sign-in page that brings them back', async () => {
    const router = configureWithUser(null);
    const denied = await TestBed.runInInjectionContext(() => resortGuard(routeStub, stateStub));
    expect(router.serializeUrl(denied as UrlTree)).toBe('/login?for=resort');
    const oneResort = { params: { resortId: 'beach' } } as unknown as ActivatedRouteSnapshot;
    const deniedOne = await TestBed.runInInjectionContext(() => resortGuard(oneResort, stateStub));
    expect(router.serializeUrl(deniedOne as UrlTree)).toBe('/login?for=resort&resortId=beach');

    TestBed.resetTestingModule();
    configureWithUser({ uid: 'u-1' } as User);
    const allowed = await TestBed.runInInjectionContext(() => resortGuard(routeStub, stateStub));
    expect(allowed).toBe(true);
  });

  it('noTripsGuard takes resort staff to their arrivals and lets everyone else through', async () => {
    const router = configureWithUser({ uid: 'u-1' } as User);
    const run = () => TestBed.runInInjectionContext(() => noTripsGuard(routeStub, stateStub));

    const beach = { id: 'beach', name: 'Beach Resort' };
    load.mockResolvedValueOnce([beach]);
    expect(router.serializeUrl((await run()) as UrlTree)).toBe('/resorts/beach');
    load.mockResolvedValueOnce([]);
    expect(await run()).toBe(true);
    load.mockResolvedValueOnce([beach, { id: 'city', name: 'City Resort' }]); // A tester
    expect(await run()).toBe(true);

    // Signed out: authGuard answers, so there is no account to look up
    TestBed.resetTestingModule();
    configureWithUser(null);
    load.mockClear();
    expect(await run()).toBe(true);
    expect(load).not.toHaveBeenCalled();
  });

  it('guestOnlyGuard redirects authenticated users to /trips and allows guests', async () => {
    const router1 = configureWithUser({ uid: 'u-1' } as User);
    const redirected = await TestBed.runInInjectionContext(() =>
      guestOnlyGuard(routeStub, stateStub)
    );
    expect(redirected instanceof UrlTree).toBe(true);
    expect(router1.serializeUrl(redirected as UrlTree)).toBe('/trips');

    TestBed.resetTestingModule();
    configureWithUser(null);
    const allowed = await TestBed.runInInjectionContext(() =>
      guestOnlyGuard(routeStub, stateStub)
    );
    expect(allowed).toBe(true);
  });
});
