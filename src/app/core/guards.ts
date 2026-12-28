import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { AuthService } from './auth-service';
import { ResortArrivalsService } from './resort-arrivals-service';

export const authGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const user = await authService.waitUntilReady();
  return user !== null ? true : router.createUrlTree(['/login']);
};

/** Like `authGuard`, but the sign-in page then speaks to resort staff and brings them back. */
export const resortGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const user = await authService.waitUntilReady();
  return user !== null
    ? true
    : router.createUrlTree(['/login'], { queryParams: { for: 'resort' } });
};

/** Takes resort staff to their arrivals instead of telling them that they have no trips. */
export const noTripsGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const resortArrivals = inject(ResortArrivalsService);
  const router = inject(Router);
  const user = await authService.waitUntilReady();
  return user !== null && (await resortArrivals.hasAccess())
    ? router.createUrlTree(['/resort'])
    : true;
};

export const guestOnlyGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const user = await authService.waitUntilReady();
  return user === null ? true : router.createUrlTree(['/trips']);
};
