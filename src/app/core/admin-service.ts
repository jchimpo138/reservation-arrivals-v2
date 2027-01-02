import { inject, Service } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import type {
  ActivityEntry,
  GetActivityResponse,
  GetReservationsRequest,
  GetReservationsResponse,
  Reservation,
  SetAccountDisabledRequest,
  SetAccountDisabledResponse,
} from '../../../shared/flight-info.schema';
import { FIREBASE_SERVICES } from './firebase-client';

export type AdminResult<Data> =
  ({ readonly kind: 'ready' } & Data) | { readonly kind: 'denied' | 'error' };

export interface ActivityLog {
  readonly items: readonly ActivityEntry[];
}

/** A part of the reservations, and what it is a part of. */
export type ReservationsPage = Readonly<Omit<GetReservationsResponse, 'reservations'>> & {
  readonly items: readonly Reservation[];
};

/** What the Admin pages list and change. The server only answers to admins. */
@Service()
export class AdminService {
  private readonly firebase = inject(FIREBASE_SERVICES);

  /** The reservations at every resort, or those that match the filters, a page at a time. */
  loadReservations(request: GetReservationsRequest = {}): Promise<AdminResult<ReservationsPage>> {
    return this.load(
      'getReservations',
      ({ reservations, ...page }: GetReservationsResponse) => ({ items: reservations, ...page }),
      request,
    );
  }

  /** What happened lately to every guest's trips, newest first. */
  loadActivity(): Promise<AdminResult<ActivityLog>> {
    return this.load('getActivity', ({ entries }: GetActivityResponse) => ({ items: entries }));
  }

  /** Shuts the account that has this trip out, or lets it back in. Returns the legs of all its trips. */
  async setAccountDisabled(legID: string, disabled: boolean): Promise<readonly string[]> {
    const callable = httpsCallable<SetAccountDisabledRequest, SetAccountDisabledResponse>(
      this.firebase.functions,
      'setAccountDisabled',
    );
    return (await callable({ legID, disabled })).data.legIDs;
  }

  private async load<Response, Data>(
    functionName: string,
    read: (response: Response) => Data,
    request: object = {},
  ): Promise<AdminResult<Data>> {
    const callable = httpsCallable<object, Response>(this.firebase.functions, functionName);
    try {
      return { kind: 'ready', ...read((await callable(request)).data) };
    } catch (error: unknown) {
      const code = (error as { code?: unknown } | null)?.code;
      return { kind: code === 'functions/permission-denied' ? 'denied' : 'error' };
    }
  }
}
