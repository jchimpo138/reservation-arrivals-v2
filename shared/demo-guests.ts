import { createFlightConfirmationNumber } from './flight-confirmation-number';
import {
  addDaysToIsoDate,
  diffIsoDateDays,
  formatIsoDateInTimeZone,
  type FlightInfoPayload,
  type InternationalTripDoc,
} from './flight-info.schema';
import { RESORTS, type ResortId } from './resorts';
import { buildSeedTrips, buildTripDateRefresh } from './trip-fixtures';

interface DemoGuest {
  readonly resort: ResortId;
  readonly name: string;
  readonly resID: number;
  readonly legID: string;
  readonly confirmationNumber: string;
  readonly party: readonly [adults: number, children: number];
  readonly daysUntilCheckIn: number;
  readonly flight?: Omit<FlightInfoPayload, 'arrivalDate' | 'numOfGuests'>;
  /** A new arrival time that the guest tried to send, but that was rejected. */
  readonly rejectedArrivalTime?: string;
  readonly pickupDeclined?: true;
}

/**
 * Made-up guests, so that no resort's page is empty. New ones go at the end: a guest's place in the
 * list is their account ID.
 */
const DEMO_GUESTS: readonly DemoGuest[] = [
  {
    resort: 'villa-del-palmar-cabo',
    name: 'Priya Ramanathan',
    resID: 670114,
    legID: '908101',
    confirmationNumber: 'INTL-871-1204',
    party: [2, 0],
    daysUntilCheckIn: 0,
    flight: { airline: 'Alaska Airlines', flightNumber: 'AS1368', arrivalTime: '15:20' },
  },
  {
    resort: 'villa-del-palmar-cabo',
    name: 'Ana Sofía Castellanos',
    resID: 670251,
    legID: '908102',
    confirmationNumber: 'INTL-908-5530',
    party: [2, 2],
    daysUntilCheckIn: 0,
    flight: {
      airline: 'United Airlines',
      flightNumber: 'UA1079',
      arrivalTime: '17:45',
      comments: 'Child car seat needed.',
    },
  },
  {
    resort: 'villa-del-palmar-cabo',
    name: 'Marcus Bellweather',
    resID: 670388,
    legID: '908103',
    confirmationNumber: 'INTL-951-2786',
    party: [2, 0],
    daysUntilCheckIn: 1,
    flight: {
      airline: 'Delta Air Lines',
      flightNumber: 'DL1845',
      arrivalTime: '11:05',
      comments: 'Wheelchair assistance needed.',
    },
    rejectedArrivalTime: '16:40',
  },
  {
    resort: 'villa-del-palmar-cabo',
    name: 'Owen Lindqvist',
    resID: 670419,
    legID: '908104',
    confirmationNumber: 'INTL-318-6647',
    party: [3, 0],
    daysUntilCheckIn: 3,
    flight: { airline: 'American Airlines', flightNumber: 'AA2477', arrivalTime: '13:10' },
  },
  {
    resort: 'villa-del-palmar-cabo',
    name: 'Naomi Adeyemi',
    resID: 670562,
    legID: '908105',
    confirmationNumber: 'INTL-427-9015',
    party: [2, 0],
    daysUntilCheckIn: 2,
  },
  {
    resort: 'grand-sirenis-punta-cana',
    name: 'Tomasz Wierzbicki',
    resID: 690214,
    legID: '930118',
    confirmationNumber: 'INTL-204-7719',
    party: [2, 1],
    daysUntilCheckIn: 1,
    flight: {
      airline: 'JetBlue',
      flightNumber: 'B6831',
      arrivalTime: '13:35',
      comments: 'Traveling with a stroller.',
    },
  },
  {
    resort: 'grand-sirenis-punta-cana',
    name: 'Grace Oyelaran',
    resID: 690377,
    legID: '930246',
    confirmationNumber: 'INTL-536-1082',
    party: [2, 0],
    daysUntilCheckIn: 5,
  },
  {
    resort: 'grand-sirenis-punta-cana',
    name: 'Henrik Solberg',
    resID: 690458,
    legID: '930391',
    confirmationNumber: 'INTL-649-3305',
    party: [2, 2],
    daysUntilCheckIn: 8,
    pickupDeclined: true,
  },
  {
    resort: 'wyndham-grand-cancun',
    name: 'Leila Haddadin',
    resID: 690623,
    legID: '930527',
    confirmationNumber: 'INTL-273-8461',
    party: [2, 2],
    daysUntilCheckIn: 1,
    flight: { airline: 'United Airlines', flightNumber: 'UA1431', arrivalTime: '12:20' },
  },
  {
    resort: 'wyndham-grand-cancun',
    name: 'Dominic Fairley',
    resID: 690781,
    legID: '930664',
    confirmationNumber: 'INTL-582-6094',
    party: [2, 1],
    daysUntilCheckIn: 4,
  },
  {
    resort: 'wyndham-grand-cancun',
    name: 'Yuki Morishita',
    resID: 690849,
    legID: '930809',
    confirmationNumber: 'INTL-316-2957',
    party: [2, 0],
    daysUntilCheckIn: 9,
    pickupDeclined: true,
  },
  {
    resort: 'ramada-costa-del-sol',
    name: 'Callum Dunmore',
    resID: 691036,
    legID: '930953',
    confirmationNumber: 'INTL-468-5123',
    party: [4, 0],
    daysUntilCheckIn: 2,
    flight: {
      airline: 'British Airways',
      flightNumber: 'BA2714',
      arrivalTime: '16:10',
      comments: 'Extra or oversized luggage.',
    },
  },
  {
    resort: 'ramada-costa-del-sol',
    name: 'Isabelle Fontenay',
    resID: 691172,
    legID: '931082',
    confirmationNumber: 'INTL-691-7340',
    party: [2, 3],
    daysUntilCheckIn: 6,
  },
  {
    resort: 'ramada-costa-del-sol',
    name: 'Joaquín Barragán',
    resID: 691305,
    legID: '931217',
    confirmationNumber: 'INTL-237-4688',
    party: [2, 2],
    daysUntilCheckIn: 10,
    pickupDeclined: true,
  },
  {
    resort: 'tryp-dubai',
    name: 'Anika Vaidyanath',
    resID: 691488,
    legID: '931356',
    confirmationNumber: 'INTL-519-2076',
    party: [2, 1],
    daysUntilCheckIn: 1,
    flight: { airline: 'Emirates', flightNumber: 'EK230', arrivalTime: '19:30' },
  },
  {
    resort: 'tryp-dubai',
    name: 'Peter Lindgaard',
    resID: 691554,
    legID: '931498',
    confirmationNumber: 'INTL-342-9817',
    party: [2, 0],
    daysUntilCheckIn: 5,
  },
  {
    resort: 'tryp-dubai',
    name: 'Zeynep Arslanoglu',
    resID: 691720,
    legID: '931633',
    confirmationNumber: 'INTL-655-1249',
    party: [1, 0],
    daysUntilCheckIn: 7,
    pickupDeclined: true,
  },
  {
    resort: 'anantara-seminyak-bali',
    name: 'Chloe Whitcombe',
    resID: 691897,
    legID: '931775',
    confirmationNumber: 'INTL-281-6530',
    party: [2, 0],
    daysUntilCheckIn: 2,
    flight: { airline: 'Singapore Airlines', flightNumber: 'SQ938', arrivalTime: '11:55' },
  },
  {
    resort: 'anantara-seminyak-bali',
    name: 'Arjun Mehrotra',
    resID: 691963,
    legID: '931904',
    confirmationNumber: 'INTL-574-3862',
    party: [2, 0],
    daysUntilCheckIn: 6,
  },
  {
    resort: 'anantara-seminyak-bali',
    name: 'Freya Halvorsen',
    resID: 692108,
    legID: '932041',
    confirmationNumber: 'INTL-396-8205',
    party: [2, 0],
    daysUntilCheckIn: 9,
    pickupDeclined: true,
  },
];

/** From one stay of a made-up guest to their next. Longer than the ten days they are spread over. */
const DAYS_BETWEEN_STAYS = 11;

/** Where each guest's booking is stored, in the order of `buildDemoGuestTrips`. */
export const DEMO_GUEST_TRIP_PATHS = DEMO_GUESTS.map(
  ({ legID }, index) => `users/demo-guest-${index + 1}/trips/${legID}`,
);

/** The made-up guests' bookings, arriving within ten days of today's date at their resort. */
export function buildDemoGuestTrips(now: Date): InternationalTripDoc[] {
  const seedTrips = buildSeedTrips(now.toISOString().slice(0, 10));

  return DEMO_GUESTS.map((guest) => {
    const { name: resortName, timeZone } = RESORTS.find(({ id }) => id === guest.resort)!;
    // Any trip to the same resort, for its room and address
    const resortTrip = seedTrips.find((trip) => trip.resortName === resortName)!;
    const [numOfAdults, numOfChildren] = guest.party;
    const numInParty = numOfAdults + numOfChildren;
    const arrivalDate = addDaysToIsoDate(
      formatIsoDateInTimeZone(timeZone, now),
      guest.daysUntilCheckIn,
    );
    const flightDetails = guest.flight && {
      ...guest.flight,
      arrivalDate,
      numOfGuests: numInParty,
    };

    return {
      ...resortTrip,
      resID: guest.resID,
      legID: guest.legID,
      confirmationNumber: guest.confirmationNumber,
      name: guest.name,
      arrivalDate,
      departureDate: addDaysToIsoDate(arrivalDate, 5),
      numOfNights: 5,
      numInParty,
      numOfAdults,
      numOfChildren,
      pickupDeclined: guest.pickupDeclined ?? false,
      pickupDeclinedAtMs: guest.pickupDeclined ? now.getTime() : null,
      arrivalConfirmed: flightDetails !== undefined,
      flightDetails: flightDetails ?? null,
      lastAttemptedFlightDetails:
        flightDetails && guest.rejectedArrivalTime
          ? { ...flightDetails, arrivalTime: guest.rejectedArrivalTime }
          : null,
      submissionStatus: flightDetails ? 'submitted' : 'not_submitted',
      lastSubmissionId: flightDetails ? 'seed-initial' : null,
      flightConfirmationNumber: flightDetails ? createFlightConfirmationNumber() : null,
      flightFirstConfirmedAtMs: flightDetails ? now.getTime() : null,
      flightLastUpdatedAtMs: flightDetails ? now.getTime() : null,
      lastError: guest.rejectedArrivalTime ? 'Upstream rejected submission' : null,
      lastMode: flightDetails ? 'dry_run' : null,
    };
  });
}

/** The dates of a made-up guest's next stay, or `null` while they are still on their way. */
export function buildNextDemoGuestStay(
  trip: InternationalTripDoc,
  now: Date,
): ReturnType<typeof buildTripDateRefresh> {
  const { timeZone } = RESORTS.find(({ name }) => name === trip.resortName)!;
  const daysPast = diffIsoDateDays(formatIsoDateInTimeZone(timeZone, now), trip.arrivalDate);
  const stays = Math.ceil(daysPast / DAYS_BETWEEN_STAYS);
  return buildTripDateRefresh(
    trip,
    addDaysToIsoDate(trip.arrivalDate, Math.max(0, stays) * DAYS_BETWEEN_STAYS),
  );
}
