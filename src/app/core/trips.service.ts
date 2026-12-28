import {
  computed,
  DestroyRef,
  effect,
  inject,
  Injectable,
  InjectionToken,
  signal,
} from '@angular/core';
import {
  collection,
  getDocsFromServer,
  onSnapshot,
  query,
  where,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  formatLocalIsoDate,
  sortInternationalTrips,
  type EnsureReviewerTripsRequest,
  type EnsureReviewerTripsResponse,
  type InternationalTripDoc,
} from '../../../shared/flight-info.schema';
import { AuthService } from './auth.service';
import { FIREBASE_SERVICES } from './firebase-client';

export type TripsLoadStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export const TRIPS_LOAD_ERROR_MESSAGE =
  "Couldn't load your reservations — Try Again";

export interface TripsSnapshotPayload {
  readonly trips: InternationalTripDoc[];
  readonly fromCache: boolean;
}

export interface TripsDataSource {
  subscribeActiveTrips(
    uid: string,
    localToday: string,
    onNext: (payload: TripsSnapshotPayload) => void,
    onError: (error: unknown) => void
  ): Unsubscribe;
  fetchActiveTripsFromServer(
    uid: string,
    localToday: string
  ): Promise<InternationalTripDoc[]>;
  ensureReviewerTrips(
    clientLocalDate: string
  ): Promise<EnsureReviewerTripsResponse>;
}

function extractActiveTrips(snapshot: QuerySnapshot): InternationalTripDoc[] {
  const active: InternationalTripDoc[] = [];
  snapshot.forEach((docSnap) => {
    const data = docSnap.data() as InternationalTripDoc;
    if (data.category === 'international' && data.reservationStatus === 'Confirmed') {
      active.push({
        ...data,
        legID: data.legID || docSnap.id,
      });
    }
  });
  return sortInternationalTrips(active);
}

export const TRIPS_DATA_SOURCE = new InjectionToken<TripsDataSource>(
  'TRIPS_DATA_SOURCE',
  {
    providedIn: 'root',
    factory: () => {
      const firebase = inject(FIREBASE_SERVICES);
      return {
        subscribeActiveTrips(uid, localToday, onNext, onError) {
          const tripsQuery = query(
            collection(firebase.firestore, 'users', uid, 'trips'),
            where('departureDate', '>=', localToday)
          );
          return onSnapshot(
            tripsQuery,
            (snapshot) => {
              onNext({
                trips: extractActiveTrips(snapshot),
                fromCache: snapshot.metadata.fromCache,
              });
            },
            (error) => onError(error)
          );
        },
        async fetchActiveTripsFromServer(uid, localToday) {
          const tripsQuery = query(
            collection(firebase.firestore, 'users', uid, 'trips'),
            where('departureDate', '>=', localToday)
          );
          const serverSnap = await getDocsFromServer(tripsQuery);
          return extractActiveTrips(serverSnap);
        },
        async ensureReviewerTrips(clientLocalDate) {
          const callable = httpsCallable<
            EnsureReviewerTripsRequest,
            EnsureReviewerTripsResponse
          >(firebase.functions, 'ensureReviewerTrips');
          const response = await callable({ clientLocalDate });
          return response.data;
        },
      };
    },
  }
);

@Injectable({ providedIn: 'root' })
export class TripsService {
  private readonly dataSource = inject(TRIPS_DATA_SOURCE);
  private readonly authService = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly statusSignal = signal<TripsLoadStatus>('idle');
  private readonly tripsSignal = signal<InternationalTripDoc[]>([]);
  private readonly errorMessageSignal = signal<string | null>(null);
  private readonly nowMsSignal = signal<number>(Date.now());

  readonly status = this.statusSignal.asReadonly();
  readonly trips = this.tripsSignal.asReadonly();
  readonly errorMessage = this.errorMessageSignal.asReadonly();
  readonly nowMs = this.nowMsSignal.asReadonly();
  readonly localToday = computed(() => formatLocalIsoDate(new Date(this.nowMsSignal())));

  readonly actionNeededTrips = computed(() =>
    this.tripsSignal().filter((trip) => !trip.arrivalConfirmed)
  );
  readonly confirmedTrips = computed(() =>
    this.tripsSignal().filter((trip) => trip.arrivalConfirmed)
  );

  private activeUid: string | null = null;
  private activeUnsubscribe: Unsubscribe | null = null;
  private readonly checkedProvisioningUids = new Set<string>();
  private serverCheckInFlightUid: string | null = null;

  constructor() {
    const timerId = setInterval(() => {
      this.nowMsSignal.set(Date.now());
    }, 5_000);

    const unregisterBeforeSignOut = this.authService.registerBeforeSignOut?.(() => {
      this.teardownListener();
    });

    this.destroyRef.onDestroy(() => {
      clearInterval(timerId);
      unregisterBeforeSignOut?.();
      this.teardownListener();
    });

    effect(() => {
      const user = this.authService.user();
      const uid = user?.uid ?? null;
      if (uid === this.activeUid) {
        return;
      }

      if (uid === null) {
        this.teardownListener();
        this.activeUid = null;
        this.checkedProvisioningUids.clear();
        this.serverCheckInFlightUid = null;
        this.tripsSignal.set([]);
        this.errorMessageSignal.set(null);
        this.statusSignal.set('idle');
        return;
      }

      this.startSubscription(uid, true);
    });
  }

  retry(): void {
    const uid = this.authService.user()?.uid ?? null;
    if (!uid) {
      return;
    }
    this.checkedProvisioningUids.delete(uid);
    this.serverCheckInFlightUid = null;
    this.startSubscription(uid, true);
  }

  findTrip(legID: string): InternationalTripDoc | undefined {
    return this.tripsSignal().find((trip) => trip.legID === legID);
  }

  private teardownListener(): void {
    if (this.activeUnsubscribe) {
      this.activeUnsubscribe();
      this.activeUnsubscribe = null;
    }
  }

  private startSubscription(uid: string, resetToLoading: boolean): void {
    this.teardownListener();
    this.activeUid = uid;
    if (resetToLoading) {
      this.statusSignal.set('loading');
      this.errorMessageSignal.set(null);
      this.tripsSignal.set([]);
    }

    const today = formatLocalIsoDate();

    this.activeUnsubscribe = this.dataSource.subscribeActiveTrips(
      uid,
      today,
      (payload) => {
        if (this.activeUid !== uid) {
          return;
        }
        const sorted = sortInternationalTrips(payload.trips);

        if (sorted.length > 0) {
          this.tripsSignal.set(sorted);
          this.errorMessageSignal.set(null);
          this.statusSignal.set('ready');
          return;
        }

        if (this.statusSignal() === 'error') {
          return;
        }

        // Once the server has already confirmed 0 trips for this UID, do not re-query the
        // server on cached empty snapshots from the restarted live listener (prevents read loops).
        if (this.checkedProvisioningUids.has(uid)) {
          this.tripsSignal.set([]);
          this.statusSignal.set('empty');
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
      () => {
        if (this.activeUid !== uid) {
          return;
        }
        this.errorMessageSignal.set(TRIPS_LOAD_ERROR_MESSAGE);
        this.statusSignal.set('error');
      }
    );
  }

  private async verifyEmptyWithServer(uid: string, localToday: string): Promise<void> {
    this.serverCheckInFlightUid = uid;
    // Close the existing watch listener before querying server directly so Firestore Web SDK
    // cannot return the open listener's stale empty view.
    this.teardownListener();
    try {
      const serverTrips = await this.dataSource.fetchActiveTripsFromServer(uid, localToday);
      if (this.activeUid !== uid) {
        return;
      }

      const sorted = sortInternationalTrips(serverTrips);
      if (sorted.length > 0) {
        this.tripsSignal.set(sorted);
        this.errorMessageSignal.set(null);
        this.statusSignal.set('ready');
        this.startSubscription(uid, false);
        return;
      }

      if (this.checkedProvisioningUids.has(uid)) {
        this.tripsSignal.set([]);
        this.statusSignal.set('empty');
        this.startSubscription(uid, false);
        return;
      }

      await this.runJustInTimeProvisioningInner(uid, localToday);
    } catch {
      if (this.activeUid !== uid) {
        return;
      }
      this.errorMessageSignal.set(TRIPS_LOAD_ERROR_MESSAGE);
      this.statusSignal.set('error');
    } finally {
      if (this.serverCheckInFlightUid === uid) {
        this.serverCheckInFlightUid = null;
      }
    }
  }

  private async runJustInTimeProvisioning(
    uid: string,
    clientLocalDate: string
  ): Promise<void> {
    this.serverCheckInFlightUid = uid;
    // Close the pre-provisioning listener before calling ensureReviewerTrips and re-querying
    // the server, then restart a fresh listener afterward so newly seeded trips never flash empty.
    this.teardownListener();
    try {
      await this.runJustInTimeProvisioningInner(uid, clientLocalDate);
    } catch {
      if (this.activeUid !== uid) {
        return;
      }
      this.errorMessageSignal.set(TRIPS_LOAD_ERROR_MESSAGE);
      this.statusSignal.set('error');
    } finally {
      if (this.serverCheckInFlightUid === uid) {
        this.serverCheckInFlightUid = null;
      }
    }
  }

  private async runJustInTimeProvisioningInner(
    uid: string,
    clientLocalDate: string
  ): Promise<void> {
    await this.dataSource.ensureReviewerTrips(clientLocalDate);
    if (this.activeUid !== uid) {
      return;
    }

    // With the old watch listener closed, getDocsFromServer always fetches the post-provisioning
    // state directly from Firestore (avoiding stale empty watch cache on newly seeded trips and
    // failing cleanly when Firestore is unreachable).
    const freshTrips = await this.dataSource.fetchActiveTripsFromServer(
      uid,
      clientLocalDate
    );
    if (this.activeUid !== uid) {
      return;
    }

    this.checkedProvisioningUids.add(uid);
    const sorted = sortInternationalTrips(freshTrips);
    this.tripsSignal.set(sorted);
    this.errorMessageSignal.set(null);
    this.statusSignal.set(sorted.length > 0 ? 'ready' : 'empty');

    // Restart live snapshot listener without resetting status so real-time updates continue
    this.startSubscription(uid, false);
  }
}
