import {
  addDaysToIsoDate,
  diffIsoDateDays,
  isValidIsoCalendarDate,
  type FlightInfoPayload,
  type InternationalTripDoc,
} from './flight-info.schema';

/** The state of a trip whose guest has not sent any flight details yet. */
const NOT_SUBMITTED = {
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

/**
 * Builds the six demo trips, dated relative to `baseIsoDate` (the day of seeding). The emulators and
 * production reviewers get the same set. Resort names and addresses are public; every booking
 * detail is made up.
 */
export function buildSeedTrips(
  baseIsoDate: string,
  seededAtIso: string = new Date().toISOString()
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

  return [
    {
      ...NOT_SUBMITTED,
      resID: 551056,
      legID: '904218',
      confirmationNumber: 'INTL-829-8841',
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
      category: 'international',
      reservationStatus: 'Confirmed',
      salesOffice: 'EAST',
      destination: 'Punta Cana, DR',
      developer: 'Sirenis Hotels & Resorts',
      resortName: 'Grand Sirenis Punta Cana Resort',
      resortAddress:
        'Carretera Uvero Alto, Punta Cana, La Altagracia, Dominican Republic 23000',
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
