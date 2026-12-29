import { inject, linkedSignal, Service } from '@angular/core';
import type { User } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import type { GetResortsResponse } from '../../../shared/flight-info.schema';
import { AuthService } from './auth-service';
import { FIREBASE_SERVICES } from './firebase-client';

interface CachedAccess {
  readonly uid: string;
  readonly access: Promise<GetResortsResponse | null>;
}

@Service()
export class ResortsService {
  private readonly firebase = inject(FIREBASE_SERVICES);
  /** Starts over at each sign-in, as a magic link can open fewer pages than Google sign-in. */
  private readonly cached = linkedSignal<User | null, CachedAccess | null>({
    source: inject(AuthService).user,
    computation: () => null,
  });

  /**
   * Which pages the signed-in account may open, or `null` if that can't be loaded. Only decides what
   * the website offers: the server checks every request itself.
   */
  load(uid: string): Promise<GetResortsResponse | null> {
    const cached = this.cached();
    if (cached?.uid === uid) {
      return cached.access;
    }
    const access = this.fetch();
    this.cached.set({ uid, access });
    return access;
  }

  /** The address of the only page that resort staff have, or `null` for everyone else. */
  async findStaffPage(uid: string): Promise<string[] | null> {
    const access = await this.load(uid);
    return access?.role === 'resort' ? ['/resorts', access.resorts[0].id] : null;
  }

  private async fetch(): Promise<GetResortsResponse | null> {
    try {
      const callable = httpsCallable<void, GetResortsResponse>(
        this.firebase.functions,
        'getResorts',
      );
      return (await callable()).data;
    } catch {
      this.cached.set(null); // Asks again next time
      return null;
    }
  }
}
