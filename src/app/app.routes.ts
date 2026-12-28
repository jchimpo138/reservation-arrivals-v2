import type { Routes } from '@angular/router';
import { APP_TITLE } from '../../shared/flight-info.schema';
import { authGuard, guestOnlyGuard, noTripsGuard, resortGuard } from './core/guards';

function pageTitle(page: string): string {
  return `${page} | ${APP_TITLE}`;
}

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'trips',
  },
  {
    path: 'login',
    title: pageTitle('Sign In'),
    canActivate: [guestOnlyGuard],
    loadComponent: () =>
      import('./pages/login/login-page').then((m) => m.LoginPage),
  },
  {
    path: 'magic-link',
    title: pageTitle('Reservation Link'),
    loadComponent: () =>
      import('./pages/magic-link/magic-link-page').then((m) => m.MagicLinkPage),
  },
  {
    path: 'no-trips',
    title: pageTitle('No Upcoming Trips'),
    canActivate: [authGuard, noTripsGuard],
    loadComponent: () =>
      import('./pages/no-trips/no-trips-page').then((m) => m.NoTripsPage),
  },
  {
    path: 'trips',
    title: pageTitle('Your Trips'),
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/trips/trips-dashboard-page').then((m) => m.TripsDashboardPage),
  },
  {
    path: 'trips/:legID',
    title: pageTitle('Flight Details'),
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/trip-detail/trip-detail-page').then((m) => m.TripDetailPage),
  },
  {
    path: 'resort',
    title: pageTitle('Resort Arrivals'),
    canActivate: [resortGuard],
    loadComponent: () =>
      import('./pages/resort-arrivals/resort-arrivals-page').then((m) => m.ResortArrivalsPage),
  },
  {
    path: '**',
    redirectTo: 'trips',
  },
];
