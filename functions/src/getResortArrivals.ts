import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  addDaysToIsoDate,
  formatIsoDateInTimeZone,
  type InternationalTripDoc,
  type ResortArrivals,
} from '../../shared/flight-info.schema';
import { readAccess } from './accessibleResorts';
import { SITE_ORIGINS } from './siteOrigins';
import { wakeable } from './wakeable';

/** Keeps a late flight on the list past midnight, until its guests are picked up. */
const LISTED_AFTER_LANDING_MS = 6 * 60 * 60 * 1000;

/** In the form of a flight's date and time, such as 2027-01-10T23:45. */
function formatLocalDateTime(timeZone: string, date: Date): string {
  const time = date.toLocaleTimeString('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return `${formatIsoDateInTimeZone(timeZone, date)}T${time}`;
}

function landsAt(flight: { readonly arrivalDate: string; readonly arrivalTime: string }): string {
  return `${flight.arrivalDate}T${flight.arrivalTime}`;
}

/** Picks out what the resort needs to plan pickups, leaving out account and submission data. */
export function buildResortArrivals(
  resort: { readonly name: string; readonly arrivalAirport: string; readonly timeZone: string },
  trips: readonly InternationalTripDoc[],
  now: Date,
): ResortArrivals {
  const today = formatIsoDateInTimeZone(resort.timeZone, now);
  const yesterday = addDaysToIsoDate(today, -1);
  const landedLately = formatLocalDateTime(
    resort.timeZone,
    new Date(now.getTime() - LISTED_AFTER_LANDING_MS),
  );
  const active = trips.filter(
    (trip) => trip.category === 'international' && trip.reservationStatus === 'Confirmed',
  );
  const arrivals: ResortArrivals = {
    resortName: resort.name,
    arrivalAirport: resort.arrivalAirport,
    today,
    pickups: [],
    awaitingDetails: [],
    noPickup: [],
  };

  for (const trip of active) {
    const { flightDetails: flight, arrivalDate: checkInDate } = trip;
    const booking = { confirmationNumber: trip.confirmationNumber, name: trip.name, checkInDate };
    if (trip.pickupDeclined) {
      if ((flight?.arrivalDate ?? checkInDate) >= today) {
        arrivals.noPickup.push(booking);
      }
      continue;
    }
    // Set while a submission is running, and kept if it failed or its reply was lost
    const hasUnconfirmedDetails = trip.lastAttemptedFlightDetails !== null;
    if (flight) {
      if (flight.arrivalDate >= today || landsAt(flight) >= landedLately) {
        arrivals.pickups.push({ ...booking, hasUnconfirmedDetails, flight });
      }
    } else if (checkInDate >= yesterday) {
      // A guest who is a day late still needs a pickup
      arrivals.awaitingDetails.push({
        ...booking,
        hasUnconfirmedDetails,
        checkOutDate: trip.departureDate,
        numInParty: trip.numInParty,
        legID: trip.legID,
      });
    }
  }

  arrivals.pickups.sort((a, b) => landsAt(a.flight).localeCompare(landsAt(b.flight)));
  for (const list of [arrivals.awaitingDetails, arrivals.noPickup]) {
    list.sort((a, b) => a.checkInDate.localeCompare(b.checkInDate));
  }
  return arrivals;
}

export const getResortArrivals = onCall(
  { cors: SITE_ORIGINS },
  wakeable(async (request): Promise<ResortArrivals> => {
    const rawData = request.data as { resortId?: unknown } | null;
    const { resorts } = await readAccess(request);
    const resortId = rawData?.resortId ?? resorts[0]?.id;
    const resort = resorts.find(({ id }) => id === resortId);
    if (!resort) {
      throw new HttpsError('permission-denied', 'This account has no access to this resort.');
    }

    const now = new Date();
    const tripsSnap = await getFirestore()
      .collectionGroup('trips')
      .where('resortName', '==', resort.name)
      .where('departureDate', '>=', formatIsoDateInTimeZone(resort.timeZone, now))
      .get();

    return buildResortArrivals(
      resort,
      tripsSnap.docs.map((doc) => doc.data() as InternationalTripDoc),
      now,
    );
  }),
);
