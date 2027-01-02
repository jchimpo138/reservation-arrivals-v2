import { getFirestore } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import {
  formatIsoDateInTimeZone,
  type GetReservationsResponse,
  type InternationalTripDoc,
  type Reservation,
  type ReservationStatus,
} from '../../shared/flight-info.schema';
import { RESORTS } from '../../shared/resorts';
import { requireReviewer } from './accessibleResorts';
import { wakeable } from './wakeable';

function readStatus(trip: InternationalTripDoc, today: string): ReservationStatus {
  if (trip.departureDate < today) {
    return 'past';
  }
  if (trip.pickupDeclined) {
    return 'no-pickup';
  }
  return trip.flightDetails ? 'confirmed' : 'needs-info';
}

/** Picks out what the Admin page shows, leaving out account IDs, comments and submission errors. */
export function buildReservation(trip: InternationalTripDoc, today: string): Reservation {
  const status = readStatus(trip, today);
  const flight = trip.pickupDeclined ? null : trip.flightDetails;
  const createdAtMs = trip.flightFirstConfirmedAtMs ?? null;
  const updatedAtMs = trip.flightLastUpdatedAtMs ?? null;
  return {
    name: trip.name,
    resID: trip.resID,
    legID: trip.legID,
    confirmationNumber: trip.confirmationNumber,
    resortName: trip.resortName,
    checkInDate: trip.arrivalDate,
    checkOutDate: trip.departureDate,
    numOfGuests: flight?.numOfGuests ?? trip.numInParty,
    status,
    // Set while a submission is running, and kept if it failed or its reply was lost
    hasUnconfirmedDetails:
      (status === 'needs-info' || status === 'confirmed') &&
      trip.lastAttemptedFlightDetails !== null,
    canCreateMagicLink: !trip.flightDetails && status !== 'past',
    flight: flight && {
      flightNumber: flight.flightNumber,
      arrivalDate: flight.arrivalDate,
      arrivalTime: flight.arrivalTime,
      createdAtMs,
      updatedAtMs: updatedAtMs === createdAtMs ? null : updatedAtMs,
    },
  };
}

/** Every reservation at every resort, one entry per leg. */
export const getReservations = onCall(
  wakeable(async (request): Promise<GetReservationsResponse> => {
    await requireReviewer(request);

    const now = new Date();
    const todayAt = new Map<string, string>(
      RESORTS.map(({ name, timeZone }) => [name, formatIsoDateInTimeZone(timeZone, now)]),
    );
    const tripsSnap = await getFirestore()
      .collectionGroup('trips')
      .where('resortName', 'in', [...todayAt.keys()])
      .orderBy('departureDate')
      .get();

    return {
      reservations: tripsSnap.docs.map((doc) => {
        const trip = doc.data() as InternationalTripDoc;
        return buildReservation(trip, todayAt.get(trip.resortName)!);
      }),
    };
  }),
);
