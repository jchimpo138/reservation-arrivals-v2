import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { AuthService } from './auth.service';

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
  return user !== null ? true : router.createUrlTree(['/login'], { queryParams: { for: 'resort' } });
};

export const guestOnlyGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const user = await authService.waitUntilReady();
  return user === null ? true : router.createUrlTree(['/trips']);
};
