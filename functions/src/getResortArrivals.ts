import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  resolveClientLocalDate,
  type InternationalTripDoc,
  type ResortArrivals,
} from '../../shared/flight-info.schema';
import { hashEmail } from './emailHash';

/** Picks out what the resort needs to plan pickups, leaving out account and submission data. */
export function buildResortArrivals(
  resortName: string,
  trips: readonly InternationalTripDoc[],
  today: string,
): ResortArrivals {
  const active = trips.filter(
    (trip) => trip.category === 'international' && trip.reservationStatus === 'Confirmed',
  );
  const arrivals: ResortArrivals = {
    resortName,
    arrivalAirport: active[0]?.arrivalAirport ?? null,
    pickups: [],
    awaitingDetails: [],
  };

  for (const trip of active) {
    const booking = {
      confirmationNumber: trip.confirmationNumber,
      name: trip.name,
      checkInDate: trip.arrivalDate,
      // Set while a submission is running, and kept if it failed or its reply was lost
      hasUnconfirmedDetails: trip.lastAttemptedFlightDetails !== null,
    };
    if (trip.flightDetails === null) {
      if (trip.arrivalDate >= today) {
        arrivals.awaitingDetails.push({ ...booking, numInParty: trip.numInParty });
      }
    } else if (trip.flightDetails.arrivalDate >= today) {
      arrivals.pickups.push({ ...booking, flight: trip.flightDetails });
    }
  }

  const landsAt = ({ flight }: ResortArrivals['pickups'][number]) =>
    `${flight.arrivalDate}T${flight.arrivalTime}`;
  arrivals.pickups.sort((a, b) => landsAt(a).localeCompare(landsAt(b)));
  arrivals.awaitingDetails.sort((a, b) => a.checkInDate.localeCompare(b.checkInDate));
  return arrivals;
}

export const getResortArrivals = onCall(async (request): Promise<ResortArrivals> => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign-in required.');
  }

  const { email, email_verified: emailVerified, firebase } = request.auth.token;
  const db = getFirestore();

  // Google sign-in only: a guest's magic link must never open other guests' arrivals, even if the
  // link belongs to someone who also works at a resort.
  let resortName: unknown;
  if (firebase.sign_in_provider === 'google.com' && email && emailVerified === true) {
    const staffSnap = await db.collection('resortStaff').doc(hashEmail(email)).get();
    resortName = staffSnap.data()?.['resortName'];
  }
  if (typeof resortName !== 'string' || resortName === '') {
    throw new HttpsError('permission-denied', 'This account has no resort access.');
  }

  const rawData = request.data as { clientLocalDate?: unknown } | null | undefined;
  const today = resolveClientLocalDate(rawData?.clientLocalDate);
  const tripsSnap = await db
    .collectionGroup('trips')
    .where('resortName', '==', resortName)
    .where('departureDate', '>=', today)
    .get();

  return buildResortArrivals(
    resortName,
    tripsSnap.docs.map((doc) => doc.data() as InternationalTripDoc),
    today,
  );
});
