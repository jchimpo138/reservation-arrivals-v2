import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  resolveClientLocalDate,
  type InternationalTripDoc,
  type ResortArrivals,
} from '../../shared/flight-info.schema';
import { readAccessibleResorts } from './accessibleResorts';

/** Picks out what the resort needs to plan pickups, leaving out account and submission data. */
export function buildResortArrivals(
  resort: { readonly name: string; readonly arrivalAirport: string },
  trips: readonly InternationalTripDoc[],
  today: string,
): ResortArrivals {
  const active = trips.filter(
    (trip) => trip.category === 'international' && trip.reservationStatus === 'Confirmed',
  );
  const arrivals: ResortArrivals = {
    resortName: resort.name,
    arrivalAirport: resort.arrivalAirport,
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
  const rawData = request.data as { resortId?: unknown; clientLocalDate?: unknown } | null;
  const resorts = await readAccessibleResorts(request);
  const resortId = rawData?.resortId ?? resorts[0]?.id;
  const resort = resorts.find(({ id }) => id === resortId);
  if (!resort) {
    throw new HttpsError('permission-denied', 'This account has no access to this resort.');
  }

  const today = resolveClientLocalDate(rawData?.clientLocalDate);
  const tripsSnap = await getFirestore()
    .collectionGroup('trips')
    .where('resortName', '==', resort.name)
    .where('departureDate', '>=', today)
    .get();

  return buildResortArrivals(
    resort,
    tripsSnap.docs.map((doc) => doc.data() as InternationalTripDoc),
    today,
  );
});
