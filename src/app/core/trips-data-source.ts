import { inject, InjectionToken } from '@angular/core';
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
  sortInternationalTrips,
  type EnsureReviewerTripsRequest,
  type EnsureReviewerTripsResponse,
  type InternationalTripDoc,
} from '../../../shared/flight-info.schema';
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
