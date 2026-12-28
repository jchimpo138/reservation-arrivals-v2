import {
  addDaysToIsoDate,
  diffIsoDateDays,
  isValidIsoCalendarDate,
  type FlightInfoPayload,
  type InternationalTripDoc,
} from './flight-info.schema';

/** The state of a trip whose guest has not sent any flight details yet. */
const NOT_SUBMITTED = {
  pickupDeclined: false,
  arrivalConfirmed: false,
  flightDetails: null,
  lastAttemptedFlightDetails: null,
  submissionStatus: 'not_submitted',
  pendingStartedAt: null,
  lastSubmissionId: null,
  hasUncertainPriorAttempt: false,
  submittedAt: null,
  updatedAt: null,
  editCount: 0,
  lastError: null,
  lastMode: null,
} as const satisfies Partial<InternationalTripDoc>;

const FIRST_NAMES = [
  'Jordan',
  'Elena',
  'Samuel',
  'Mei',
  'Tobias',
  'Amara',
  'Lucas',
  'Ingrid',
  'Rafael',
  'Nadia',
  'Theo',
  'Claire',
];
const LAST_NAMES = [
  'Riverton',
  'Ashcombe',
  'Fenwright',
  'Hollisway',
  'Marlowe',
  'Okonwood',
  'Pemberly',
  'Quillan',
  'Salcedo',
  'Thornbury',
  'Vasquell',
];

/** A made-up name. The lists differ in length by one, so the first 132 guests all differ. */
function demoName(guestNumber: number): string {
  const first = FIRST_NAMES[guestNumber % FIRST_NAMES.length];
  return `${first} ${LAST_NAMES[guestNumber % LAST_NAMES.length]}`;
}

/** Moves a guest's booking numbers along, so that each belongs to one guest only, as in a real CRM. */
function demoBookingNumbers(
  trip: InternationalTripDoc,
  guestNumber: number
): Pick<InternationalTripDoc, 'resID' | 'legID' | 'confirmationNumber'> {
  const shift = guestNumber * 137;
  const digits = String(Number(trip.confirmationNumber.replace(/\D/g, '')) + shift);
  return {
    resID: trip.resID + shift,
    legID: String(Number(trip.legID) + shift),
    confirmationNumber: `INTL-${digits.slice(0, 3)}-${digits.slice(3)}`,
  };
}

/**
 * Builds the six demo trips, dated relative to `baseIsoDate` (the day of seeding). The emulators and
 * production reviewers get the same set. Resort names and addresses are public; every guest name and
 * booking detail is made up. `guestNumber` gives each guest their own name and booking numbers: each
 * reviewer has one, and 0 is the emulator's traveler.
 */
export function buildSeedTrips(
  baseIsoDate: string,
  seededAtIso: string = new Date().toISOString(),
  guestNumber = 0
): InternationalTripDoc[] {
  if (!isValidIsoCalendarDate(baseIsoDate)) {
    throw new Error(`Invalid baseIsoDate for trip seeding: ${baseIsoDate}`);
  }

  const stay = (daysUntilCheckIn: number, numOfNights: number) => {
    const arrivalDate = addDaysToIsoDate(baseIsoDate, daysUntilCheckIn);
    return {
      arrivalDate,
      departureDate: addDaysToIsoDate(arrivalDate, numOfNights),
      numOfNights,
    };
  };
  const cancunStay = stay(35, 4);
  const name = demoName(guestNumber);

  const trips: InternationalTripDoc[] = [
    {
      ...NOT_SUBMITTED,
      resID: 551056,
      legID: '904218',
      confirmationNumber: 'INTL-829-8841',
      name,
      category: 'international',
      reservationStatus: 'Confirmed',
      salesOffice: 'WEST',
      destination: 'Cabo San Lucas, MX',
      developer: 'Villa Group',
      resortName: 'Villa Del Palmar Cabo',
      resortAddress:
        'Camino Viejo a San Jose Km .6, Tourist Corridor, El Medano, Cabo San Lucas, B.C.S., Mexico 23450',
      arrivalAirport: 'Los Cabos International Airport (SJD)',
      roomType: 'Standard - Sleeps (4)',
      ...stay(7, 4),
      numInParty: 3,
      numOfAdults: 2,
      numOfChildren: 1,
    },
    {
      ...NOT_SUBMITTED,
      resID: 551056,
      legID: '904295',
      confirmationNumber: 'INTL-862-3319',
      name,
      category: 'international',
      reservationStatus: 'Confirmed',
      salesOffice: 'EAST',
      destination: 'Punta Cana, DR',
      developer: 'Sirenis Hotels & Resorts',
      resortName: 'Grand Sirenis Punta Cana Resort',
      resortAddress: 'Carretera Uvero Alto, Punta Cana, La Altagracia, Dominican Republic 23000',
      arrivalAirport: 'Punta Cana International Airport (PUJ)',
      roomType: 'Deluxe Junior Suite - Sleeps (4)',
      ...stay(21, 5),
      numInParty: 2,
      numOfAdults: 2,
      numOfChildren: 0,
    },
    {
      resID: 612840,
      legID: '905104',
      confirmationNumber: 'INTL-893-7742',
      name,
      category: 'international',
      reservationStatus: 'Confirmed',
      salesOffice: 'WEST',
      arrivalConfirmed: true,
      destination: 'Cancún, MX',
      developer: 'Wyndham',
      resortName: 'Wyndham Grand Cancun',
      resortAddress: 'Blvd. Kukulcan Km 16.5, Zona Hotelera, Cancún, Q.R., Mexico 77500',
      arrivalAirport: 'Cancún International Airport (CUN)',
      roomType: 'Standard - Sleeps (2a/2c)',
      ...cancunStay,
      numInParty: 4,
      numOfAdults: 2,
      numOfChildren: 2,
      pickupDeclined: false,
      flightDetails: {
        airline: 'Delta Air Lines',
        flightNumber: 'DL1482',
        arrivalDate: cancunStay.arrivalDate,
        arrivalTime: '14:35',
        numOfGuests: 4,
        comments: 'Two checked suitcases and one stroller',
      },
      lastAttemptedFlightDetails: null,
      submissionStatus: 'submitted',
      pendingStartedAt: null,
      lastSubmissionId: 'seed-initial',
      hasUncertainPriorAttempt: false,
      submittedAt: seededAtIso,
      updatedAt: seededAtIso,
      editCount: 0,
      lastError: null,
      lastMode: 'dry_run',
    },
    {
      ...NOT_SUBMITTED,
      resID: 648205,
      legID: '906317',
      confirmationNumber: 'INTL-763-6153',
      name,
      category: 'international',
      reservationStatus: 'Confirmed',
      salesOffice: 'EAST',
      destination: 'Mijas, Spain',
      developer: 'Club La Costa',
      resortName: 'Ramada Hotel & Suites by Wyndham Costa del Sol',
      resortAddress: 'Carretera de Cádiz, Km 206, Mijas Costa, Málaga, Spain 29649',
      arrivalAirport: 'Málaga-Costa del Sol Airport (AGP)',
      roomType: 'Two Bedroom Suite - Sleeps (6)',
      ...stay(49, 7),
      numInParty: 5,
      numOfAdults: 4,
      numOfChildren: 1,
    },
    {
      ...NOT_SUBMITTED,
      resID: 655471,
      legID: '906482',
      confirmationNumber: 'INTL-846-2097',
      name,
      category: 'international',
      reservationStatus: 'Confirmed',
      salesOffice: 'EAST',
      destination: 'Dubai, UAE',
      developer: 'The First Group',
      resortName: 'TRYP by Wyndham Dubai',
      resortAddress: 'Al Saef 1 Street, Barsha Heights, Dubai, United Arab Emirates',
      arrivalAirport: 'Dubai International Airport (DXB)',
      roomType: 'Deluxe Room - Sleeps (2a/1c)',
      ...stay(63, 4),
      numInParty: 3,
      numOfAdults: 2,
      numOfChildren: 1,
    },
    {
      ...NOT_SUBMITTED,
      resID: 661938,
      legID: '907026',
      confirmationNumber: 'INTL-937-4418',
      name,
      category: 'international',
      reservationStatus: 'Confirmed',
      salesOffice: 'WEST',
      destination: 'Bali, Indonesia',
      developer: 'Anantara Vacation Club',
      resortName: 'Anantara Vacation Club at Avani Seminyak Bali',
      resortAddress: 'Jl. Drupadi No. 28, Seminyak, Kuta, Bali, Indonesia 80361',
      arrivalAirport: 'Ngurah Rai International Airport (DPS)',
      roomType: 'Studio Suite - Sleeps (2)',
      ...stay(77, 6),
      numInParty: 2,
      numOfAdults: 2,
      numOfChildren: 0,
    },
  ];
  return trips.map((trip) => ({ ...trip, ...demoBookingNumbers(trip, guestNumber) }));
}

/** The resort with other demo guests, for trying out the staff page. */
export const DEMO_STAFF_RESORT = 'Villa Del Palmar Cabo';

/** Other guests' made-up bookings at `DEMO_STAFF_RESORT`, arriving over the next three days. */
export function buildDemoGuestTrips(
  baseIsoDate: string,
  seededAtIso: string
): InternationalTripDoc[] {
  const resortTrip = buildSeedTrips(baseIsoDate).find((t) => t.resortName === DEMO_STAFF_RESORT)!;

  const guest = (
    daysUntilCheckIn: number,
    booking: Pick<
      InternationalTripDoc,
      'resID' | 'legID' | 'confirmationNumber' | 'name' | 'numOfAdults' | 'numOfChildren'
    >,
    flight?: Pick<FlightInfoPayload, 'airline' | 'flightNumber' | 'arrivalTime' | 'comments'>
  ): InternationalTripDoc => {
    const arrivalDate = addDaysToIsoDate(baseIsoDate, daysUntilCheckIn);
    const numInParty = booking.numOfAdults + booking.numOfChildren;
    return {
      ...resortTrip,
      ...booking,
      numInParty,
      arrivalDate,
      departureDate: addDaysToIsoDate(arrivalDate, 5),
      numOfNights: 5,
      ...(flight && {
        arrivalConfirmed: true,
        flightDetails: { ...flight, arrivalDate, numOfGuests: numInParty },
        submissionStatus: 'submitted',
        lastSubmissionId: 'seed-initial',
        submittedAt: seededAtIso,
        updatedAt: seededAtIso,
        lastMode: 'dry_run',
      }),
    };
  };

  const changingFlight = guest(
    1,
    {
      resID: 670388,
      legID: '908103',
      confirmationNumber: 'INTL-951-2786',
      name: 'Marcus Bellweather',
      numOfAdults: 2,
      numOfChildren: 0,
    },
    {
      airline: 'Delta Air Lines',
      flightNumber: 'DL1845',
      arrivalTime: '11:05',
      comments: 'Wheelchair assistance needed.',
    }
  );

  return [
    guest(
      0,
      {
        resID: 670114,
        legID: '908101',
        confirmationNumber: 'INTL-871-1204',
        name: 'Priya Ramanathan',
        numOfAdults: 2,
        numOfChildren: 0,
      },
      { airline: 'Alaska Airlines', flightNumber: 'AS1368', arrivalTime: '15:20' }
    ),
    guest(
      0,
      {
        resID: 670251,
        legID: '908102',
        confirmationNumber: 'INTL-908-5530',
        name: 'Ana Sofía Castellanos',
        numOfAdults: 2,
        numOfChildren: 2,
      },
      {
        airline: 'United Airlines',
        flightNumber: 'UA1079',
        arrivalTime: '17:45',
        comments: 'Child car seat needed.',
      }
    ),
    {
      ...changingFlight,
      lastAttemptedFlightDetails: { ...changingFlight.flightDetails!, arrivalTime: '16:40' },
      lastError: 'Upstream rejected submission',
    },
    guest(
      3,
      {
        resID: 670419,
        legID: '908104',
        confirmationNumber: 'INTL-318-6647',
        name: 'Owen Lindqvist',
        numOfAdults: 3,
        numOfChildren: 0,
      },
      { airline: 'American Airlines', flightNumber: 'AA2477', arrivalTime: '13:10' }
    ),
    guest(2, {
      resID: 670562,
      legID: '908105',
      confirmationNumber: 'INTL-427-9015',
      name: 'Naomi Adeyemi',
      numOfAdults: 2,
      numOfChildren: 0,
    }),
  ];
}

/**
 * Moves a provisioned trip forward so its check-in falls on `freshArrivalDate`, shifting the stay
 * and any confirmed or drafted flight by the same number of days. Returns `null` when the trip is
 * already on that date or later.
 */
export function buildTripDateRefresh(
  trip: InternationalTripDoc,
  freshArrivalDate: string
): Pick<
  InternationalTripDoc,
  'arrivalDate' | 'departureDate' | 'flightDetails' | 'lastAttemptedFlightDetails'
> | null {
  const deltaDays = diffIsoDateDays(freshArrivalDate, trip.arrivalDate);
  if (deltaDays <= 0) {
    return null;
  }

  const shiftFlight = (flight: FlightInfoPayload | null): FlightInfoPayload | null =>
    flight && { ...flight, arrivalDate: addDaysToIsoDate(flight.arrivalDate, deltaDays) };

  return {
    arrivalDate: freshArrivalDate,
    departureDate: addDaysToIsoDate(trip.departureDate, deltaDays),
    flightDetails: shiftFlight(trip.flightDetails),
    lastAttemptedFlightDetails: shiftFlight(trip.lastAttemptedFlightDetails),
  };
}
