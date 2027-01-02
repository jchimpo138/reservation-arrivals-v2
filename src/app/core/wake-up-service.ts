import { inject, Service } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import type { AccountRole } from '../../../shared/flight-info.schema';
import { environment } from '../../environments/environment';
import { FIREBASE_SERVICES } from './firebase-client';

const GUEST_FUNCTIONS = ['submitFlightInfo', 'setPickupDeclined'] as const;
const RESORT_FUNCTIONS = ['getResortArrivals', 'createMagicLink'] as const;
const ADMIN_FUNCTIONS = [
  'getReservations',
  'getActivity',
  'cancelMagicLinks',
  'setAccountDisabled',
] as const;

type WakeableFunction =
  | 'getResorts'
  | 'ensureReviewerTrips'
  | (typeof GUEST_FUNCTIONS)[number]
  | (typeof RESORT_FUNCTIONS)[number]
  | (typeof ADMIN_FUNCTIONS)[number];

const FUNCTIONS_BY_ROLE: Readonly<Record<AccountRole, readonly WakeableFunction[]>> = {
  guest: GUEST_FUNCTIONS,
  resort: RESORT_FUNCTIONS,
  admin: [...GUEST_FUNCTIONS, ...RESORT_FUNCTIONS, ...ADMIN_FUNCTIONS],
};

/** They stay awake for up to 15 minutes, but Google promises no minimum. */
const AWAKE_MS = 5 * 60_000;

/**
 * Starts functions before they are needed. One that nobody used for a while takes seconds to start.
 * Does nothing with the emulators: they start a new process for every call that has to wait, so waking
 * several functions at once would hold up the real calls.
 */
@Service()
export class WakeUpService {
  private readonly firebase = inject(FIREBASE_SERVICES);
  private readonly wokenAtMs = new Map<WakeableFunction, number>();

  /** Leaves out those that were woken lately. A failure doesn't matter: the real call starts them too. */
  wake(...names: readonly WakeableFunction[]): void {
    if (environment.useEmulators) {
      return;
    }
    const nowMs = Date.now();
    for (const name of names) {
      if (nowMs - (this.wokenAtMs.get(name) ?? 0) >= AWAKE_MS) {
        this.wokenAtMs.set(name, nowMs);
        httpsCallable(this.firebase.functions, name)({ wakeUp: true }).catch(() => undefined);
      }
    }
  }

  /** What an account can use from here on. */
  wakeFor(role: AccountRole): void {
    this.wake(...FUNCTIONS_BY_ROLE[role]);
  }
}
