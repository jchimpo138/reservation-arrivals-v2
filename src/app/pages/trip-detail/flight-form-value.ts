import type {
  FlightInfoPayload,
  InternationalTripDoc,
} from '../../../../shared/flight-info.schema';

/** What the flight form's fields hold. Unlike the payload, every field always has a value. */
export type FlightFormValue = Required<FlightInfoPayload>;

export const EMPTY_FLIGHT_FORM: FlightFormValue = {
  airline: '',
  flightNumber: '',
  arrivalDate: '',
  arrivalTime: '',
  numOfGuests: 1,
  comments: '',
};

export function fromPayload(payload: FlightInfoPayload): FlightFormValue {
  return { ...payload, comments: payload.comments ?? '' };
}

/**
 * The guest's last attempt if it isn't confirmed, else the confirmed flight. Without either, only
 * what the reservation already says: check-in day (or today, if that has passed) and party size.
 * `today` is the date at the resort, here and below.
 */
export function fromTrip(trip: InternationalTripDoc, today: string): FlightFormValue {
  const saved = trip.lastAttemptedFlightDetails ?? trip.flightDetails;
  return saved
    ? fromPayload(saved)
    : {
        ...EMPTY_FLIGHT_FORM,
        arrivalDate: trip.arrivalDate >= today ? trip.arrivalDate : today,
        numOfGuests: trip.numInParty,
      };
}

/** Whether the resort has a flight, and nothing newer was sent since. */
export function hasSettledFlight(
  trip: InternationalTripDoc,
): trip is InternationalTripDoc & { flightDetails: FlightInfoPayload } {
  return trip.flightDetails !== null && trip.lastAttemptedFlightDetails === null;
}

/** Whether the resort has confirmed exactly these details, and nothing newer was sent since. */
export function isConfirmed(payload: FlightInfoPayload, trip: InternationalTripDoc): boolean {
  return hasSettledFlight(trip) && isSameFlight(payload, trip.flightDetails);
}

/** Whether the form says the same as the trip, so there is nothing left to send. */
export function matchesTrip(
  value: FlightFormValue,
  trip: InternationalTripDoc,
  today: string,
): boolean {
  return isSameFlight(value, fromTrip(trip, today));
}

export function isSameFlight(a: FlightInfoPayload, b: FlightInfoPayload): boolean {
  const [first, second] = [fromPayload(a), fromPayload(b)];
  return (Object.keys(EMPTY_FLIGHT_FORM) as Array<keyof FlightFormValue>).every(
    (name) => first[name] === second[name],
  );
}
