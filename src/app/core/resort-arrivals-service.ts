import { inject, Service } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import {
  formatLocalIsoDate,
  type GetResortArrivalsRequest,
  type ResortArrivals,
} from '../../../shared/flight-info.schema';
import { FIREBASE_SERVICES } from './firebase-client';

export type ResortArrivalsResult =
  | { readonly kind: 'ready'; readonly arrivals: ResortArrivals }
  | { readonly kind: 'denied' }
  | { readonly kind: 'error' };

@Service()
export class ResortArrivalsService {
  private readonly firebase = inject(FIREBASE_SERVICES);

  /** Whether the signed-in account belongs to a resort's staff. */
  async hasAccess(): Promise<boolean> {
    return (await this.load(formatLocalIsoDate())).kind === 'ready';
  }

  async load(clientLocalDate: string): Promise<ResortArrivalsResult> {
    const callable = httpsCallable<GetResortArrivalsRequest, ResortArrivals>(
      this.firebase.functions,
      'getResortArrivals',
    );
    try {
      return { kind: 'ready', arrivals: (await callable({ clientLocalDate })).data };
    } catch (error: unknown) {
      const code = (error as { code?: unknown } | null)?.code;
      return { kind: code === 'functions/permission-denied' ? 'denied' : 'error' };
    }
  }
}
