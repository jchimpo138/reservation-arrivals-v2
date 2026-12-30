import type { Routes } from '@angular/router';
import { authGuard, guestOnlyGuard, noTripsGuard, resortGuard } from './core/guards';
import { pageTitle } from './core/page-title';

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
    title: pageTitle('My Flights'),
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
    path: 'resorts',
    title: pageTitle('Resort Arrivals'),
    canActivate: [resortGuard],
    loadComponent: () =>
      import('./pages/resort-arrivals/resort-arrivals-page').then((m) => m.ResortArrivalsPage),
  },
  {
    path: 'resorts/:resortId',
    title: pageTitle('Resort Arrivals'),
    canActivate: [resortGuard],
    loadComponent: () =>
      import('./pages/resort-arrivals/resort-arrivals-page').then((m) => m.ResortArrivalsPage),
  },
  {
    path: 'admin',
    title: pageTitle('Admin'),
    canActivate: [authGuard],
    loadComponent: () => import('./pages/admin/admin-page').then((m) => m.AdminPage),
  },
  {
    path: 'admin/activity',
    title: pageTitle('Activity Log'),
    canActivate: [authGuard],
    loadComponent: () => import('./pages/admin/activity-page').then((m) => m.ActivityPage),
  },
  {
    path: '**',
    redirectTo: 'trips',
  },
];
