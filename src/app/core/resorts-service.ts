import { inject, Service } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import type { GetResortsResponse, ResortLink } from '../../../shared/flight-info.schema';
import { FIREBASE_SERVICES } from './firebase-client';

@Service()
export class ResortsService {
  private readonly firebase = inject(FIREBASE_SERVICES);
  private cached: { uid: string; resorts: Promise<readonly ResortLink[]> } | null = null;

  /** The resorts whose arrivals the signed-in account may open. Empty if they can't be loaded. */
  load(uid: string): Promise<readonly ResortLink[]> {
    if (this.cached?.uid !== uid) {
      this.cached = { uid, resorts: this.fetch() };
    }
    return this.cached.resorts;
  }

  private async fetch(): Promise<readonly ResortLink[]> {
    try {
      const callable = httpsCallable<void, GetResortsResponse>(
        this.firebase.functions,
        'getResorts',
      );
      return (await callable()).data.resorts;
    } catch {
      this.cached = null; // Asks again next time
      return [];
    }
  }
}
