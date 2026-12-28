import {
  addDaysToIsoDate,
  diffIsoDateDays,
  isValidIsoCalendarDate,
  type FlightInfoPayload,
  type InternationalTripDoc,
} from './flight-info.schema';

/**
 * Builds the unified 3-trip non-PII international resort booking seed set relative to `baseIsoDate`
 * (provisioning/seeding day `today`), matching Section 5 of the technical specification across both
 * local emulators and production reviewer provisioning.
 */
export function buildSeedTrips(
  baseIsoDate: string,
  seededAtIso: string = new Date().toISOString()
): InternationalTripDoc[] {
  if (!isValidIsoCalendarDate(baseIsoDate)) {
    throw new Error(`Invalid baseIsoDate for trip seeding: ${baseIsoDate}`);
  }

  const trip1Arrival = addDaysToIsoDate(baseIsoDate, 7);
  const trip1Departure = addDaysToIsoDate(trip1Arrival, 4);

  const trip2Arrival = addDaysToIsoDate(baseIsoDate, 21);
  const trip2Departure = addDaysToIsoDate(trip2Arrival, 5);

  const trip3Arrival = addDaysToIsoDate(baseIsoDate, 35);
  const trip3Departure = addDaysToIsoDate(trip3Arrival, 4);

  return [
    {
      resID: 551056,
      legID: '904218',
      confirmationNumber: 'INTL-829-8841',
      category: 'international',
      reservationStatus: 'Confirmed',
      salesOffice: 'WEST',
      arrivalConfirmed: false,
      destination: 'Cabo San Lucas, MX',
      developer: 'Villa Group',
      resortName: 'Villa Del Palmar Cabo',
      resortAddress:
        'Camino Viejo a San Jose Km .6, Tourist Corridor, El Medano, Cabo San Lucas, B.C.S., Mexico 23450',
      roomType: 'Standard - Sleeps (4)',
      arrivalDate: trip1Arrival,
      departureDate: trip1Departure,
      numOfNights: 4,
      numInParty: 3,
      numOfAdults: 2,
      numOfChildren: 1,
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
    },
    {
      resID: 551056,
      legID: '904295',
      confirmationNumber: 'INTL-862-3319',
      category: 'international',
      reservationStatus: 'Confirmed',
      salesOffice: 'EAST',
      arrivalConfirmed: false,
      destination: 'Punta Cana, DR',
      developer: 'Sirenis Hotels & Resorts',
      resortName: 'Grand Sirenis Punta Cana Resort',
      resortAddress:
        'Carretera Uvero Alto, Punta Cana, La Altagracia, Dominican Republic 23000',
      roomType: 'Deluxe Junior Suite - Sleeps (4)',
      arrivalDate: trip2Arrival,
      departureDate: trip2Departure,
      numOfNights: 5,
      numInParty: 2,
      numOfAdults: 2,
      numOfChildren: 0,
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
      roomType: 'Standard - Sleeps (2a/2c)',
      arrivalDate: trip3Arrival,
      departureDate: trip3Departure,
      numOfNights: 4,
      numInParty: 4,
      numOfAdults: 2,
      numOfChildren: 2,
      flightDetails: {
        airline: 'Delta Air Lines',
        flightNumber: 'DL1482',
        arrivalDate: trip3Arrival,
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
