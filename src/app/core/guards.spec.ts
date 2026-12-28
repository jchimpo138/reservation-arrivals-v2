import { TestBed } from '@angular/core/testing';
import {
  provideRouter,
  Router,
  UrlTree,
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
} from '@angular/router';
import type { User } from 'firebase/auth';
import { AuthService } from './auth.service';
import { authGuard, guestOnlyGuard } from './guards';

describe('route guards', () => {
  const routeStub = {} as ActivatedRouteSnapshot;
  const stateStub = {} as RouterStateSnapshot;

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
