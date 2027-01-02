import {
  computed,
  DestroyRef,
  effect,
  inject,
  linkedSignal,
  Service,
  signal,
  untracked,
} from '@angular/core';
import type { User } from 'firebase/auth';
import type { Unsubscribe } from 'firebase/firestore';
import {
  formatLocalIsoDate,
  sortInternationalTrips,
  type InternationalTripDoc,
} from '../../../shared/flight-info.schema';
import { AuthService } from './auth-service';
import { TRIPS_DATA_SOURCE } from './trips-data-source';

export type TripsLoadStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export const TRIPS_LOAD_ERROR_MESSAGE = "Couldn't load your reservations — Try Again";

/**
 * How the server refuses a login that ended, such as when its magic link was cancelled. Everyone else
 * may read their own trips. Only signing in again helps, not trying again.
 */
const LOGIN_ENDED_CODES: ReadonlySet<unknown> = new Set([
  'permission-denied',
  'functions/unauthenticated',
]);

interface TripsState {
  readonly status: TripsLoadStatus;
  readonly trips: InternationalTripDoc[];
  readonly errorMessage: string | null;
}

const LOADING: TripsState = { status: 'loading', trips: [], errorMessage: null };
const SIGNED_OUT: TripsState = { status: 'idle', trips: [], errorMessage: null };

@Service()
export class TripsService {
  private readonly dataSource = inject(TRIPS_DATA_SOURCE);
  private readonly authService = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly uid = computed(() => this.authService.user()?.uid ?? null);
  // Starts over at each sign-in, so one account never sees another's trips. Signing in again to the same
  // account counts too, as another magic link opens another trip
  private readonly state = linkedSignal<User | null, TripsState>({
    source: this.authService.user,
    computation: (user) => (user === null ? SIGNED_OUT : LOADING),
  });
  private readonly nowMsSignal = signal(Date.now());

  readonly status = computed(() => this.state().status);
  readonly trips = computed(() => this.state().trips);
  readonly errorMessage = computed(() => this.state().errorMessage);
  readonly nowMs = this.nowMsSignal.asReadonly();
  readonly localToday = computed(() => formatLocalIsoDate(new Date(this.nowMsSignal())));

  readonly actionNeededTrips = computed(() =>
    this.trips().filter((trip) => !trip.arrivalConfirmed && !trip.pickupDeclined),
  );
  readonly confirmedTrips = computed(() =>
    this.trips().filter((trip) => trip.arrivalConfirmed && !trip.pickupDeclined),
  );
  readonly noPickupTrips = computed(() => this.trips().filter((trip) => trip.pickupDeclined));

  private activeUnsubscribe: Unsubscribe | null = null;
  private readonly checkedProvisioningUids = new Set<string>();
  private serverCheckInFlightUid: string | null = null;

  constructor() {
    const timerId = setInterval(() => {
      this.nowMsSignal.set(Date.now());
    }, 5_000);

    const unregisterBeforeSignOut = this.authService.registerBeforeSignOut(() =>
      this.pauseLiveUpdates(),
    );

    this.destroyRef.onDestroy(() => {
      clearInterval(timerId);
      unregisterBeforeSignOut();
      this.teardownListener();
    });

    // Keeps the Firestore listener on the trips that the login may open
    effect(() => {
      const uid = this.authService.user()?.uid ?? null;
      untracked(() => {
        if (uid === null) {
          this.teardownListener();
          this.checkedProvisioningUids.clear();
          this.serverCheckInFlightUid = null;
        } else {
          this.startSubscription(uid);
        }
      });
    });
  }

  retry(): void {
    const uid = this.uid();
    if (!uid) {
      return;
    }
    this.checkedProvisioningUids.delete(uid);
    this.serverCheckInFlightUid = null;
    this.state.set(LOADING);
    this.startSubscription(uid);
  }

  findTrip(legID: string): InternationalTripDoc | undefined {
    return this.trips().find((trip) => trip.legID === legID);
  }

  private isSignedInAs(uid: string): boolean {
    return untracked(this.uid) === uid;
  }

  private showTrips(trips: InternationalTripDoc[]): void {
    this.state.set({ status: trips.length > 0 ? 'ready' : 'empty', trips, errorMessage: null });
  }

  private showLoadError(error: unknown): void {
    if (LOGIN_ENDED_CODES.has((error as { code?: unknown } | null)?.code)) {
      this.teardownListener(); // Otherwise it would start again if the browser can't sign out
      this.authService.signOut().catch(() => undefined);
    }
    this.state.update((state) => ({
      ...state,
      status: 'error',
      errorMessage: TRIPS_LOAD_ERROR_MESSAGE,
    }));
  }

  /** Returns how to start the updates again, if they were on and the account is still signed in. */
  private pauseLiveUpdates(): () => void {
    const uid = untracked(this.uid);
    const wasListening = this.activeUnsubscribe !== null;
    this.teardownListener();
    return () => {
      if (uid !== null && wasListening && this.isSignedInAs(uid)) {
        this.startSubscription(uid);
      }
    };
  }

  private teardownListener(): void {
    if (this.activeUnsubscribe) {
      this.activeUnsubscribe();
      this.activeUnsubscribe = null;
    }
  }

  private startSubscription(uid: string): void {
    this.teardownListener();
    const today = formatLocalIsoDate();

    this.activeUnsubscribe = this.dataSource.subscribeActiveTrips(
      uid,
      today,
      (payload) => {
        if (!this.isSignedInAs(uid)) {
          return;
        }
        const sorted = sortInternationalTrips(payload.trips);

        if (sorted.length > 0) {
          this.showTrips(sorted);
          return;
        }

        if (this.status() === 'error') {
          return;
        }

        // Once the server has already confirmed 0 trips for this UID, do not re-query the
        // server on cached empty snapshots from the restarted live listener (prevents read loops).
        if (this.checkedProvisioningUids.has(uid)) {
          this.showTrips([]);
          return;
        }

        // Never trust an empty cached snapshot (e.g. Firestore unreachable/offline) before
        // server verification: tear down the watch listener and verify via getDocsFromServer.
        if (payload.fromCache) {
          if (this.serverCheckInFlightUid !== uid) {
            void this.verifyEmptyWithServer(uid, today);
          }
          return;
        }

        if (this.serverCheckInFlightUid !== uid) {
          void this.runJustInTimeProvisioning(uid, today);
        }
      },
      (error) => {
        if (!this.isSignedInAs(uid)) {
          return;
        }
        this.showLoadError(error);
      },
    );
  }

  private async verifyEmptyWithServer(uid: string, localToday: string): Promise<void> {
    this.serverCheckInFlightUid = uid;
    // Close the existing watch listener before querying server directly so Firestore Web SDK
    // cannot return the open listener's stale empty view.
    this.teardownListener();
    try {
      const serverTrips = await this.dataSource.fetchActiveTripsFromServer(uid, localToday);
      if (!this.isSignedInAs(uid)) {
        return;
      }

      const sorted = sortInternationalTrips(serverTrips);
      if (sorted.length > 0) {
        this.showTrips(sorted);
        this.startSubscription(uid);
        return;
      }

      if (this.checkedProvisioningUids.has(uid)) {
        this.showTrips([]);
        this.startSubscription(uid);
        return;
      }

      await this.runJustInTimeProvisioningInner(uid, localToday);
    } catch (error: unknown) {
      if (!this.isSignedInAs(uid)) {
        return;
      }
      this.showLoadError(error);
    } finally {
      if (this.serverCheckInFlightUid === uid) {
        this.serverCheckInFlightUid = null;
      }
    }
  }

  private async runJustInTimeProvisioning(uid: string, clientLocalDate: string): Promise<void> {
    this.serverCheckInFlightUid = uid;
    // Close the pre-provisioning listener before calling ensureReviewerTrips and re-querying
    // the server, then restart a fresh listener afterward so newly seeded trips never flash empty.
    this.teardownListener();
    try {
      await this.runJustInTimeProvisioningInner(uid, clientLocalDate);
    } catch (error: unknown) {
      if (!this.isSignedInAs(uid)) {
        return;
      }
      this.showLoadError(error);
    } finally {
      if (this.serverCheckInFlightUid === uid) {
        this.serverCheckInFlightUid = null;
      }
    }
  }

  private async runJustInTimeProvisioningInner(
    uid: string,
    clientLocalDate: string,
  ): Promise<void> {
    await this.dataSource.ensureReviewerTrips(clientLocalDate);
    if (!this.isSignedInAs(uid)) {
      return;
    }

    // With the old watch listener closed, getDocsFromServer always fetches the post-provisioning
    // state directly from Firestore (avoiding stale empty watch cache on newly seeded trips and
    // failing cleanly when Firestore is unreachable).
    const freshTrips = await this.dataSource.fetchActiveTripsFromServer(uid, clientLocalDate);
    if (!this.isSignedInAs(uid)) {
      return;
    }

    this.checkedProvisioningUids.add(uid);
    this.showTrips(sortInternationalTrips(freshTrips));

    // Restart live snapshot listener without resetting status so real-time updates continue
    this.startSubscription(uid);
  }
}
