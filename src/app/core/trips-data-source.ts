import { inject, InjectionToken } from '@angular/core';
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  query,
  where,
  type DocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  sortInternationalTrips,
  type EnsureReviewerTripsRequest,
  type EnsureReviewerTripsResponse,
  type InternationalTripDoc,
} from '../../../shared/flight-info.schema';
import { AuthService } from './auth-service';
import { FIREBASE_SERVICES } from './firebase-client';

export interface TripsSnapshotPayload {
  readonly trips: InternationalTripDoc[];
  readonly fromCache: boolean;
}

export interface TripsDataSource {
  subscribeActiveTrips(
    uid: string,
    localToday: string,
    onNext: (payload: TripsSnapshotPayload) => void,
    onError: (error: unknown) => void,
  ): Unsubscribe;
  fetchActiveTripsFromServer(uid: string, localToday: string): Promise<InternationalTripDoc[]>;
  ensureReviewerTrips(clientLocalDate: string): Promise<EnsureReviewerTripsResponse>;
}

function extractActiveTrips(
  docs: readonly DocumentSnapshot[],
  localToday: string,
): InternationalTripDoc[] {
  const active: InternationalTripDoc[] = [];
  for (const docSnap of docs) {
    const data = docSnap.data() as InternationalTripDoc | undefined;
    if (
      data?.category === 'international' &&
      data.reservationStatus === 'Confirmed' &&
      data.departureDate >= localToday
    ) {
      active.push({
        ...data,
        legID: data.legID || docSnap.id,
      });
    }
  }
  return sortInternationalTrips(active);
}

export const TRIPS_DATA_SOURCE = new InjectionToken<TripsDataSource>('TRIPS_DATA_SOURCE', {
  providedIn: 'root',
  factory: () => {
    const firebase = inject(FIREBASE_SERVICES);
    const authService = inject(AuthService);
    const tripsOf = (uid: string) => collection(firebase.firestore, 'users', uid, 'trips');
    const upcomingTripsOf = (uid: string, localToday: string) =>
      query(tripsOf(uid), where('departureDate', '>=', localToday));

    // A login from a magic link has to ask for its one trip, as the rules refuse it any list
    return {
      subscribeActiveTrips(uid, localToday, onNext, onError) {
        let isStopped = false;
        let stop: Unsubscribe = () => undefined;

        const start = async (): Promise<void> => {
          const legID = await authService.readLinkedLegID();
          if (isStopped) {
            return;
          }
          const showTrips = (docs: readonly DocumentSnapshot[], fromCache: boolean) =>
            onNext({ trips: extractActiveTrips(docs, localToday), fromCache });
          const handleError = (error: unknown) => void startAgainOrFail(legID, error).catch(fail);
          stop =
            legID === null
              ? onSnapshot(
                  upcomingTripsOf(uid, localToday),
                  ({ docs, metadata }) => showTrips(docs, metadata.fromCache),
                  handleError,
                )
              : onSnapshot(
                  doc(tripsOf(uid), legID),
                  (trip) => showTrips([trip], trip.metadata.fromCache),
                  handleError,
                );
        };
        // The guest may have opened a link to another of their trips, in another tab
        const startAgainOrFail = async (legID: string | null, error: unknown): Promise<void> => {
          if ((await authService.readLinkedLegID()) === legID) {
            throw error;
          }
          await start();
        };
        const fail = (error: unknown): void => {
          if (!isStopped) {
            onError(error);
          }
        };

        start().catch(fail);
        return () => {
          isStopped = true;
          stop();
        };
      },
      async fetchActiveTripsFromServer(uid, localToday) {
        const legID = await authService.readLinkedLegID();
        const docs =
          legID === null
            ? (await getDocsFromServer(upcomingTripsOf(uid, localToday))).docs
            : [await getDocFromServer(doc(tripsOf(uid), legID))];
        return extractActiveTrips(docs, localToday);
      },
      async ensureReviewerTrips(clientLocalDate) {
        const callable = httpsCallable<EnsureReviewerTripsRequest, EnsureReviewerTripsResponse>(
          firebase.functions,
          'ensureReviewerTrips',
        );
        const response = await callable({ clientLocalDate });
        return response.data;
      },
    };
  },
});
