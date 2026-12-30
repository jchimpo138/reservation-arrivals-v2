import { inject, Service } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import type {
  ActivityEntry,
  GetActivityResponse,
  GetReservationsResponse,
  Reservation,
} from '../../../shared/flight-info.schema';
import { FIREBASE_SERVICES } from './firebase-client';

export type AdminListResult<T> =
  | { readonly kind: 'ready'; readonly items: readonly T[] }
  | { readonly kind: 'denied' }
  | { readonly kind: 'error' };

/** What the Admin pages list. The server only answers to admins. */
@Service()
export class AdminService {
  private readonly firebase = inject(FIREBASE_SERVICES);

  /** Every reservation at every resort. */
  loadReservations(): Promise<AdminListResult<Reservation>> {
    return this.load<GetReservationsResponse, Reservation>(
      'getReservations',
      ({ reservations }) => reservations,
    );
  }

  /** What happened lately to every guest's trips, newest first. */
  loadActivity(): Promise<AdminListResult<ActivityEntry>> {
    return this.load<GetActivityResponse, ActivityEntry>('getActivity', ({ entries }) => entries);
  }

  private async load<Response, T>(
    functionName: string,
    readItems: (response: Response) => readonly T[],
  ): Promise<AdminListResult<T>> {
    const callable = httpsCallable<void, Response>(this.firebase.functions, functionName);
    try {
      return { kind: 'ready', items: readItems((await callable()).data) };
    } catch (error: unknown) {
      const code = (error as { code?: unknown } | null)?.code;
      return { kind: code === 'functions/permission-denied' ? 'denied' : 'error' };
    }
  }
}
