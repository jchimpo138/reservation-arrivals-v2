import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { AuthService } from './auth-service';
import { ResortsService } from './resorts-service';

export const authGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const user = await authService.waitUntilReady();
  return user !== null ? true : router.createUrlTree(['/login']);
};

/** Like `authGuard`, but the sign-in page then speaks to resort staff and brings them back. */
export const resortGuard: CanActivateFn = async (route) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const user = await authService.waitUntilReady();
  return user !== null
    ? true
    : router.createUrlTree(['/login'], {
        queryParams: { for: 'resort', resortId: route.params['resortId'] },
      });
};

/** Takes resort staff to their arrivals instead of telling them that they have no trips. */
export const noTripsGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const resortsService = inject(ResortsService);
  const router = inject(Router);
  const user = await authService.waitUntilReady();
  const resorts = user !== null ? await resortsService.load(user.uid) : [];
  return resorts.length === 1 ? router.createUrlTree(['/resorts', resorts[0].id]) : true;
};

export const guestOnlyGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const user = await authService.waitUntilReady();
  return user === null ? true : router.createUrlTree(['/trips']);
};
