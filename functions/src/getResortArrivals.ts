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
    noPickup: [],
  };

  for (const trip of active) {
    const { flightDetails: flight, arrivalDate: checkInDate } = trip;
    if ((flight?.arrivalDate ?? checkInDate) < today) {
      continue;
    }
    const booking = { confirmationNumber: trip.confirmationNumber, name: trip.name, checkInDate };
    if (trip.pickupDeclined) {
      arrivals.noPickup.push(booking);
      continue;
    }
    // Set while a submission is running, and kept if it failed or its reply was lost
    const hasUnconfirmedDetails = trip.lastAttemptedFlightDetails !== null;
    if (flight) {
      arrivals.pickups.push({ ...booking, hasUnconfirmedDetails, flight });
    } else {
      arrivals.awaitingDetails.push({
        ...booking,
        hasUnconfirmedDetails,
        numInParty: trip.numInParty,
      });
    }
  }

  const landsAt = ({ flight }: ResortArrivals['pickups'][number]) =>
    `${flight.arrivalDate}T${flight.arrivalTime}`;
  arrivals.pickups.sort((a, b) => landsAt(a).localeCompare(landsAt(b)));
  for (const list of [arrivals.awaitingDetails, arrivals.noPickup]) {
    list.sort((a, b) => a.checkInDate.localeCompare(b.checkInDate));
  }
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
