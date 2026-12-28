import type { Routes } from '@angular/router';
import { authGuard, guestOnlyGuard, resortGuard } from './core/guards';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'trips',
  },
  {
    path: 'login',
    canActivate: [guestOnlyGuard],
    loadComponent: () =>
      import('./pages/login/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'magic-link',
    loadComponent: () =>
      import('./pages/magic-link/magic-link.page').then((m) => m.MagicLinkPage),
  },
  {
    path: 'no-trips',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/no-trips/no-trips.page').then((m) => m.NoTripsPage),
  },
  {
    path: 'trips',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/trips/trips-dashboard.page').then((m) => m.TripsDashboardPage),
  },
  {
    path: 'trips/:legID',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/trip-detail/trip-detail.page').then((m) => m.TripDetailPage),
  },
  {
    path: 'resort',
    canActivate: [resortGuard],
    loadComponent: () =>
      import('./pages/resort-arrivals/resort-arrivals.page').then((m) => m.ResortArrivalsPage),
  },
  {
    path: '**',
    redirectTo: 'trips',
  },
];
