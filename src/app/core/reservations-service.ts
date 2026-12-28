import { inject, Service } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import type { GetReservationsResponse, Reservation } from '../../../shared/flight-info.schema';
import { FIREBASE_SERVICES } from './firebase-client';

export type ReservationsResult =
  | { readonly kind: 'ready'; readonly reservations: readonly Reservation[] }
  | { readonly kind: 'denied' }
  | { readonly kind: 'error' };

@Service()
export class ReservationsService {
  private readonly firebase = inject(FIREBASE_SERVICES);

  /** Every reservation at every resort. */
  async load(): Promise<ReservationsResult> {
    const callable = httpsCallable<void, GetReservationsResponse>(
      this.firebase.functions,
      'getReservations',
    );
    try {
      return { kind: 'ready', reservations: (await callable()).data.reservations };
    } catch (error: unknown) {
      const code = (error as { code?: unknown } | null)?.code;
      return { kind: code === 'functions/permission-denied' ? 'denied' : 'error' };
    }
  }
}
