import { createFlightConfirmationNumber } from './flight-confirmation-number';
import {
  addDaysToIsoDate,
  diffIsoDateDays,
  isValidIsoCalendarDate,
  type FlightInfoPayload,
  type InternationalTripDoc,
} from './flight-info.schema';
import { RESORTS, type ResortId } from './resorts';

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
  flightConfirmationNumber: null,
  flightFirstConfirmedAtMs: null,
  flightLastUpdatedAtMs: null,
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

/** The resort's details, as they appear on a trip. */
function atResort(
  id: ResortId,
): Pick<
  InternationalTripDoc,
  'destination' | 'developer' | 'resortName' | 'resortAddress' | 'arrivalAirport'
> {
  const { name, address, destination, developer, arrivalAirport } = RESORTS.find(
    (resort) => resort.id === id,
  )!;
  return { destination, developer, resortName: name, resortAddress: address, arrivalAirport };
}

/** Moves a guest's booking numbers along, so that each belongs to one guest only, as in a real CRM. */
function demoBookingNumbers(
  trip: InternationalTripDoc,
  guestNumber: number,
): Pick<InternationalTripDoc, 'resID' | 'legID' | 'confirmationNumber'> {
  const shift = guestNumber * 137;
  return {
    resID: trip.resID + shift,
    legID: String(Number(trip.legID) + shift),
    confirmationNumber: formatConfirmationNumber(
      Number(trip.confirmationNumber.replace(/\D/g, '')) + shift,
    ),
  };
}

function formatConfirmationNumber(number: number): string {
  const digits = String(number);
  return `INTL-${digits.slice(0, 3)}-${digits.slice(3)}`;
}

/**
 * Builds the six demo trips, dated relative to `baseIsoDate` (the day of seeding). The emulators and
 * production reviewers get the same set. Resort names and addresses are public; every guest name and
 * booking detail is made up. `guestNumber` gives each guest their own name and booking numbers: each
 * reviewer has one, and 0 is the emulator's traveler.
 */
export function buildSeedTrips(
  baseIsoDate: string,
  seededAtMs = Date.now(),
  guestNumber = 0,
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
      ...atResort('villa-del-palmar-cabo'),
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
      ...atResort('grand-sirenis-punta-cana'),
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
      ...atResort('wyndham-grand-cancun'),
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
      flightConfirmationNumber: createFlightConfirmationNumber(),
      flightFirstConfirmedAtMs: seededAtMs,
      flightLastUpdatedAtMs: seededAtMs,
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
      ...atResort('ramada-costa-del-sol'),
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
      ...atResort('tryp-dubai'),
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
      ...atResort('anantara-seminyak-bali'),
      roomType: 'Studio Suite - Sleeps (2)',
      ...stay(77, 6),
      numInParty: 2,
      numOfAdults: 2,
      numOfChildren: 0,
    },
  ];
  return trips.map((trip) => ({ ...trip, ...demoBookingNumbers(trip, guestNumber) }));
}

/**
 * The one trip of a visitor, who is on no list: the first demo trip under their own name, a week
 * before check-in and still without flight details. Counting from 1, each `visitorNumber` gives
 * booking numbers that no other visitor, reviewer or made-up guest has.
 */
export function buildVisitorTrip(
  baseIsoDate: string,
  name: string,
  visitorNumber: number,
): InternationalTripDoc {
  const [trip] = buildSeedTrips(baseIsoDate);
  return {
    ...trip,
    name,
    resID: 700_000 + visitorNumber,
    legID: String(950_000 + visitorNumber),
    confirmationNumber: formatConfirmationNumber(1_000_000 + visitorNumber),
  };
}

/**
 * Moves a provisioned trip forward so its check-in falls on `freshArrivalDate`, shifting the stay
 * and any confirmed or drafted flight by the same number of days. Returns `null` when the trip is
 * already on that date or later.
 */
export function buildTripDateRefresh(
  trip: InternationalTripDoc,
  freshArrivalDate: string,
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
